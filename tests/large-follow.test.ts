import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {WebSocket,WebSocketServer} from 'ws';
import {seckeySigner} from '@rx-nostr/crypto';
import {createTimelineClient} from '../src/nostr/client';
import {TimelineStore} from '../src/timeline/store';
import {planTimeline,reqBytes,type RelayLimits} from '../src/nostr/timelinePlan';
const keys=(n:number)=>Array.from({length:n},(_,i)=>(i+1).toString(16).padStart(64,'0'));
const owner='a'.repeat(64);
const wait=async(check:()=>boolean)=>{const until=Date.now()+5000;while(!check()){if(Date.now()>until)throw Error('timeout');await new Promise(r=>setTimeout(r,10));}};
async function relay(limits:RelayLimits,rejectPart=-1,delayInfo=0){
  const server=createServer((_req,res)=>setTimeout(()=>{res.setHeader('Content-Type','application/nostr+json');res.end(JSON.stringify({limitation:limits}));},delayInfo));
  const wss=new WebSocketServer({server}),requests:{ws:WebSocket;message:any[]}[]=[],active=new Map<WebSocket,Set<string>>();let connections=0,peak=0,closes=0;
  wss.on('connection',ws=>{connections++;active.set(ws,new Set());ws.on('close',()=>active.delete(ws));ws.on('message',raw=>{
    const message=JSON.parse(raw.toString());
    if(message[0]==='REQ'){
      requests.push({ws,message});active.get(ws)!.add(message[1]);peak=Math.max(peak,active.get(ws)!.size);
      if(requests.length-1===rejectPart){active.get(ws)!.delete(message[1]);ws.send(JSON.stringify(['CLOSED',message[1],'rate-limited: test rejection']));}
      else ws.send(JSON.stringify(['EOSE',message[1]]));
    }
    if(message[0]==='CLOSE'){closes++;active.get(ws)?.delete(message[1]);}
  });});
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  return {url:`ws://127.0.0.1:${(server.address()as {port:number}).port}`,requests,wss,active,stats:()=>({connections,peak,closes}),close:async()=>{for(const ws of wss.clients)ws.terminate();await new Promise<void>(r=>wss.close(()=>server.close(()=>r())));}};
}
test('byte-based plans cover all 200/201/500/1000/5000 authors, minimize parts and cap total history',()=>{
  for(const size of [200,201,500,1000,5000])for(const bytes of [16*1024,64*1024,512*1024]){
    const authors=keys(size),plan=planTimeline(authors,{max_message_length:bytes,max_subscriptions:300});
    if(size===5000&&bytes===16384){assert.match(plan.error!,/42購読/);continue;}
    assert.equal(plan.error,undefined);assert.deepEqual(plan.parts.flatMap(p=>p.authors),authors);
    assert.ok(plan.parts.every(p=>reqBytes('f000:0',p)<=bytes));assert.equal(plan.parts.reduce((n,p)=>n+p.limit+(p.genericLimit??0),0),100);
    if(plan.parts.length>1){const both={authors:[...plan.parts[0].authors,plan.parts[1].authors[0]],limit:100};assert.ok(reqBytes('f'.repeat(24)+':0',both)>bytes);}
  }
  assert.equal(planTimeline(keys(5000),{max_message_length:512*1024}).parts.length,2);
  const reduced=planTimeline(keys(500),{max_message_length:16384,max_subscriptions:4});assert.equal(reduced.parts.length,0);assert.match(reduced.error!,/全500人.*5購読/);
  assert.match(planTimeline(keys(10),{max_message_length:20}).error!,/格納できません/);
  assert.ok(planTimeline(keys(500),{max_message_length:16384,max_limit:1}).parts.every(p=>p.limit===1));
});
test('actual WebSocket REQs cover thousands with one socket, bounded bytes/history, dedup and CLOSE every split',async(t)=>{
  const r=await relay({max_message_length:32768,max_subscriptions:300}),store=new TimelineStore(0,[r.url]),client=createTimelineClient(store,{relays:[r.url],websocketCtor:WebSocket});
  const signer=seckeySigner('9'.repeat(64)),key=await signer.getPublicKey(),note=await signer.signEvent({kind:1,created_at:Math.floor(Date.now()/1000),content:'live',tags:[]});
  try{
    for(const size of [200,201,500,1000,5000]){
      const authors=keys(size);authors[authors.length-1]=key;authors.sort();
      const before=r.requests.length,plan=planTimeline(authors,{max_message_length:32768,max_subscriptions:300});client.setTimeline(owner,authors);
      await wait(()=>r.requests.length===before+plan.parts.length);
      const batch=r.requests.slice(before),filters=batch.map(v=>v.message[2]);
      assert.deepEqual(filters.flatMap(f=>f.authors).sort(),authors);
      assert.ok(batch.every(v=>Buffer.byteLength(JSON.stringify(v.message))<=32768));assert.equal(batch.reduce((n,v)=>n+v.message.slice(2).reduce((sum:number,f:any)=>sum+f.limit,0),0),100);
      await wait(()=>store.getSnapshot().timelineReports[0]?.confirmed===plan.parts.length);
      const target=batch.find(v=>v.message[2].authors.includes(key))!;
      for(let n=0;n<2;n++)target.ws.send(JSON.stringify(['EVENT',target.message[1],note]));
      await wait(()=>store.getSnapshot().notes.length===1);
      client.setTimeline(owner,[...authors].reverse());await new Promise(r=>setTimeout(r,20));assert.equal(r.requests.length,before+plan.parts.length);
      t.diagnostic(JSON.stringify({authors:size,parts:batch.length,maxBytes:Math.max(...batch.map(v=>Buffer.byteLength(JSON.stringify(v.message)))),history:100}));
      client.setTimeline(undefined,[]);await wait(()=>[...r.active.values()].every(ids=>ids.size===0));assert.equal(store.getSnapshot().notes.length,0);
    }
    assert.equal(r.stats().connections,1);assert.ok(r.stats().peak<=32);assert.equal(r.stats().closes,r.requests.length);
  }finally{client();await r.close();}
});
test('split rejection reports exact affected count, no retry, and remaining parts stay live',async()=>{
  const r=await relay({max_message_length:16384,max_subscriptions:300},1),store=new TimelineStore(0,[r.url]),client=createTimelineClient(store,{relays:[r.url],websocketCtor:WebSocket});
  try{
    client.setTimeline(owner,keys(1000));const plan=planTimeline(keys(1000),{max_message_length:16384,max_subscriptions:300});
    await wait(()=>store.getSnapshot().timelineReports[0]?.failedAuthors>0);
    const report=store.getSnapshot().timelineReports[0];assert.equal(report.failedAuthors,plan.parts[1].authors.length);assert.match(report.error!,/rate-limited/);
    await new Promise(r=>setTimeout(r,150));assert.equal(r.requests.length,plan.parts.length);
    assert.equal([...r.active.values()].reduce((n,ids)=>n+ids.size,0),plan.parts.length-1);
    client.setTimeline(undefined,[]);await wait(()=>[...r.active.values()].every(ids=>ids.size===0));
  }finally{client();await r.close();}
});
test('relay capacity failure reports all affected authors; cancelling during NIP-11 cannot start stale subscriptions',async()=>{
  const r=await relay({max_message_length:16384,max_subscriptions:3},-1,50),store=new TimelineStore(0,[r.url]),client=createTimelineClient(store,{relays:[r.url],websocketCtor:WebSocket});
  try{
    client.setTimeline(owner,keys(5000));client.setTimeline(undefined,[]);await new Promise(r=>setTimeout(r,80));assert.equal(r.requests.length,0);assert.equal(store.getSnapshot().timelineReports.length,0);
    client.setTimeline(owner,keys(5000));await wait(()=>!!store.getSnapshot().timelineReports[0]?.error);
    assert.equal(store.getSnapshot().timelineReports[0].failedAuthors,5000);assert.equal(r.requests.length,0);
  }finally{client();await r.close();}
});
test('read-relay change closes all split subscriptions while identical follow sets add no REQ',async()=>{
  const first=await relay({max_message_length:16384,max_subscriptions:300}),second=await relay({max_message_length:16384,max_subscriptions:300});
  const store=new TimelineStore(0,[first.url]),client=createTimelineClient(store,{relays:[first.url],websocketCtor:WebSocket}),authors=keys(1000);
  try{
    client.setTimeline(owner,authors);const count=planTimeline(authors,{max_message_length:16384,max_subscriptions:300}).parts.length;await wait(()=>first.requests.length===count);
    const config=[{url:second.url,read:true,write:false}];client.setRelays(config);client.setRelays(config);client.setTimeline(owner,[...authors].reverse());
    await wait(()=>second.requests.length===count&&first.wss.clients.size===0);
    assert.equal(first.stats().closes,count);assert.deepEqual(second.requests.flatMap(v=>v.message[2].authors).sort(),authors);
    assert.equal(second.stats().connections,1);client.setTimeline(undefined,[]);await wait(()=>second.stats().closes===count);
  }finally{client();await first.close();await second.close();}
});
