import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {WebSocket,WebSocketServer} from 'ws';
import {seckeySigner} from '@rx-nostr/crypto';
import {createTimelineClient} from '../src/nostr/client';
import {TimelineStore} from '../src/timeline/store';
const wait=async(check:()=>boolean)=>{const end=Date.now()+4000;while(!check()){if(Date.now()>end)throw Error('timeout');await new Promise(r=>setTimeout(r,10));}};
test('Quote auto lookup and foreground detail share verified cache/pool without cancelling each other',async()=>{
  const signer=seckeySigner('b'.repeat(64)),author=await signer.getPublicKey();
  const parent=await signer.signEvent({kind:1,created_at:1,content:'parent',tags:[]}),quote=await signer.signEvent({kind:1,created_at:2,content:'quote target',tags:[['e',parent.id,'','reply']]});
  const server=createServer((_q,r)=>r.end('{}')),wss=new WebSocketServer({server});let requests=0,connections=0,closes=0;
  const pending=new Map<string,{ws:WebSocket;sub:string}>();
  wss.on('connection',ws=>{connections++;ws.on('message',raw=>{
    const m=JSON.parse(raw.toString());if(m[0]==='CLOSE')closes++;if(m[0]!=='REQ')return;requests++;
    if(!m[2].ids){ws.send(JSON.stringify(['EOSE',m[1]]));return;}
    assert.deepEqual(m[2].kinds,[1]);assert.equal(m[2].limit,1);pending.set(m[2].ids[0],{ws,sub:m[1]});
    if(m[2].ids[0]===parent.id){ws.send(JSON.stringify(['EVENT',m[1],parent]));ws.send(JSON.stringify(['EOSE',m[1]]));}
  });});
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const url=`ws://127.0.0.1:${(server.address()as {port:number}).port}`,store=new TimelineStore(0,[url]),client=createTimelineClient(store,{relays:[url],websocketCtor:WebSocket});
  try{
    client.setTimeline(author,[author]);await wait(()=>requests===1);
    const automaticAbort=new AbortController(),automatic=client.getQuote({id:quote.id},automaticAbort.signal);await wait(()=>pending.has(quote.id));
    const foreground=await client.getEvent({id:parent.id},new AbortController().signal);assert.equal(foreground.id,parent.id);assert.equal(connections,1);assert.equal(requests,3);
    const shared=client.getEvent({id:quote.id},new AbortController().signal);automaticAbort.abort();await assert.rejects(automatic,{name:'AbortError'});
    const request=pending.get(quote.id)!;request.ws.send(JSON.stringify(['EVENT',request.sub,{...quote,sig:'0'.repeat(128)}]));request.ws.send(JSON.stringify(['EVENT',request.sub,quote]));request.ws.send(JSON.stringify(['EOSE',request.sub]));
    assert.equal((await shared).id,quote.id);assert.equal((await client.getQuote({id:quote.id},new AbortController().signal)).id,quote.id);assert.equal(requests,3);await wait(()=>closes>=2);
    client();await wait(()=>wss.clients.size===0);
  }finally{client();for(const ws of wss.clients)ws.terminate();await new Promise<void>(r=>wss.close(()=>server.close(()=>r())));}
});
