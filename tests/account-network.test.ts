import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {WebSocket,WebSocketServer} from 'ws';
import {createRxNostr} from 'rx-nostr';
import {seckeySigner,verifier} from '@rx-nostr/crypto';
import {replaceableQuery} from '../src/nostr/replaceable';
import {createTimelineClient} from '../src/nostr/client';
import {TimelineStore,type Note} from '../src/timeline/store';
const wait=async(check:()=>boolean)=>{const end=Date.now()+4000;while(!check()){if(Date.now()>end)throw Error('Timed out');await new Promise(r=>setTimeout(r,10));}};
async function relay(handler:(ws:WebSocket,message:any)=>void){
  const server=createServer((_req,res)=>{res.setHeader('Content-Type','application/nostr+json');res.end('{}');});
  const wss=new WebSocketServer({server});wss.on('connection',ws=>ws.on('message',raw=>handler(ws,JSON.parse(raw.toString()))));
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  return {url:`ws://127.0.0.1:${(server.address()as {port:number}).port}`,wss,close:async()=>{for(const ws of wss.clients)ws.terminate();await new Promise<void>(r=>wss.close(()=>server.close(()=>r())));}};
}
test('replaceable queries wait for all relays, verify author/signature and select timestamp/id winner',async()=>{
  const signer=seckeySigner('3'.repeat(64)),other=seckeySigner('4'.repeat(64));const key=await signer.getPublicKey();
  const old=await signer.signEvent({kind:3,created_at:10,tags:[['p','a'.repeat(64)]],content:''});
  const one=await signer.signEvent({kind:3,created_at:20,tags:[['p','b'.repeat(64)]],content:''});
  const two=await signer.signEvent({kind:3,created_at:20,tags:[],content:'second version'});
  const wrong=await other.signEvent({kind:3,created_at:100,tags:[],content:''});
  const metadata=await signer.signEvent({kind:10002,created_at:30,tags:[['r','wss://relay.example','read']],content:''});
  let closes=0;const filters:any[]=[];
  const first=await relay((ws,msg)=>{if(msg[0]==='CLOSE')closes++;if(msg[0]!=='REQ')return;filters.push(msg[2]);ws.send(JSON.stringify(['EVENT',msg[1],msg[2].kinds[0]===3?old:metadata]));ws.send(JSON.stringify(['EOSE',msg[1]]));});
  const second=await relay((ws,msg)=>{if(msg[0]==='CLOSE')closes++;if(msg[0]!=='REQ')return;filters.push(msg[2]);setTimeout(()=>{if(ws.readyState!==1)return;for(const event of msg[2].kinds[0]===3?[wrong,{...one,created_at:100,sig:'0'.repeat(128)},one,two]:[metadata])ws.send(JSON.stringify(['EVENT',msg[1],event]));ws.send(JSON.stringify(['EOSE',msg[1]]));},50);});
  const rx=createRxNostr({websocketCtor:WebSocket,verifier,skipFetchNip11:true,disconnectTimeout:0,retry:{strategy:'off'}});
  rx.setDefaultRelays([first.url,second.url]);const query=replaceableQuery(rx,500,[second.url]);
  try{
    const result=await query(key,3,new AbortController().signal);
    assert.equal(result.complete,true);assert.equal(result.responded,2);assert.equal(result.event?.id,[one,two].sort((a,b)=>a.id.localeCompare(b.id))[0].id);
    assert.ok(filters.every(f=>f.limit===3&&f.authors[0]===key));await wait(()=>closes>=2);
    rx.setDefaultRelays([first.url]);const server=await query(key,10002,new AbortController().signal);
    assert.equal(server.event?.id,metadata.id);assert.equal(Object.keys(rx.getDefaultRelays()).length,1);await wait(()=>closes>=4);
    rx.setDefaultRelays([]);const before=filters.length;const empty=await query(key,3,new AbortController().signal);
    assert.equal(empty.total,0);assert.equal(empty.complete,false);assert.equal(filters.length,before);
  }finally{rx.dispose();await first.close();await second.close();}
});
test('changing read/write relays reuses one timeline subscription and preserves in-flight Reply lookup',async()=>{
  const signer=seckeySigner('5'.repeat(64));
  const parent=await signer.signEvent({kind:1,created_at:10,content:'parent',tags:[]});
  const timeline=await signer.signEvent({kind:1,created_at:20,content:'timeline',tags:[]});
  let firstReq=0,secondReq=0,lookupStarted=false;
  const first=await relay((ws,msg)=>{if(msg[0]!=='REQ')return;if(msg[2].ids){lookupStarted=true;setTimeout(()=>{if(ws.readyState===1){ws.send(JSON.stringify(['EVENT',msg[1],parent]));ws.send(JSON.stringify(['EOSE',msg[1]]));}},150);}else{firstReq++;ws.send(JSON.stringify(['EVENT',msg[1],timeline]));}});
  const second=await relay((ws,msg)=>{if(msg[0]==='REQ')secondReq++;});
  const store=new TimelineStore(100,[first.url]);const client=createTimelineClient(store,{relays:[first.url],websocketCtor:WebSocket});
  client.setTimeline(timeline.pubkey,[timeline.pubkey]);
  try{
    await wait(()=>store.getSnapshot().notes.length===1);
    const pending=client.getEvent({id:parent.id},new AbortController().signal);await wait(()=>lookupStarted);
    const config=[{url:second.url,read:true,write:false}];client.setRelays(config);client.setRelays(config);
    assert.equal((await pending).id,parent.id);await wait(()=>secondReq===1&&first.wss.clients.size===0);
    assert.equal(firstReq,1);assert.equal(store.getSnapshot().notes[0].id,timeline.id);
    client.setRelays([{url:second.url,read:false,write:true}]);await wait(()=>second.wss.clients.size===0);
    assert.equal(store.getSnapshot().relays.length,0);client.setRelays([]);assert.equal(secondReq,1);
    client.setRelays(config);await wait(()=>secondReq===2);assert.equal(second.wss.clients.size,1);
  }finally{client();await first.close();await second.close();}
});
