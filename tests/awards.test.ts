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
import {PENDING,awardPair} from '../src/user/award';
import {mergeChanges,readList,membership,type Query} from '../src/user/awardLists';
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
 const sent:Note[]=[],vault=new Map<string,string>();
 const state={reads:0,encrypts:0,emptyReason:undefined as "partial"|"offline"|"invalid"|undefined,ok:true,signs:0,decrypt:0,deny:false,encrypt:true,owner,complete:true,muted:false,afterSign:()=>{}};
 const signer={getPublicKey:async()=>state.owner,signEvent:async(d:Parameters<typeof me.signEvent>[0])=>{
  state.signs++;if(state.deny)throw Error();const e=await me.signEvent(d);state.afterSign();return e;
 },nip44:{encrypt:async(peer:string,text:string)=>{
  state.encrypts++;assert.equal(peer,owner);if(!state.encrypt)throw Error();
  const v='Ag'+String.fromCharCode(65+vault.size).repeat(130);vault.set(v,text);return v;
 },decrypt:async(peer:string,c:string)=>{state.decrypt++;assert.equal(peer,owner);if(!vault.has(c))throw Error();return vault.get(c);}}};
 const query:Query=async filters=>{
  if(filters.some(f=>f.kinds.includes(30078)))state.reads++;
  return {complete:state.complete,emptyReason:state.emptyReason,events:[def,award,...events].filter(e=>filters.some(f=>f.kinds.includes(e.kind)&&(!f.ids||f.ids.includes(e.id))&&(!f['#d']||f['#d'].includes(e.tags[0][1]))))};};
 const timeline=new TimelineStore(1,[]);timeline.reset(false,owner);
 const make=()=>new Awards(owner,{getSnapshot:()=>({pubkey:state.owner,relays:[{url:'wss://example.org',write:true}]}),getSigner:()=>signer,acquireFollowWrite:()=>()=>{}} as never,query,
  async e=>{sent.push(e);if(state.ok)events.push(e);return {accepted:state.ok,relays:[]};},timeline.setAwards,()=>!state.muted);
 const store=make();
 const ready=async()=>{await store.start();await store.offer(award,true,true);await wait(()=>store.badge(award));};
 return {store,make,events,ready,state,sent,vault,timeline,query,signer};
}
test('multiple recipients, verified award, ID dedup, both feeds, mute and refresh isolation',async()=>{
 const {store,ready,timeline,state}=fixture();
 assert.ok(awardPair(award,owner));assert.ok(awardPair(award,'3'.repeat(64)));assert.equal(awardPair(award,'4'.repeat(64)),undefined);
 assert.equal(awardPair({...award,tags:[...award.tags,award.tags[0]]}),undefined);
 await store.offer({...award,content:'changed'},true,true);assert.equal(store.status(award),undefined);
 await ready();await store.offer(award,true,true);
 assert.equal(store.next?.id,award.id);
 timeline.replaceFeed('home');timeline.setYaminabe(true);
 assert.deepEqual(timeline.getSnapshot().visibleNotes,[award]);assert.deepEqual(timeline.getSnapshot().inboxNotes,[award]);
 state.muted=true;assert.equal(store.next,undefined);store.stop();
});
test('set beyond visible grid prevents premature notification and duplicate acceptance',async()=>{
 const root=await me.signEvent({kind:10008,content:'',tags:[...Array(120).fill(pair).flat().map((t:string[])=>t[0]==='a'?['a',address+'2']:t),['a','30008:'+owner+':collection']],created_at:5});
 const set=await me.signEvent({kind:30008,content:'',tags:[['d','collection'],...pair],created_at:4});
 const {store,sent}=fixture(root,set);
 await store.offer(award,true,true);await wait(()=>store.badge(award));assert.equal(store.next,undefined);
 await store.start();assert.equal(store.status(award),'received');await store.act(award,false);assert.equal(sent.length,0);store.stop();
});
test('legacy migration keeps unknown fields, signature cancellation, no OK, signed retry, double click',async()=>{
 const legacy=await me.signEvent({kind:30008,tags:[['d','profile_badges'],['extra','x','y']],content:'original',created_at:2});
 const {store,ready,state,sent}=fixture(legacy);await ready();state.deny=true;await store.act(award,false);assert.equal(sent.length,0);
 state.deny=false;state.ok=false;await store.act(award,false);assert.equal(store.status(award),'open');
 state.ok=true;await Promise.all([store.act(award,false),store.act(award,false)]);
 assert.equal(sent.length,2);assert.equal(sent[0].id,sent[1].id);assert.equal(sent[1].kind,10008);
 assert.equal(sent[1].content,'original');assert.deepEqual(sent[1].tags,[['extra','x','y'],...pair]);
 assert.equal(store.status(award),'received');assert.equal(store.next,undefined);store.stop();
});
test('hold is immediate, self encrypted, cache avoids prompts, release only after successful acceptance',async()=>{
 const {store,make,ready,state,sent,timeline,vault}=fixture();await ready();
 const job=store.act(award,true);assert.equal(store.pending.length,1);assert.equal(timeline.getSnapshot().inboxNotes?.length,0);await job;
 assert.deepEqual(sent[0].tags,[['d',PENDING]]);assert.ok(!JSON.stringify(sent[0]).includes(award.id));assert.equal(sent[0].kind,30078);
 store.stop();const next=make();await next.start();assert.equal(state.decrypt,0);
 await next.restoreHeld();await wait(()=>next.badge(award));assert.equal(next.status(award),'held');
 state.ok=false;await next.act(award,false);assert.equal(next.pending.length,1);
 state.ok=true;await next.act(award,false);assert.equal(next.pending.length,0);
 assert.equal(JSON.parse(vault.get(sent.at(-1)!.content)!)[award.id].held,false);next.stop();
 mem.set(PENDING+owner,'bad');const fresh=make();await fresh.start();assert.equal(state.decrypt,1);fresh.stop();
});
test('encryption failure never publishes cleartext, dirty change survives and syncs later',async()=>{
 const {store,ready,state,sent,make}=fixture();await ready();state.encrypt=false;await store.act(award,true);
 assert.equal(sent.length,0);store.stop();state.encrypt=true;const next=make();await next.start();assert.deepEqual(next.pending,[award.id]);assert.equal(sent[0].kind,30078);next.stop();
});
test('post-signing conflict or identity change prevents publication',async()=>{
 for(const switchAccount of [true,false]){
  const {store,ready,state,sent,events}=fixture();await ready();
  const newer=await me.signEvent({kind:10008,content:'',tags:[],created_at:55});
  state.afterSign=()=>{if(switchAccount)state.owner=author;else events.push(newer);};
  await store.act(award,false);assert.equal(sent.length,0);store.stop();
 }
});
test('unknown source never treated as absence, explicit empty wins and release wins ties',async()=>{
 const empty=await me.signEvent({kind:10008,tags:[],content:'',created_at:4});
 const {query,state}=fixture(empty);state.complete=false;
 assert.equal((await readList(query,owner,false,signal))?.id,empty.id);
 await assert.rejects(readList(query,owner,true,signal));
 assert.equal((await membership(query,owner,empty,signal)).size,0);
 const held={[award.id]:{held:true,at:1}},released={[award.id]:{held:false,at:1}};
 assert.deepEqual(mergeChanges(held,released,held),released);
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
test('foreign viewers have no actions; re-award has independent state, accepted coordinate supersedes old hold',async()=>{
 const {store,ready}=fixture();await ready();await store.act(award,true);
 const again=await issuer.signEvent({kind:8,tags:award.tags,content:'',created_at:45});
 const foreign=await issuer.signEvent({kind:8,tags:award.tags.slice(0,2),content:'',created_at:46});
 await store.offer(foreign);assert.equal(store.status(foreign),undefined);
 await store.offer(again,true,true);assert.equal(store.next?.id,again.id);
 await store.act(again,false);assert.equal(store.status(award),'received');assert.equal(store.pending.length,0);store.stop();
});
test('newer encrypted release wins; unknown ciphertext blocks writes and does not erase local holds',async()=>{
 const {store,ready,vault,events,sent,make,state}=fixture();await ready();await store.act(award,true);store.stop();
 const remote=async (c:string,delta:number)=>me.signEvent({kind:30078,tags:[['d',PENDING]],content:c,created_at:sent[0].created_at+delta});
 const cipher='Ag'+'Z'.repeat(130);events.push(await remote(cipher,1));
 const locked=make();await locked.start();assert.deepEqual(locked.pending,[award.id]);assert.equal(sent.length,1);locked.stop();
 vault.set(cipher,JSON.stringify({[award.id]:{at:Date.now()+100,held:false}}));
 const restored=make();await restored.start();assert.equal(restored.pending.length,0);assert.equal(state.decrypt,2);
 await restored.start(false);assert.equal(state.decrypt,2);assert.equal(sent.length,1);restored.stop();
});
test('pending sync failure after accepted OK only retries the encrypted update',async()=>{
 const {store,ready,make,state,sent}=fixture();await ready();await store.act(award,true);
 state.encrypt=false;await store.act(award,false);assert.equal(store.status(award),'received');store.stop();
 state.encrypt=true;const next=make();await next.start();
 assert.deepEqual(sent.map(e=>e.kind),[30078,10008,30078]);assert.equal(next.pending.length,0);next.stop();
});
test('live badge queue independent of home and inbox and no lookup before CW disclosure',async()=>{
 const {store,timeline}=fixture();await store.start();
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
  assert.equal(store.next,undefined);await store.act(award,false);assert.equal(sent.length,0);store.stop();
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

test('pending list: normal absence, partial empty and offline have distinct outcomes; resume is throttled even after failure',async t=>{
 let now=Date.now();t.mock.method(Date,'now',()=>now);
 for(const reason of [undefined,'partial','offline','invalid'] as const){
  const {store,state,sent}=fixture();
  state.complete=!reason;state.emptyReason=reason;
  const notices:string[]=[];
  const consume=()=>{if(store.notice)notices.push(store.notice);store.notice='';};
  await Promise.all([store.start(),store.start(false),store.start()]);consume();
  now+=299999;await store.start(false);await store.start();consume();
  assert.equal(state.reads,1);
  now++;await store.start(false);consume();
  assert.deepEqual([state.reads,state.decrypt,state.encrypts,state.signs,sent.length],[2,0,0,0,0]);
  assert.equal(notices.length,reason==='invalid'||reason==='offline'?1:0);
  assert.ok(!mem.has(PENDING+owner));store.stop();
 }
});
test('same version skips decryption; unsupported, denied or failed newer ciphertext preserves local changes',async()=>{
 for(const failure of ['unsupported','denied','failed']){
  const {store,ready,state,sent,events,make,signer}=fixture();
  await ready();await store.act(award,true);store.stop();
  const cached=make();await cached.start();cached.stop();
  assert.deepEqual([state.decrypt,state.encrypts,state.signs],[0,1,1]);
  events.push(await me.signEvent({kind:30078,tags:[['d',PENDING]],content:'Ag'+'Z'.repeat(130),created_at:sent[0].created_at+1}));
  if(failure==='unsupported')Reflect.deleteProperty(signer.nip44,'decrypt');
  if(failure==='denied')signer.nip44.decrypt=async()=>{state.decrypt++;throw Error('rejected');};
  const next=make();await next.start();
  assert.match(next.notice,/復号/);assert.deepEqual(next.pending,[award.id]);
  assert.deepEqual([state.decrypt,state.encrypts,state.signs,sent.length],[failure==='unsupported'?0:1,1,1,1]);
  next.stop();
 }
});
test('hold survives partial read, signature refusal and no OK; retry never publishes an empty list',async()=>{
 for(const failure of ['partial','sign','send']){
  const {store,ready,state,sent,make}=fixture();await ready();
  state.ok=false;state.deny=failure==='sign';
  if(failure==='partial'){state.complete=false;state.emptyReason='partial';}
  await store.act(award,true);assert.match(store.notice,/端末.*未同期/);store.stop();
  const attempts=failure==='partial'?0:1;
  assert.deepEqual([state.decrypt,state.encrypts,state.signs,sent.length],[0,attempts,attempts,failure==='send'?1:0]);
  state.ok=true;state.deny=false;state.complete=true;
  const next=make();await next.start();assert.deepEqual(next.pending,[award.id]);
  assert.deepEqual([state.decrypt,state.encrypts,state.signs],[0,attempts+1,attempts+1]);
  assert.equal(sent.at(-1)?.kind,30078);next.stop();
 }
});

test('failed hold write reuses signed ciphertext on resume without repeating the action notice',async t=>{
 let now=Date.now();t.mock.method(Date,'now',()=>now);
 const {store,state,ready,sent}=fixture();await ready();state.ok=false;
 await store.act(award,true);assert.match(store.notice,/端末.*未同期/);store.notice='';
 now+=300001;await store.start(false);
 assert.equal(store.notice,'');assert.deepEqual(store.pending,[award.id]);
 state.ok=true;now+=300001;await store.start(false);
 assert.deepEqual([state.decrypt,state.encrypts,state.signs,sent.length],[0,1,1,3]);
 assert.equal(new Set(sent.map(e=>e.id)).size,1);store.stop();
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
