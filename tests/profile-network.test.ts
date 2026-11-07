import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {WebSocket,WebSocketServer} from 'ws';
import {seckeySigner} from '@rx-nostr/crypto';
import {createRxNostr} from 'rx-nostr';
import {createTimelineClient} from '../src/nostr/client';
import {TimelineStore,type Note} from '../src/timeline/store';
import {verifiedEvent} from '../src/nostr/validation';
import {profileEventQuery,profileQuery} from '../src/profile/query';
import {RelayHintBudget} from '../src/nostr/relayHint';
const wait=async(fn:()=>boolean)=>{const end=Date.now()+4000;while(!fn()){if(Date.now()>end)throw Error('timeout');await new Promise(r=>setTimeout(r,10));}};
const signal=()=>new AbortController().signal;
async function relay(events:Note[],delay=0,respond=true){
  const server=createServer((_q,r)=>r.end('{}')),wss=new WebSocketServer({server}),requests:any[][]=[];let connections=0,closes=0;const live=new Set<string>();
  wss.on('connection',ws=>{connections++;ws.on('message',raw=>{
    const m=JSON.parse(raw.toString());if(m[0]==='CLOSE'){closes++;live.delete(m[1]);return;}if(m[0]!=='REQ')return;requests.push(m);live.add(m[1]);
    if(m[2].kinds.includes(0)){
      assert.equal(m[2].authors.length,1);assert.equal(m[2].limit,3);assert.deepEqual(m[2].kinds,[0]);
      if(!respond)return;
      for(const event of events)ws.send(JSON.stringify(['EVENT',m[1],event]));
      setTimeout(()=>{if(ws.readyState===1)ws.send(JSON.stringify(['EOSE',m[1]]));},delay);
    }else ws.send(JSON.stringify(['EOSE',m[1]]));
  });});
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  return {url:`ws://127.0.0.1:${(server.address()as {port:number}).port}`,requests,wss,live,stats:()=>({connections,closes}),close:async()=>{for(const ws of wss.clients)ws.terminate();await new Promise<void>(r=>wss.close(()=>server.close(()=>r())));}};
}
test('real kind0 queries share timeline socket, wait for latest across relays, verify metadata and dedup/cache by pubkey',async()=>{
  const signer=seckeySigner('4'.repeat(64)),other=seckeySigner('5'.repeat(64)),pubkey=await signer.getPublicKey();
  const old=await signer.signEvent({kind:0,created_at:1,content:'{"name":"old"}',tags:[]});
  const newest=await signer.signEvent({kind:0,created_at:3,content:'{"name":"<b>new</b>","display_name":"display"}',tags:[]});
  const broken=await signer.signEvent({kind:0,created_at:4,content:'{',tags:[]});
  const wrong=await other.signEvent({kind:0,created_at:8,content:'{"name":"wrong"}',tags:[]});
  const first=await relay([old]),second=await relay([{...newest,sig:'0'.repeat(128)},wrong,{...newest,id:'f'.repeat(64)},newest,broken],80);
  const store=new TimelineStore(0,[first.url,second.url]),client=createTimelineClient(store,{relays:[first.url,second.url],websocketCtor:WebSocket});
  try{
    // No kind0 collection simply because a timeline exists.
    client.setTimeline(pubkey,[pubkey]);await wait(()=>first.requests.length===1&&second.requests.length===1);assert.ok(first.requests.every(r=>!r[2].kinds.includes(0)));
    const start=Date.now();const [a,b,info]=await Promise.all([client.getProfile({pubkey},signal()),client.getProfile({pubkey},signal()),client.getProfileInfo({pubkey},signal())]);
    assert.equal(info?.name,'<b>new</b>');assert.equal(info?.displayName,'display');
    assert.equal(a,'<b>new</b>');assert.equal(b,a);assert.ok(Date.now()-start>=65);
    assert.equal(first.requests.length,2);assert.equal(second.requests.length,2);assert.equal(first.stats().connections,1);
    await client.getProfile({pubkey},signal());assert.equal(first.requests.length,2);await wait(()=>first.live.size===1&&second.live.size===1);assert.equal(store.getSnapshot().notes.length,0);
    const missing='b'.repeat(64);assert.equal(await client.getProfile({pubkey:missing},signal()),undefined);await client.getProfile({pubkey:missing},signal());assert.equal(first.requests.length,3);
    client.setTimeline(undefined,[]);await wait(()=>first.wss.clients.size===0&&second.wss.clients.size===0);
    // Logout clears both positive and negative profile entries.
    await client.getProfile({pubkey},signal());assert.equal(first.requests.length,4);
  }finally{client();await first.close();await second.close();}
});
test('profile timeout and abort CLOSE bounded subscriptions; relay changes cancel old lookups without new timeline REQ',async()=>{
  const r=await relay([],0,false),next=await relay([]),rx=createRxNostr({websocketCtor:WebSocket,verifier:verifiedEvent,connectionStrategy:'lazy',disconnectTimeout:0,retry:{strategy:'off'}});
  const pubkey='a'.repeat(64);rx.setDefaultRelays([r.url]);
  try{
    const query=profileQuery(rx,new RelayHintBudget(),60);assert.equal(await query({pubkey},signal()),undefined);await wait(()=>r.stats().closes===1);
    const abort=new AbortController(),pending=query({pubkey},abort.signal);await wait(()=>r.requests.length===2);abort.abort();await assert.rejects(pending,{name:'AbortError'});await wait(()=>r.stats().closes===2);
  }finally{rx.dispose();}
  const store=new TimelineStore(0,[r.url]),client=createTimelineClient(store,{relays:[r.url],websocketCtor:WebSocket});
  try{
    const pending=client.getProfile({pubkey},signal());await wait(()=>r.requests.length===3);
    client.setRelays([{url:next.url,read:true,write:false}]);await assert.rejects(pending,{name:'AbortError'});await wait(()=>r.wss.clients.size===0);
    assert.equal(await client.getProfile({pubkey},signal()),undefined);assert.equal(next.requests.length,1);assert.deepEqual(next.requests[0][2].kinds,[0]);
  }finally{client();await r.close();await next.close();}
});

test('nprofile hint uses a temporary verified WSS destination without adding it to defaults',async()=>{
  const signer=seckeySigner('6'.repeat(64)),pubkey=await signer.getPublicKey();
  const event=await signer.signEvent({kind:0,created_at:1,content:'{"username":"hint-user"}',tags:[]});
  const normal=await relay([]),hint=await relay([event]);
  class RoutedSocket extends WebSocket {constructor(url:string|URL,protocols?:string|string[]){super(String(url).startsWith('wss://profile-hint.example')?hint.url:url,protocols);}}
  const rx=createRxNostr({websocketCtor:RoutedSocket,verifier:verifiedEvent,skipFetchNip11:true,connectionStrategy:'lazy',disconnectTimeout:0,retry:{strategy:'off'}});rx.setDefaultRelays([normal.url]);
  try{
    assert.equal(await profileQuery(rx)({pubkey,relayHint:'wss://profile-hint.example'},signal()),'hint-user');
    assert.equal(hint.requests.length,1);assert.equal(normal.requests.length,1);assert.equal(Object.keys(rx.getDefaultRelays({filter:'read-all'})).length,1);
    await wait(()=>hint.wss.clients.size===0);
  }finally{rx.dispose();await normal.close();await hint.close();}
});

test('metadata event query distinguishes completed EOSE from timeout and closes both requests',async()=>{
 const signer=seckeySigner('7'.repeat(64)),pubkey=await signer.getPublicKey(),metadata=await signer.signEvent({kind:0,created_at:1,content:'{"name":"ready"}',tags:[]});
 const good=await relay([metadata]),silent=await relay([],0,false),rx=createRxNostr({websocketCtor:WebSocket,verifier:verifiedEvent,skipFetchNip11:true,connectionStrategy:'lazy',disconnectTimeout:0,retry:{strategy:'off'}});
 try{rx.setDefaultRelays([good.url]);const result=await profileEventQuery(rx,new RelayHintBudget(),100)({pubkey},signal());assert.equal(result.complete,true);assert.equal(result.event?.id,metadata.id);await wait(()=>good.live.size===0);
 rx.setDefaultRelays([silent.url]);assert.equal((await profileEventQuery(rx,new RelayHintBudget(),50)({pubkey},signal())).complete,false);await wait(()=>silent.live.size===0);
 }finally{rx.dispose();await good.close();await silent.close();}
});
test('editor raw query retains latest malformed kind0 instead of treating it as absent; finite EOSE, timeout and CLOSE',async()=>{
 const signer=seckeySigner('4'.repeat(64)),key=await signer.getPublicKey(),good=await signer.signEvent({kind:0,created_at:1,content:'{"name":"old"}',tags:[]}),broken=await signer.signEvent({kind:0,created_at:2,content:'not json',tags:[]}),r=await relay([good,broken]),slow=await relay([],0,false),rx=createRxNostr({websocketCtor:WebSocket,verifier:verifiedEvent,skipFetchNip11:true,connectionStrategy:'lazy',disconnectTimeout:0,retry:{strategy:'off'}});
 try{rx.setDefaultRelays([r.url]);const query=profileEventQuery(rx,new RelayHintBudget(),500,()=>undefined,undefined,true);const value=await query({pubkey:key},signal());assert.equal(value.complete,true);assert.equal(value.event?.id,broken.id);await wait(()=>r.live.size===0);assert.equal(r.requests.length,1);rx.setDefaultRelays([slow.url]);const incomplete=await profileEventQuery(rx,new RelayHintBudget(),50,()=>undefined,undefined,true)({pubkey:key},signal());assert.equal(incomplete.complete,false);await wait(()=>slow.live.size===0);}finally{rx.dispose();await Promise.all([r.close(),slow.close()]);}
});
