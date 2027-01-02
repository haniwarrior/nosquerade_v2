import {npub} from '../src/account/nip07';
import {replyFilterSettings} from '../src/replyFilter/data';
import test from 'node:test';
import assert from 'node:assert/strict';
import {seckeySigner} from '@rx-nostr/crypto';
import {Nip11Registry} from 'rx-nostr';
import {WebSocket,WebSocketServer} from 'ws';
import {createTimelineClient} from '../src/nostr/client';
import {TimelineStore,type Note} from '../src/timeline/store';
import {postPresentation} from '../src/post/presentation';
import {Awards} from '../src/user/awards';
import {awardPair} from '../src/user/award';
import {readList,membership,type Query} from '../src/user/awardLists';
import {composePayload} from '../src/compose/target';
import {commentPayload} from '../src/compose/comment';
import {commentThread,replyableComment} from '../src/post/comment';
import {reactionPayload} from '../src/reaction/events';
import {repostPayload} from '../src/compose/repost';
import {zapEvent,zapTarget} from '../src/zap/data';

const me=seckeySigner('1'.repeat(64)),issuer=seckeySigner('2'.repeat(64));
const owner=await me.getPublicKey(),author=await issuer.getPublicKey(),address='30009:'+author+':test';
const award=await issuer.signEvent({kind:8,content:'',tags:[['a',address],['p',author],['p','3'.repeat(64)],['p',owner]],created_at:42});
const def=await issuer.signEvent({kind:30009,content:'',tags:[['d','test'],['name','金賞']],created_at:31});
const pair=[['a',address],['e',award.id]];
const signal=new AbortController().signal;
const wait=async(fn:()=>unknown)=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,20));}throw Error('timeout');};
const mem=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{value:{getItem:(k:string)=>mem.get(k),setItem:(k:string,v:string)=>mem.set(k,v)},configurable:true});
function fixture(...events:Note[]){
 mem.clear();
 const sent:Note[]=[];
 const state={reads:0,ok:true,signs:0,deny:false,owner,complete:true,muted:false,afterSign:()=>{}};
 const signer={getPublicKey:async()=>state.owner,signEvent:async(d:Parameters<typeof me.signEvent>[0])=>{
  state.signs++;if(state.deny)throw Error();const e=await me.signEvent(d);state.afterSign();return e;
 }};
 const query:Query=async filters=>{
  if(filters.some(f=>f.kinds.includes(10008)))state.reads++;
  return {complete:state.complete,events:[def,award,...events].filter(e=>filters.some(f=>f.kinds.includes(e.kind)&&(!f.ids||f.ids.includes(e.id))&&(!f['#d']||f['#d'].includes(e.tags[0][1]))))};};
 const timeline=new TimelineStore(1,[]);timeline.reset(false,owner);
 const make=(read:Query=query,diagnostic?:import('../src/diagnostics').Diagnostic)=>new Awards(owner,{getSnapshot:()=>({pubkey:state.owner,relays:[{url:'wss://example.org',write:true}]}),getSigner:()=>signer,acquireFollowWrite:()=>()=>{}} as never,read,
  async e=>{sent.push(e);if(state.ok)events.push(e);return {accepted:state.ok,relays:[]};},timeline.setAwards,()=>!state.muted,diagnostic);
 const store=make();
 const ready=async()=>{await store.offer(award,true,true,true);await wait(()=>store.badge(award));};
 return {store,make,events,ready,state,sent,timeline,query,signer};
}
test('multiple recipients, verified award, ID dedup, both feeds, mute and refresh isolation',async()=>{
 const {store,ready,timeline,state}=fixture();
 assert.ok(awardPair(award,owner));assert.ok(awardPair(award,'3'.repeat(64)));assert.equal(awardPair(award,'4'.repeat(64)),undefined);
 assert.equal(awardPair({...award,tags:[...award.tags,award.tags[0]]}),undefined);
 await store.offer({...award,content:'changed'},true,true);assert.equal(store.status(award),undefined);
 await ready();await store.offer(award,true,true,true);
 assert.equal(store.status(award),'open');
 timeline.replaceFeed('home');timeline.setYaminabe(true);
 assert.deepEqual(timeline.getSnapshot().visibleNotes,[award]);assert.deepEqual(timeline.getSnapshot().inboxNotes,[award]);
 state.muted=true;await store.accept(award);assert.equal(state.signs,0);store.stop();
});
test('set beyond visible grid prevents duplicate acceptance',async()=>{
 const root=await me.signEvent({kind:10008,content:'',tags:[...Array(120).fill(pair).flat().map((t:string[])=>t[0]==='a'?['a',address+'2']:t),['a','30008:'+owner+':collection']],created_at:5});
 const set=await me.signEvent({kind:30008,content:'',tags:[['d','collection'],...pair],created_at:4});
 const {store,sent}=fixture(root,set);
 await store.offer(award,true,true,true);await wait(()=>store.badge(award));
 assert.equal(store.status(award),'received');await store.accept(award);assert.equal(sent.length,0);store.stop();
});
test('legacy migration keeps unknown fields, signature cancellation, no OK, signed retry, double click',async()=>{
 const legacy=await me.signEvent({kind:30008,tags:[['d','profile_badges'],['extra','x','y']],content:'original',created_at:2});
 const {store,ready,state,sent}=fixture(legacy);await ready();state.deny=true;await store.accept(award);assert.equal(sent.length,0);
 state.deny=false;state.ok=false;await store.accept(award);assert.equal(store.status(award),'open');
 state.ok=true;await Promise.all([store.accept(award),store.accept(award)]);
 assert.equal(sent.length,2);assert.equal(sent[0].id,sent[1].id);assert.equal(sent[1].kind,10008);
 assert.equal(sent[1].content,'original');assert.deepEqual(sent[1].tags,[['extra','x','y'],...pair]);
 assert.equal(store.status(award),'received');store.stop();
});
test('post-signing conflict or identity change prevents publication',async()=>{
 for(const switchAccount of [true,false]){
  const {store,ready,state,sent,events}=fixture();await ready();
  const newer=await me.signEvent({kind:10008,content:'',tags:[],created_at:55});
  state.afterSign=()=>{if(switchAccount)state.owner=author;else events.push(newer);};
  await store.accept(award);assert.equal(sent.length,0);store.stop();
 }
});
test('unknown source never treated as absence, explicit empty wins',async()=>{
 const empty=await me.signEvent({kind:10008,tags:[],content:'',created_at:4});
 const {query,state}=fixture(empty);state.complete=false;
 assert.equal((await readList(query,owner,signal))?.id,empty.id);
 await assert.rejects(readList(async()=>({events:[],complete:false}),owner,signal));
 assert.equal((await membership(query,owner,empty,signal)).size,0);
});
test('award is the NIP-22 root and parent, quote, repost, reaction and zap target',async()=>{
 const reply=await commentPayload('ok',{mode:'reply',event:award},undefined,signal);
 assert.deepEqual(reply.tags.map(t=>t.slice(0,2)),[['E',award.id],['K','8'],['P',author],['e',award.id],['k','8'],['p',author]]);
 const event=await me.signEvent({...reply,created_at:55});assert.ok(replyableComment(event));
 const nested=await commentPayload('yes',{mode:'reply',event},async()=>award,signal);
 const thread=commentThread(await me.signEvent({...nested,created_at:56}));
 assert.equal(thread?.root.id,award.id);assert.equal(thread?.parent.id,event.id);
 const quote=composePayload('q',owner,{mode:'quote',event:award});assert.match(quote.content,/nostr:nevent/);assert.equal(quote.tags[0][1],award.id);
 for(const result of [repostPayload(award,'wss://example.org'),reactionPayload(award,'❤️')]){
  assert.deepEqual(result.tags.filter(t=>t[0]==='p').map(t=>t[1]),[author]);assert.ok(result.tags.some(t=>t[0]==='k'&&t[1]==='8'));
 }
 assert.ok(zapEvent(award));assert.equal(zapTarget(award)?.pubkey,author);
});
test('shared inbox REQ keeps full reply budget, no broad subscription and only one verified award',async()=>{
 const server=new WebSocketServer({host:'127.0.0.1',port:0});
 await new Promise<void>(resolve=>server.once('listening',resolve));
 const address=server.address();if(!address||typeof address==='string')throw Error();
 const url='ws://127.0.0.1:'+address.port;Nip11Registry.set(url,{});
 const rows:Note[]=[],requests:any[]=[];
 server.on('connection',ws=>ws.on('message',raw=>{
  const [op,id,...filters]=JSON.parse(raw.toString());if(op!=='REQ')return;
  requests.push(filters);
  if(filters.some((f:{kinds:number[]})=>f.kinds.includes(8)))ws.send(JSON.stringify(['EVENT',id,award]));
  ws.send(JSON.stringify(['EOSE',id]));
 }));
 const client=createTimelineClient(new TimelineStore(1,[]),{relays:[url],websocketCtor:WebSocket,award:e=>rows.push(e)});
 try{
  client.setTimeline(owner,[],false);client.setReplyFilter(owner,{scope:'all',includeOwn:true} as never);
  await wait(()=>rows.length);assert.equal(rows[0].id,award.id);
  const req=requests.find(r=>r.some((f:any)=>f.kinds.includes(8)));
  assert.equal(req[0].limit,100);assert.deepEqual(req[1],{kinds:[8],'#p':[owner],limit:32});
 }finally{client();server.clients.forEach(ws=>ws.terminate());server.close();}
});
test('foreign viewers have no actions; re-award has independent state, acceptance covers both IDs',async()=>{
 const {store,ready}=fixture();await ready();
 const again=await issuer.signEvent({kind:8,tags:award.tags,content:'',created_at:45});
 const foreign=await issuer.signEvent({kind:8,tags:award.tags.slice(0,2),content:'',created_at:46});
 await store.offer(foreign);assert.equal(store.status(foreign),undefined);
 await store.offer(again,true,true);assert.equal(store.status(again),'open');
 await store.accept(again);assert.equal(store.status(award),'received');store.stop();
});
test('live badge queue independent of home and inbox and no lookup before CW disclosure',async()=>{
 const {store,timeline}=fixture();
 const cw=await issuer.signEvent({kind:8,tags:[...award.tags,['content-warning','CW']],content:'',created_at:48});
 timeline.setAtTop(false);await store.offer(cw,false,true);
 await new Promise(r=>setTimeout(r,100));assert.equal(store.badge(cw),undefined);
 assert.equal(timeline.getSnapshot().visiblePendingCount,1);
 timeline.revealPending();assert.equal(timeline.getSnapshot().visibleNotes?.[0].id,cw.id);
 assert.equal(timeline.getSnapshot().inboxPendingCount,1);await store.offer(cw);await wait(()=>store.badge(cw));store.stop();
});
test('missing source, unavailable referenced set and invalid signatures block list writes',async()=>{
 const root=await me.signEvent({kind:10008,tags:[['a','30008:'+owner+':missing']],created_at:5,content:''});
 for(const events of [[],[root],[{...root,content:'invalid'}]]){
  const {store,ready,state,sent}=fixture(...events);state.complete=!!events.length;await ready();
  await store.accept(award);assert.equal(sent.length,0);store.stop();
 }
});

test('reply resolver rechecks settle with visible or queued awards and keep snapshot identity',()=>{
 const store=new TimelineStore(1,[]);
 store.reset(false,owner);
 store.setReplyFilter(owner,[],{scope:'all',includeOwn:true} as never);
 let calls=0;
 const off=store.subscribe(()=>{calls++;});
 const stable=()=>{
  const before=store.getSnapshot(),count=calls;
  store.refreshReplyView();
  assert.equal(calls,count);
  assert.equal(store.getSnapshot(),before);
 };
 store.setAwards([award]);stable();
 store.setAwards([]);stable();
 store.setAtTop(false);store.setAwards([award],award.id);stable();
 assert.equal(store.getSnapshot().visiblePendingCount,1);
 assert.equal(store.getSnapshot().inboxPendingCount,1);
 store.revealPending();stable();
 store.setFeedTab('inbox');stable();
 store.setMuteFilter(owner,()=>false);stable();
 assert.equal(store.getSnapshot().inboxNotes?.length,0);
 store.setMuteFilter(owner,()=>true);stable();
 assert.equal(store.getSnapshot().inboxNotes?.[0],award);
 off();
});

test('award header checks all recipients locally, independently of profile acceptance',async()=>{
 const recipients=[author,'3'.repeat(64),owner];
 const header=(viewer?:string)=>postPresentation(award,viewer,undefined,()=>assert.fail('unexpected lookup')).state.header;
 for(const viewer of recipients)assert.equal(header(viewer),'directed');
 assert.equal(header('4'.repeat(64)),'standard');
 assert.equal(header(),'standard');
 const invalid={...award,tags:[...award.tags,award.tags[0]]};
 assert.equal(postPresentation(invalid,owner).state.header,'standard');
 const base=await me.signEvent({kind:10008,tags:pair,content:'',created_at:50});
 const {store,ready}=fixture(base);await ready();
 assert.equal(store.status(award),'received');assert.equal(header(owner),'directed');
 assert.equal(store.canAccept(award),false);store.stop();
});

test('award history competes for 100 slots regardless of arrival, restoration, refresh and same-second ties',()=>{
 const row=(time:number,id:number,kind=1):Note=>({...award,created_at:time,id:id.toString(16).padStart(64,'0'),kind,tags:kind===8?award.tags:[]});
 const posts=Array.from({length:100},(_,i)=>row(100+i,100+i));
 const old=[1,2,3].map(i=>row(i,i,8));
 const recent=[1,2,3].map(i=>row(200+i,200+i,8));
 for(const mode of ['early','late','restore','pending','refresh','open']){
  const s=new TimelineStore(300,[]);s.reset(false,owner);
  if(mode==='open')s.setYaminabe(true);
  if(mode!=='late')s.setAwards([...old]);
  if(mode==='refresh'){posts.forEach(s.receive);s.replaceFeed('home');assert.deepEqual(s.getSnapshot().visibleNotes,old.slice().reverse());}
  if(mode==='pending')s.setAtTop(false);
  if(mode==='restore'){s.restore(posts);s.finishRestore();}
  else posts.forEach(s.receive);
  if(mode==='pending')s.revealPending();
  if(mode==='late')s.setAwards([...old]);
  const view=()=>s.getSnapshot().visibleNotes!;
  assert.deepEqual(view().map(n=>n.id),posts.slice().reverse().map(n=>n.id),mode);
  assert.equal(s.findEvent(old[0].id),old[0]);
  s.setAwards([...recent,...old,recent[0]]);
  assert.deepEqual(view(),[...recent.slice().reverse(),...posts.slice(3).reverse()]);
  s.setAwards([row(100,10,8),row(100,300,8)]);
  assert.equal(view().length,100);assert.equal(view().at(-1)?.id,row(100,10).id);
  const fresh=row(Math.floor(Date.now()/1000)+1,400,8);
  s.setAtTop(false);s.setAwards([fresh],fresh.id);
  assert.equal(s.getSnapshot().visiblePendingCount,1);
  s.revealPending();
  assert.equal(view().length,101);
 }
});

test('inbox merges awards against its own history independently of the home cutoff',()=>{
 const s=new TimelineStore(1000,[]);s.reset(false,owner);
 s.setReplyFilter(owner,[author],replyFilterSettings(null));
 const posts=Array.from({length:100},(_,i)=>({...award,kind:1,tags:[],id:String(i).padStart(64,'0'),created_at:500+i}));
 posts.forEach(s.receive);
 s.restoreInbox(owner,posts.map((p,i)=>({...p,created_at:100+i,id:String(i+200).padStart(64,'0'),content:'nostr:'+npub(owner)})));
 const inside={...award,created_at:150};
 s.setAwards([inside]);s.setFeedTab('inbox');
 assert.equal(s.getSnapshot().visibleNotes!.length,100);
 assert.ok(!s.getSnapshot().visibleNotes!.includes(inside));
 assert.equal(s.getSnapshot().inboxNotes!.length,100);
 assert.ok(s.getSnapshot().inboxNotes!.includes(inside));
 s.setAwards([award]);assert.equal(s.getSnapshot().inboxNotes!.length,100);
 assert.ok(!s.getSnapshot().inboxNotes!.includes(award));
});

test('57th recipient accepts once with 10 read relays and 8 query slots',async()=>{
 const queried=new Set<number>(),kinds=new Set<number>();
 const batch=await issuer.signEvent({kind:8,content:'',created_at:72,tags:[['a',address],...Array.from({length:56},(_,i)=>['p',(i+10).toString(16).padStart(64,'0')]),['p',owner]]});
 const original=await me.signEvent({kind:10008,created_at:50,content:'keep',tags:[['a',address+'old'],['e','5'.repeat(64)],['x','keep']]});
 const f=fixture(original);
 const servers=await Promise.all(Array.from({length:10},async (_,index)=>{
  const server=new WebSocketServer({host:'127.0.0.1',port:0});
  await new Promise<void>(resolve=>server.once('listening',resolve));
  const socket=server.address();if(!socket||typeof socket==='string')throw Error();
  const url='ws://127.0.0.1:'+socket.port;Nip11Registry.set(url,{});
  server.on('connection',ws=>ws.on('message',raw=>{
   const [op,id,...filters]=JSON.parse(raw.toString());if(op!=='REQ')return;
   queried.add(index);for(const q of filters)for(const k of q.kinds??[])kinds.add(k);
   if(index===1)return;
   if(!index)for(const e of [def,...f.events])if(filters.some((q:{kinds:number[]})=>q.kinds.includes(e.kind)))ws.send(JSON.stringify(['EVENT',id,e]));
   ws.send(JSON.stringify(['EOSE',id]));
  }));
  return {server,url};
 }));
 const client=createTimelineClient(new TimelineStore(1,[]),{relays:servers.map(s=>s.url),websocketCtor:WebSocket});
 const store=f.make(client.queryBadges);
 try{
  await store.offer(batch,true,true);
  assert.equal(queried.size,0);
  await store.offer(batch);await wait(()=>store.badge(batch)&&!store.busy);
  assert.ok(awardPair(batch,owner));assert.equal(store.busy,false);
  assert.equal(store.status(batch),'open');
  assert.equal(f.state.signs,0);
  await store.accept(batch);await store.accept(batch);
  assert.equal(store.status(batch),'received');assert.equal(f.sent.length,1);
  assert.deepEqual(f.sent[0].tags,[...original.tags,['a',address],['e',batch.id]]);
  assert.equal(f.sent[0].content,'keep');
  assert.equal(queried.size,8);
  assert.ok(!kinds.has(30078));assert.equal(f.sent[0].kind,10008);
 }finally{store.stop();client();for(const {server} of servers){server.clients.forEach(ws=>ws.terminate());server.close();}}
});

test('failed public read never creates an empty list; manual retry reuses the latest legacy source',async()=>{
 const f=fixture();f.state.complete=false;
 await f.ready();
 assert.equal(f.store.status(award),'unavailable');
 assert.equal(f.store.problem(award),'公開バッジ一覧');
 await f.store.accept(award);assert.equal(f.state.signs,0);
 const old=await me.signEvent({kind:10008,content:'older',tags:pair,created_at:20});
 const legacy=await me.signEvent({kind:30008,content:'keep',tags:[['d','profile_badges'],['extra','legacy']],created_at:30});
 f.events.push(old,legacy);
 await Promise.all([f.store.retryCheck(award),f.store.retryCheck(award)]);
 assert.equal(f.state.reads,2);assert.equal(f.store.canAccept(award),true);
 assert.equal(f.store.problem(award),undefined);assert.equal(f.state.signs,0);
 await f.store.accept(award);
 assert.equal(f.sent.length,1);assert.equal(f.sent[0].content,'keep');
 assert.deepEqual(f.sent[0].tags,[['extra','legacy'],...pair]);f.store.stop();
});
test('missing profile set and missing same-coordinate award stay blocked until verified on retry',async()=>{
 const root=await me.signEvent({kind:10008,tags:[['a','30008:'+owner+':set']],created_at:5,content:''});
 const prior=await issuer.signEvent({kind:8,content:'',tags:award.tags,created_at:40});
 const set=await me.signEvent({kind:30008,tags:[['d','set'],['a',address],['e',prior.id]],created_at:4,content:''});
 const f=fixture(root);await f.ready();
 assert.match(f.store.problem(award)!,/参照セット/);
 f.events.push(set);await f.store.retryCheck(award);
 await wait(()=>f.store.problem(award)==='登録済みの授与');
 assert.equal(f.store.canAccept(award),false);
 f.events.push(prior);await f.store.retryCheck(award);
 await wait(()=>f.store.status(award)==='received');
 await f.store.accept(award);assert.equal(f.state.signs,0);f.store.stop();
});
