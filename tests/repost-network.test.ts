import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {WebSocket,WebSocketServer} from 'ws';
import {seckeySigner} from '@rx-nostr/crypto';
import {createTimelineClient} from '../src/nostr/client';
import {TimelineStore} from '../src/timeline/store';
import {repostTarget} from '../src/post/repost';
const wait=async(check:()=>boolean)=>{const until=Date.now()+5000;while(!check()){if(Date.now()>until)throw Error('timeout');await new Promise(r=>setTimeout(r,10));}};
const signal=()=>new AbortController().signal;
test('real kind6 REQ shares history budget/socket; verified embedded JSON adds zero REQ; fallback shares cache and CLOSE',async()=>{
  const followed=seckeySigner('e'.repeat(64)),outsider=seckeySigner('7'.repeat(64)),key=await followed.getPublicKey();
  const original=await outsider.signEvent({kind:1,created_at:1,content:'outside author original',tags:[]});
  const missing=await outsider.signEvent({kind:1,created_at:2,content:'fetch only on demand',tags:[]});
  const plain=await followed.signEvent({kind:1,created_at:5,content:'normal note',tags:[]});
  const embedded=await followed.signEvent({kind:6,created_at:10,content:JSON.stringify(original),tags:[['e',original.id,'']]});
  const fallback=await followed.signEvent({kind:6,created_at:20,content:JSON.stringify({...missing,sig:'0'.repeat(128)}),tags:[['e',missing.id,'']]});
  const nonfollow=await outsider.signEvent({kind:6,created_at:30,content:JSON.stringify(original),tags:[['e',original.id,'']]});
  const server=createServer((_q,r)=>r.end('{}')),wss=new WebSocketServer({server});let sockets=0,closes=0;const reqs:any[][]=[];const active=new Set<string>();let socket!:WebSocket,feed='';
  wss.on('connection',ws=>{sockets++;socket=ws;ws.on('message',raw=>{
    const m=JSON.parse(raw.toString());
    if(m[0]==='CLOSE'){closes++;active.delete(m[1]);return;}if(m[0]!=='REQ')return;reqs.push(m);active.add(m[1]);
    if(!m[2].ids){
      feed=m[1];assert.deepEqual(m[2],{kinds:[1,6,1111,1068],authors:[key],limit:90});
      for(const event of [plain,embedded,embedded,fallback,nonfollow,{...embedded,id:'0'.repeat(64)},{...embedded,sig:'0'.repeat(128)}])ws.send(JSON.stringify(['EVENT',feed,event]));
    }else{
      assert.deepEqual(m[2].kinds,[1]);assert.deepEqual(m[2].ids,[missing.id]);assert.equal(m[2].limit,1);
      ws.send(JSON.stringify(['EVENT',m[1],missing]));
    }
    ws.send(JSON.stringify(['EOSE',m[1]]));
  });});
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const url=`ws://127.0.0.1:${(server.address()as {port:number}).port}`,store=new TimelineStore(0,[url]),client=createTimelineClient(store,{relays:[url],websocketCtor:WebSocket});
  try{
    client.setTimeline(key,[key]);await wait(()=>store.getSnapshot().notes.length===3);
    assert.deepEqual(store.getSnapshot().notes.map(n=>n.id),[fallback.id,embedded.id,plain.id]);
    assert.equal(reqs.length,1);assert.equal(sockets,1);assert.equal(active.size,1);
    const ref=repostTarget(embedded)!;
    const [a,b]=await Promise.all([client.getQuote(ref,signal()),client.getEvent(ref,signal())]);assert.equal(a.id,original.id);assert.equal(b.id,original.id);assert.equal(reqs.length,1);
    await client.getQuote({id:original.id},signal());assert.equal(reqs.length,1);
    // Invalid embedded signature falls back to exactly one shared ID query.
    const target=repostTarget(fallback)!;
    const results=await Promise.all([client.getQuote(target,signal()),client.getEvent(target,signal())]);assert.ok(results.every(e=>e.id===missing.id));assert.equal(reqs.length,2);assert.equal(sockets,1);
    await client.getQuote({id:missing.id},signal());assert.equal(reqs.length,2);await wait(()=>closes>=1);assert.equal(active.size,1);
    assert.equal(store.findEvent(original.id),undefined);assert.equal(store.findEvent(missing.id),undefined);
    store.setAtTop(false);const live=await followed.signEvent({kind:6,content:embedded.content,tags:embedded.tags,created_at:40});socket.send(JSON.stringify(['EVENT',feed,live]));socket.send(JSON.stringify(['EVENT',feed,live]));
    await wait(()=>store.getSnapshot().pendingCount===1);assert.equal(store.getSnapshot().notes.length,3);store.revealPending();assert.equal(store.getSnapshot().notes[0].id,live.id);
    client.setTimeline(undefined,[]);assert.equal(store.getSnapshot().notes.length,0);await wait(()=>wss.clients.size===0);
  }finally{client();for(const ws of wss.clients)ws.terminate();await new Promise<void>(r=>wss.close(()=>server.close(()=>r())));}
});
