import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {WebSocket,WebSocketServer} from 'ws';
import {seckeySigner} from '@rx-nostr/crypto';
import {TimelineStore,type Note} from '../src/timeline/store';
import {createTimelineClient} from '../src/nostr/client';
import type {RelayLimits} from '../src/nostr/timelinePlan';
const wait=async(fn:()=>unknown)=>{const end=Date.now()+6000;while(!fn()){if(Date.now()>end)throw Error('timeout');await new Promise(r=>setTimeout(r,10));}};
const settle=()=>new Promise(r=>setTimeout(r,100));
async function relay(limits:RelayLimits={},rejectReaction=false,delay=0){
  let connections=0,infoRequests=0,peak=0;
  const requests:{socket:WebSocket;id:string;filter:any;filters:any[]}[]=[],closes:string[]=[],outgoing:string[]=[],active=new Map<WebSocket,Set<string>>();
  const server=createServer((_req,res)=>{infoRequests++;setTimeout(()=>{res.setHeader('Content-Type','application/nostr+json');res.end(JSON.stringify({limitation:limits}));},delay);});
  const wss=new WebSocketServer({server});
  wss.on('connection',socket=>{connections++;active.set(socket,new Set());socket.on('close',()=>active.delete(socket));socket.on('message',raw=>{
    const message=JSON.parse(raw.toString());outgoing.push(message[0]);
    if(message[0]==='REQ'){
      requests.push({socket,id:message[1],filter:message[2],filters:message.slice(2)});active.get(socket)!.add(message[1]);peak=Math.max(peak,active.get(socket)!.size);
      if(rejectReaction&&message[2].kinds?.[0]===7){active.get(socket)!.delete(message[1]);socket.send(JSON.stringify(['CLOSED',message[1],'blocked reaction']));}
      else if(!message[2].ids)socket.send(JSON.stringify(['EOSE',message[1]]));
    }
    if(message[0]==='CLOSE'){closes.push(message[1]);active.get(socket)?.delete(message[1]);}
  });});
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  return {url:`ws://127.0.0.1:${(server.address()as {port:number}).port}`,requests,closes,active,wss,outgoing,stats:()=>({connections,infoRequests,peak}),close:async()=>{for(const s of wss.clients)s.terminate();await new Promise<void>(r=>wss.close(()=>server.close(()=>r())));}};
}
const send=(request:{socket:WebSocket;id:string},event:Note)=>request.socket.send(JSON.stringify(['EVENT',request.id,event]));
const viewer=seckeySigner('1'.repeat(64)),follow=seckeySigner('2'.repeat(64)),outsider=seckeySigner('3'.repeat(64));
const now=()=>Math.floor(Date.now()/1000);
test('recipient REQ shares socket with author feed, verified outsiders merge/dedup/pending, no target/profile fetch and logout closes both',async()=>{
  const r=await relay({max_subscriptions:5}),store=new TimelineStore(now(),[r.url]),client=createTimelineClient(store,{relays:[r.url],websocketCtor:WebSocket});
  const self=await viewer.getPublicKey(),author=await follow.getPublicKey(),other=await outsider.getPublicKey();
  const target=await viewer.signEvent({kind:1,created_at:now()-2,content:'my target',tags:[]});
  const post=await follow.signEvent({kind:1,created_at:now(),content:'follow',tags:[]});
  const react=await outsider.signEvent({kind:7,created_at:now()+1,content:'🔥',tags:[['e',target.id],['p',self],['k','1']]});
  try{
    await settle();assert.equal(r.requests.length,0);
    client.setTimeline(self,[author]);client.setReactionAccount(self);await wait(()=>r.requests.length===2);
    const feed=r.requests.find(q=>q.filter.kinds[0]===1)!,reaction=r.requests.find(q=>q.filter.kinds[0]===7)!;
    assert.deepEqual(feed.filter,{kinds:[1,6,1111,1068],authors:[author],limit:90});assert.deepEqual(reaction.filter,{kinds:[7],'#p':[self],limit:100});assert.equal(r.stats().connections,1);assert.equal(r.stats().infoRequests,1);assert.equal(r.stats().peak,2);
    send(feed,post);send(reaction,react);send(reaction,react);await wait(()=>store.getSnapshot().notes.length===2);assert.deepEqual(store.getSnapshot().notes.map(n=>n.kind),[7,1]);assert.notEqual(react.pubkey,author);
    const badTags=[['e',target.id],['p',self],['p',other]];
    for(const tags of [badTags,[['e',target.id],['p',self],['k','6']],[['e','bad'],['p',self]]])send(reaction,await outsider.signEvent({kind:7,created_at:now()+2,content:'+',tags}));
    send(reaction,{...react,id:'f'.repeat(64)});send(reaction,{...react,sig:'0'.repeat(128)});
    send(reaction,await outsider.signEvent({kind:7,created_at:now()+3,content:'+',tags:[['e',target.id],['p',self],['expiration',String(now()-1)]]}));
    send(reaction,await outsider.signEvent({kind:7,created_at:now()+700,content:'+',tags:[['e',target.id],['p',self]]}));
    send(reaction,await outsider.signEvent({kind:7,created_at:now()+2,content:'x'.repeat(70000),tags:[['e',target.id],['p',self]]}));
    await settle();assert.equal(store.getSnapshot().notes.length,2);assert.equal(r.requests.length,2,'no target/profile queries');
    store.setAtTop(false);const pending=await outsider.signEvent({kind:7,created_at:now()+4,content:'-',tags:[['e',target.id],['p',self]]});send(reaction,pending);send(reaction,pending);
    await wait(()=>store.getSnapshot().pendingCount===1);assert.equal(store.getSnapshot().notes.length,2);store.revealPending();assert.equal(store.getSnapshot().notes[0].id,pending.id);
    client.setTimeline(self,[author,author]);client.setReactionAccount(self);client.setRelays([{url:r.url,read:true,write:false}]);await settle();assert.equal(r.requests.length,2);
    client.setTimeline(undefined,[]);client.setReactionAccount(undefined);await wait(()=>r.closes.length===2);assert.equal(store.getSnapshot().notes.length,0);
    assert.ok(!r.outgoing.includes('EVENT')&&!r.outgoing.includes('AUTH'));assert.equal(r.requests.length,2);
  }finally{client();await r.close();}
});
test('resource reservation skips Reaction instead of losing any follow authors; CLOSED does not retry',async()=>{
  const self=await viewer.getPublicKey(),author=await follow.getPublicKey();
  for(const limit of [4,5]){
    const r=await relay({max_subscriptions:limit},limit===5),store=new TimelineStore(0,[r.url]),client=createTimelineClient(store,{relays:[r.url],websocketCtor:WebSocket});
    try{
      client.setTimeline(self,[author]);client.setReactionAccount(self);
      await wait(()=>store.getSnapshot().reactionReports[0]?.status===(limit===4?'skipped':'closed'));
      await wait(()=>r.requests.some(q=>q.filter.kinds[0]===1));
      assert.equal(r.requests.filter(q=>q.filter.kinds[0]===1).length,1);
      assert.equal(r.requests.filter(q=>q.filter.kinds[0]===7).length,limit===4?0:1);
      assert.match(store.getSnapshot().reactionReports[0].message!,limit===4?/不足/:/blocked reaction/);
      await settle();assert.equal(r.requests.length,limit===4?1:2);
    }finally{client();await r.close();}
  }
});
test('account/read-relay changes close old recipient subscriptions, clear previous reactions, and cancelled NIP11 cannot start later',async()=>{
  const one=await relay(),two=await relay(),slow=await relay({},false,100);
  const self=await viewer.getPublicKey(),next=await follow.getPublicKey();
  const store=new TimelineStore(0,[one.url]),client=createTimelineClient(store,{relays:[one.url],websocketCtor:WebSocket});
  try{
    client.setTimeline(self,[]);client.setReactionAccount(self);await wait(()=>one.requests.length===1);
    const old=one.requests[0],react=await outsider.signEvent({kind:7,created_at:now(),content:'+',tags:[['e','a'.repeat(64)],['p',self]]});send(old,react);await wait(()=>store.getSnapshot().notes.length===1);
    client.setTimeline(next,[]);client.setReactionAccount(next);assert.equal(store.getSnapshot().notes.length,0);await wait(()=>one.requests.length===2&&one.closes.length===1);
    assert.deepEqual(one.requests[1].filter['#p'],[next]);if(old.socket.readyState===1)send(old,react);await settle();assert.equal(store.getSnapshot().notes.length,0);
    client.setRelays([{url:two.url,read:true,write:false}]);await wait(()=>two.requests.length===1&&one.closes.length===2);assert.equal(two.stats().connections,1);assert.deepEqual(two.requests[0].filter['#p'],[next]);
    client.setRelays([{url:slow.url,read:true,write:false}]);client.setTimeline(undefined,[]);client.setReactionAccount(undefined);await new Promise(r=>setTimeout(r,250));assert.equal(slow.requests.length,0);
  }finally{client();await Promise.all([one.close(),two.close(),slow.close()]);}
});
test('known cached target author contradiction removes received reaction without automatic lookup',async()=>{
  const r=await relay(),store=new TimelineStore(0,[r.url]),client=createTimelineClient(store,{relays:[r.url],websocketCtor:WebSocket});
  const self=await viewer.getPublicKey(),target=await follow.signEvent({kind:1,created_at:now(),content:'other author',tags:[]});
  try{
    client.setTimeline(self,[]);client.setReactionAccount(self);await wait(()=>r.requests.length===1);
    send(r.requests[0],await outsider.signEvent({kind:7,created_at:now(),content:'+',tags:[['e',target.id],['p',self]]}));await wait(()=>store.getSnapshot().notes.length===1);assert.equal(r.requests.length,1);
    const requested=client.getEvent({id:target.id},new AbortController().signal);await wait(()=>r.requests.some(q=>q.filter.ids));
    const query=r.requests.find(q=>q.filter.ids)!;send(query,target);await requested;assert.equal(store.getSnapshot().notes.length,0);
  }finally{client();await r.close();}
});

test('large follow plans keep every author and original history budget when Reaction has no spare slot',async()=>{
  const r=await relay({max_subscriptions:12,max_message_length:16384}),store=new TimelineStore(0,[r.url]),client=createTimelineClient(store,{relays:[r.url],websocketCtor:WebSocket});
  const self=await viewer.getPublicKey(),authors=Array.from({length:1000},(_,i)=>(i+1).toString(16).padStart(64,'0'));
  try{
    client.setTimeline(self,authors);client.setReactionAccount(self);await wait(()=>store.getSnapshot().reactionReports[0]?.status==='skipped'&&r.requests.length===9);
    assert.deepEqual(r.requests.flatMap(q=>q.filter.authors).sort(),authors);assert.equal(r.requests.reduce((sum,q)=>sum+q.filters.reduce((n:number,f:any)=>n+f.limit,0),0),100);assert.equal(r.stats().connections,1);assert.equal(r.stats().peak,9);
  }finally{client();await r.close();}
});

test('real sockets: two bounded 100-candidate streams merge into newest 100 even after EOSE; live and pending stay distinct',async()=>{
 const r=await relay({max_subscriptions:5}),boot=now(),store=new TimelineStore(boot,[r.url]),client=createTimelineClient(store,{relays:[r.url],websocketCtor:WebSocket});
 const self=await viewer.getPublicKey(),author=await follow.getPublicKey(),target='e'.repeat(64);
 const posts=await Promise.all(Array.from({length:100},(_,i)=>follow.signEvent({kind:i%2?1:6,created_at:boot-200+i,content:'history '+i,tags:[]})));
 const reactions=await Promise.all(Array.from({length:100},(_,i)=>outsider.signEvent({kind:7,created_at:i<90?boot-2000+i:boot-100+i,content:'+',tags:[['e',target],['p',self],['k','1']]})));
 try{
  client.setTimeline(self,[author]);client.setReactionAccount(self);await wait(()=>r.requests.length===2);const feed=r.requests.find(q=>q.filter.kinds[0]===1)!,rx=r.requests.find(q=>q.filter.kinds[0]===7)!;
  assert.equal(feed.filter.limit,90);assert.equal(rx.filter.limit,100);for(const post of posts)send(feed,post);await wait(()=>store.getSnapshot().notes.length===100);
  for(const reaction of reactions){send(rx,reaction);send(rx,reaction);}await wait(()=>store.getSnapshot().notes.filter(e=>e.kind===7).length===10);
  const expected=[...posts,...reactions].sort((a,b)=>b.created_at-a.created_at||a.id.localeCompare(b.id)).slice(0,100);assert.deepEqual(store.getSnapshot().notes.map(e=>e.id),expected.map(e=>e.id));
  const live=await follow.signEvent({kind:1,created_at:boot+1,content:'live',tags:[]});send(feed,live);await wait(()=>store.getSnapshot().notes.length===101);store.setAtTop(false);const frozen=store.getSnapshot().notes;
  const delayed=await outsider.signEvent({kind:7,created_at:boot-1,content:'-',tags:[['e',target],['p',self],['k','1']]});send(rx,delayed);await wait(()=>store.getSnapshot().pendingCount===1);assert.equal(store.getSnapshot().notes,frozen);store.revealPending();assert.equal(store.getSnapshot().notes.length,101);assert.equal(store.getSnapshot().notes.filter(e=>e.created_at<boot).length,100);
  assert.equal(r.requests.length,2);assert.equal(r.stats().connections,1);assert.equal(r.stats().peak,2);assert.ok(!r.outgoing.includes('EVENT')&&!r.outgoing.includes('AUTH'));
 }finally{client();await r.close();}
});
