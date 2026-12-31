import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {WebSocket,WebSocketServer} from 'ws';
import {createRxNostr,createRxForwardReq,Nip11Registry} from 'rx-nostr';
import {seckeySigner} from '@rx-nostr/crypto';
import {initialAround,nextSpan,aroundQuery,type AroundState} from '../src/nostr/around';
import {npub} from '../src/account/nip07';
import {AroundHistory,trimAround,visibleAround} from '../src/user/aroundCache';
import {verifiedEvent} from '../src/nostr/validation';
import type {Note} from '../src/timeline/store';

const by=seckeySigner('3'.repeat(64)),me=seckeySigner('4'.repeat(64));
const author=await by.getPublicKey(),owner=await me.getPublicKey();
const t=86400*19000+45;
const anchor=await me.signEvent({kind:6,created_at:t,tags:[['e','1'.repeat(64)],['p',author]],content:''});
const note=(dt:number,content='test',tags:string[][]=[])=>by.signEvent({kind:1,created_at:t+dt,tags,content});
type Filter={since:number;until:number;authors?:string[];limit:number;kinds:number[]};
async function fixture(){
 const requests:Filter[]=[],events:Note[]=[];
 const status={delay:0,fail:false,open:false,authors:[author],silent:false,scope:'all' as 'all'|'none',closed:0};
 const server=createServer((_q,r)=>r.end('{}')),ws=new WebSocketServer({server});
 ws.on('connection',s=>s.on('message',async raw=>{
  const [op,id,f]=JSON.parse(String(raw));
  if(op==='CLOSE'){status.closed++;return;}
  if(op!=='REQ')return;
  requests.push(f);
  if(status.silent)return;
  if(status.delay)await new Promise(resolve=>setTimeout(resolve,status.delay));
  if(status.fail){s.send(JSON.stringify(['CLOSED',id,'error']));return;}
  const eligible=events.filter(n=>n.created_at>=f.since&&n.created_at<=f.until).sort((a,b)=>b.created_at-a.created_at);
  for(const e of eligible.slice(0,f.limit))s.send(JSON.stringify(['EVENT',id,e]));
  s.send(JSON.stringify(['EOSE',id]));
 }));
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 const url='ws://127.0.0.1:'+(server.address() as {port:number}).port;
 const rx=createRxNostr({websocketCtor:WebSocket,verifier:verifiedEvent,retry:{strategy:'off'}});
 const urls=[url];rx.setDefaultRelays(urls);
 const query=aroundQuery(rx,()=>({owner,urls,authors:status.authors,open:status.open,reply:{scope:status.scope,includeOwn:true},mention:{scope:status.scope,includeOwn:true}}),async()=>{throw Error('unexpected lookup');},()=>undefined);
 const load=(s:AroundState,d:'initial'|'older'|'newer',signal=new AbortController().signal)=>query(anchor,s,d,signal);
 return {rx,status,requests,events,load,url,urls,dispose(){rx.dispose();ws.clients.forEach(c=>c.terminate());ws.close();server.close();}};
}
test('outer repost time spans midnight, inclusive hour edges, now and disjoint manual windows',()=>{
 const s=initialAround(anchor);
 assert.deepEqual(nextSpan(s.older,'older',t+9000),{since:t-3600,until:t});
 assert.deepEqual(nextSpan(s.newer,'newer',t+30),{since:t+1,until:t+30});
 assert.equal(nextSpan(s.newer,'newer',t),undefined);
 assert.deepEqual(nextSpan({at:t-3600},'older',t),{since:t-7200,until:t-3601});
});
test('finite reads dedupe IDs, accept empty hours, retain edges on failure and manually retry, release REQs',async()=>{
 const f=await fixture();
 try{
  const a=await note(-3600),b=await note(-3600,'second');
  f.events.push(a,b,a,anchor,await note(3600),await note(7201));
  let state=await f.load(initialAround(anchor),'initial');
  assert.equal(state.notes.length,4);assert.equal(state.notes.filter(e=>e===anchor).length,1);
  assert.deepEqual(f.requests.map(r=>[r.since,r.until]),[[t-3600,t],[t+1,t+3600]]);
  assert.ok(f.requests.every(r=>r.authors?.[0]===author&&!r.kinds.includes(30023)));
  state=await f.load(state,'newer');assert.equal(state.newer.at,t+7200);
  state=await f.load(state,'older');assert.equal(state.older.at,t-7200);
  f.status.fail=true;state=await f.load(state,'newer');assert.equal(state.newer.at,t+7200);
  assert.match(state.newer.warning!,/再試行/);assert.equal(state.notes.length,4);
  f.status.fail=false;state=await f.load(state,'newer');assert.equal(state.notes.length,5);
  assert.deepEqual(f.requests.at(-2),f.requests.at(-1));
  assert.ok(f.status.closed>=4);
 }finally{f.dispose();}
});
test('zero follows never broadens, filters apply to neighbours only, explicit open mode omits authors',async()=>{
 const f=await fixture();
 try{
  f.status.authors=[];f.status.scope='none';
  f.events.push(await note(1,'reply',[['e',anchor.id,'','reply',owner]]),await note(-1,'normal'),await note(2,'nostr:'+npub(owner)),await note(-2,'cw',[['content-warning','x']]));
  assert.deepEqual((await f.load(initialAround(anchor),'initial')).notes,[anchor]);assert.equal(f.requests.length,0);
  f.status.authors=[author];assert.equal((await f.load(initialAround(anchor),'initial')).notes.length,3);
  f.status.open=true;f.status.authors=[];
  assert.equal((await f.load(initialAround(anchor),'initial')).notes.length,5);
  assert.ok(!('authors' in f.requests.at(-1)!));
 }finally{f.dispose();}
});
test('dense interval splits near first, bounded same-second expansion and continuation retain every ID',async()=>{
 const f=await fixture();
 try{
  for(let i=0;i<65;i++)f.events.push(await note(1,'same '+i));
  f.events.push(await note(3400,'distant'));
  let state=await f.load(initialAround(anchor),'initial');
  assert.ok(state.newer.pending);assert.ok(f.requests.length<=9);
  for(let i=0;state.newer.pending&&i<6;i++)state=await f.load(state,'newer');
  assert.equal(state.newer.at,t+3600);assert.equal(new Set(state.notes.map(n=>n.id)).size,67);
  assert.ok(f.requests.some(f=>f.since===f.until&&f.limit>60));
 }finally{f.dispose();}
});
test('partial EOSE advances, complete silence cancels and cannot mutate the previous page',async()=>{
 const f=await fixture(),second=await fixture();
 try{
  second.status.silent=true;f.urls.push(second.url);
  const start=initialAround(anchor);
  const state=await f.load(start,'older');assert.equal(state.older.at,t-3600);assert.match(state.older.warning!,/一部/);
  f.status.silent=true;
  const job=new AbortController(),load=f.load(state,'older',job.signal);
  setTimeout(()=>job.abort(),50);await assert.rejects(load);assert.equal(state.older.at,t-3600);
 }finally{f.dispose();second.dispose();}
});

test('bounded history retains the exact outer event, skips muted anchors and reopens evicted seconds',()=>{
 const history=new AroundHistory();
 for(let i=0;i<20;i++)history.add(String(i),anchor);
 assert.equal(history.get('0'),undefined);assert.equal(history.get('19')?.anchor,anchor);
 const notes=Array.from({length:400},(_,i)=>({...anchor,id:i.toString(16).padStart(64,'0'),pubkey:author,created_at:t+400-i}));
 const state=trimAround({...initialAround(anchor),notes:[...notes,anchor]},anchor,'newer').state;
 assert.equal(state.notes.length,300);assert.equal(state.notes.at(-1),anchor);
 assert.equal(visibleAround(state.notes,key=>key!==owner).length,299);
 assert.equal(nextSpan(state.older,'older',t+600)?.until,notes[299].created_at);
 const large=notes.slice(0,100).map(e=>({...e,content:'x'.repeat(60000)}));
 const clipped=trimAround({...state,notes:[...large,anchor]},anchor,'newer');
 assert.ok(clipped.bytes<=4*1024*1024&&clipped.state.notes.length<101);
});

test('dense relay plus silent peer retains verified rows and a resumable boundary at the direction deadline',async()=>{
 const f=await fixture(),silent=await fixture();
 try{
  silent.status.silent=true;f.urls.push(silent.url);
  for(let i=0;i<116;i++)f.events.push(await note(i+1,'near '+i));
  const state=await f.load(initialAround(anchor),'newer');
  assert.ok(state.newer.pending);
  assert.match(state.newer.warning!,/取得上限/);
  assert.doesNotMatch(state.newer.warning!,/取得できませんでした/);
  assert.ok(state.notes.length>1);
  silent.status.silent=false;
  const resumed=await f.load(state,'newer');
  assert.equal(resumed.newer.at,t+3600);
  assert.equal(resumed.notes.length,117);
 }finally{f.dispose();silent.dispose();}
});

test('fresh and reloaded ranges show posts from saturated batches before manual continuation',async()=>{
 const f=await fixture();
 try{
  for(let i=1;i<=60;i++)for(const sign of [-1,1])f.events.push(await note(sign*i,'x'.repeat(18000)));
  for(let attempt=0;attempt<2;attempt++){
   const state=await f.load(initialAround(anchor),'initial');
   assert.ok(state.older.pending&&state.newer.pending);
   const next=await f.load(state,'newer');
   assert.ok(state.notes.some(e=>e.created_at<t));
   assert.ok(state.notes.some(e=>e.created_at>t));
   assert.equal(new Set(next.notes.map(e=>e.id)).size,next.notes.length);
  }
 }finally{f.dispose();}
});

test('cold startup subscriptions do not consume the response timeout before either around REQ is sent',async()=>{
 const f=await fixture();
 const busy:import('rxjs').Subscription[]=[];
 try{
  Nip11Registry.set(f.url,{limitation:{max_subscriptions:4}});
  f.events.push(await note(-10),await note(10));
  for(let i=0;i<4;i++){
   const req=createRxForwardReq();
   busy.push(f.rx.use(req).subscribe());
   req.emit({kinds:[i+20]});
  }
  const release=()=>busy.forEach(sub=>sub.unsubscribe());
  const timer=setTimeout(release,3700);
  const first=await f.load(initialAround(anchor),'initial');
  clearTimeout(timer);release();
  const sent=f.requests.filter(r=>r.since!==undefined).length;
  const next=await f.load(first,'older');
  assert.equal(sent,2);
  assert.equal(first.notes.length,3);
  assert.equal(next.notes.length,3);
 }finally{f.dispose();}
});

test('initial EVENT after the short response timeout renders both sides without a second REQ',async()=>{
 const f=await fixture();
 try{
  f.status.delay=3900;
  const before=await note(-1),after=await note(1);
  f.events.push(before,after);
  const state=await f.load(initialAround(anchor),'initial');
  assert.deepEqual(state.notes.map(e=>e.id),[after.id,anchor.id,before.id]);
  assert.equal(state.older.warning,undefined);
  assert.equal(state.newer.warning,undefined);
  assert.equal(f.requests.length,2);
 }finally{f.dispose();}
});
