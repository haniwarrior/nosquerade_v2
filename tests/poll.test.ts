import {verifiedUserPosts} from '../src/user/pageCache';
import {toUnsigned} from '../src/account/signer';
import test from 'node:test';
import assert from 'node:assert/strict';
import {seckeySigner} from '@rx-nostr/crypto';
import {parsePoll,pollOpen,selectedResponses,tallyPoll,POLL_LIMITS} from '../src/poll/data';
import {PollController} from '../src/poll/controller';
import type {AccountState} from '../src/account/controller';
import type {Extension} from '../src/account/nip07';
import type {Note} from '../src/timeline/store';
import {TimelineStore} from '../src/timeline/store';
import {packCache,validateCache} from '../src/persistence/data';
const raw=seckeySigner('7'.repeat(64)),signer={getPublicKey:raw.getPublicKey,signEvent:(e:Parameters<typeof toUnsigned>[0])=>raw.signEvent(toUnsigned(e))},other=seckeySigner('8'.repeat(64)),signal=()=>new AbortController().signal,now=()=>Math.floor(Date.now()/1000);
const tags=()=>[['option','a','Alpha'],['option','b','Beta'],['relay','wss://poll.example']];
const poll=async(extra:string[][]=[])=>signer.signEvent({kind:1068,content:'Question',created_at:now()-100,tags:[...tags(),...extra]});
const vote=async(p:Note,ids=['a'],at=now()-5,who=signer)=>who.signEvent({kind:1018,content:'',created_at:at,tags:[['e',p.id],...ids.map(id=>['response',id])]});
const wait=async(f:()=>unknown)=>{for(let i=0;i<300;i++){if(f())return;await new Promise(r=>setTimeout(r,5));}throw Error('timeout');};
function account(key:string,provider:Extension){let state:AccountState={pubkey:key,method:'nip07',relaysReady:true,busy:false,relays:[],source:'default',follow:{status:'ready',keys:[]},server:{status:'missing'}};const listeners=new Set<()=>void>();return {getSnapshot:()=>state,subscribe:(f:()=>void)=>{listeners.add(f);return ()=>{listeners.delete(f);};},getSigner:()=>provider,change:(pubkey?:string)=>{state={...state,pubkey};listeners.forEach(f=>f());}};}
test('poll parsing validates type, option IDs, deadline and safe relay; default single choice',async()=>{
 const p=await poll(),data=parsePoll(p);assert.equal(data.error,undefined);assert.equal(data.multiple,false);assert.deepEqual(data.options.map(o=>o.id),['a','b']);assert.equal(pollOpen(data),true);
 assert.equal(parsePoll(await poll([['polltype','multiplechoice']])).multiple,true);
 for(const extra of [[['option','a','duplicate']],[['option','bad-id','invalid']],[['polltype','invalid']],[['polltype','singlechoice'],['polltype','singlechoice']],[['endsAt','NaN']],[['endsAt','1']],[['endsAt',String(now())],['endsAt',String(now())]],[['relay','ws://poll.example']],[['relay','wss://127.0.0.1']],[['relay','wss://localhost']],[['relay','wss://a.local']]])assert.ok(parsePoll(await poll(extra)).error,JSON.stringify(extra));
 assert.equal(pollOpen(parsePoll(await poll([['endsAt',String(now()-1)]]))),false);
 assert.ok(parsePoll(await signer.signEvent({...p,tags:tags().filter(t=>t[0]!=='relay')})).error);
 assert.equal(p.content,'Question');assert.equal(pollOpen(parsePoll({...p,created_at:now()+60})),false);
});
test('signed tally rejects invalid IDs/signatures/references/times; first single response, stable latest per voter',async()=>{
 const p=await poll([['endsAt',String(now()-1)]]),data=parsePoll(p),a=await vote(p,['a','b']),b=await vote(p,['b'],now()-4),tie=await vote(p,['a'],b.created_at),second=await vote(p,['a'],now()-3,other);
 const invalid=[{...a,id:'0'.repeat(64)},{...a,sig:'0'.repeat(128)},await vote(p,['not-option']),await vote(p,['a'],p.created_at-1),await vote(p,['a'],now()),await signer.signEvent({...a,tags:[['e','0'.repeat(64)],['response','a']]}),await signer.signEvent({...a,tags:[['e',p.id],['e',p.id],['response','a']]}),await signer.signEvent({...a,kind:7})];
 const expected=b.id<tie.id?b:tie,result=await tallyPoll(data,[a,b,tie,second,...invalid,a]);assert.equal(result.voters,2);assert.equal(result.latest.get(a.pubkey)!.id,expected.id);assert.equal(result.counts.reduce((x,y)=>x+y),2);assert.deepEqual((await tallyPoll(data,[...invalid,second,tie,b,a].reverse())).counts,result.counts);assert.deepEqual(selectedResponses(data,a),['a']);
 assert.deepEqual((await tallyPoll(data,[])).counts,[0,0]);assert.equal((await tallyPoll(data,[])).voters,0);
});
test('multiple choice deduplicates responses, filters unknown choices, percentages can exceed 100%',async()=>{
 const p=await poll([['polltype','multiplechoice']]),v=await vote(p,['a','a','b','unknown']),result=await tallyPoll(parsePoll(p),[v,v]);assert.equal(result.voters,1);assert.deepEqual(result.counts,[1,1]);assert.deepEqual(selectedResponses(parsePoll(p),v),['a','b']);
 const firstUnknown=await vote(p,['unknown','a']);assert.equal(selectedResponses(parsePoll({...p,tags:tags()}),firstUnknown),undefined);
});
for(const method of ['nip07','nosskey'] as const)test(`poll ${method} signer, OK, signed retry, revote and account separation`,async()=>{
 const p=await poll(),key=await signer.getPublicKey();let signs=0,publishes:Note[]=[],accept=false,queries=0;
 const provider:Extension={method,getPublicKey:()=>signer.getPublicKey(),signEvent:async value=>{signs++;return signer.signEvent(value);}},a=account(key,provider);
 const controller=new PollController(a,async()=>{queries++;return {events:[],complete:true};},async event=>{publishes.push(event);return {accepted:accept,relays:[]};});
 try{controller.watch(p,signal());controller.watch(p,signal());await wait(()=>controller.snapshot(p.id).phase==='ready');assert.equal(queries,1);
 await Promise.all([controller.send(p,['a']),controller.send(p,['a'])]);assert.equal(signs,1);assert.equal(controller.snapshot(p.id).vote,undefined);assert.ok(controller.snapshot(p.id).error);const first=publishes[0];
 accept=true;await controller.send(p,['a']);assert.equal(signs,1);assert.deepEqual(publishes[1],first);assert.equal(controller.snapshot(p.id).vote?.id,first.id);assert.equal(queries,1);
 await controller.send(p,['b']);assert.equal(signs,2);assert.notEqual(publishes[2].id,first.id);assert.equal(publishes[2].kind,1018);assert.deepEqual(publishes[2].tags,[['e',p.id],['response','b']]);assert.equal(publishes[2].content,'');assert.equal(queries,1);
 a.change(await other.getPublicKey());assert.equal(controller.snapshot(p.id).vote,undefined);a.change();await controller.send(p,['a']);assert.equal(signs,2);
 }finally{controller.dispose();}
});
test('own query filters foreign votes, incomplete/failed state differs from unvoted; results never sign',async()=>{
 const p=await poll(),key=await signer.getPublicKey(),own=await vote(p),foreign=await vote(p,['b'],now()-2,other);let queries=0,signs=0;const controller=new PollController(account(key,{getPublicKey:()=>signer.getPublicKey(),signEvent:async e=>{signs++;return signer.signEvent(e);}}),async(_p,owner)=>{queries++;return {events:owner?[foreign,own]:[own,foreign],complete:false};},async()=>{throw Error('no publish');});
 try{controller.watch(p,signal());await wait(()=>controller.snapshot(p.id).phase==='error');assert.equal(controller.snapshot(p.id).vote?.id,own.id);const r=await controller.results(p,signal());assert.equal(r.voters,2);await controller.results(p,signal());assert.equal(queries,3);assert.equal(signs,0);}finally{controller.dispose();}
});
test('signature rejection, wrong signature payload, invalid selection and expiry never replace confirmed state',async()=>{
 const p=await poll(),key=await signer.getPublicKey(),old=await vote(p);let mode='good',publish=0;const provider:Extension={getPublicKey:()=>signer.getPublicKey(),signEvent:async e=>{if(mode==='reject')throw Error('denied');return signer.signEvent(mode==='wrong'?{...e,tags:[]} :e);}},controller=new PollController(account(key,provider),async()=>({events:[old],complete:true}),async()=>{publish++;return {accepted:true,relays:[]};});
 try{controller.watch(p,signal());await wait(()=>!!controller.snapshot(p.id).vote);for(mode of ['reject','wrong']){await controller.send(p,['b']);assert.equal(controller.snapshot(p.id).vote?.id,old.id);assert.ok(controller.snapshot(p.id).error);}await controller.send(p,['unknown']);assert.equal(publish,0);await controller.send(await poll([['endsAt',String(now()-1)]]),['a']);assert.equal(publish,0);}finally{controller.dispose();}
});
test('deadline crossing during signing and logout during async work prevent publication',async()=>{
 const p=await poll([['endsAt',String(now()+2)]]),key=await signer.getPublicKey();let release!:(event:Note)=>void,input:any,published=0;
 const a=account(key,{getPublicKey:()=>signer.getPublicKey(),signEvent:e=>{input=e;return new Promise<Note>(r=>release=r);}}),controller=new PollController(a,async()=>({events:[],complete:true}),async()=>{published++;return {accepted:true,relays:[]};});
 try{const sending=controller.send(p,['a']);await wait(()=>release);await new Promise(r=>setTimeout(r,2200));release(await signer.signEvent(input));await sending;assert.equal(published,0);assert.ok(controller.snapshot(p.id).error?.includes('締切'));
 const next=await poll();release=undefined!;const second=controller.send(next,['b']);await wait(()=>release);a.change();release(await signer.signEvent(input));await second;assert.equal(published,0);assert.equal(controller.snapshot(next.id).vote,undefined);
 }finally{controller.dispose();}
});
test('poll follows shared feed pending budget and signed cache restoration; responses stay out',async()=>{
 const p=await poll(),key=await signer.getPublicKey(),follow=await signer.signEvent({kind:3,created_at:now()-200,tags:[['p',key]],content:''}),store=new TimelineStore(0,[]);store.reset(false,key);store.receive(p);assert.equal(store.getSnapshot().notes.length,1);store.setAtTop(false);const next=await signer.signEvent({...p,created_at:now()-90});store.receive(next);assert.equal(store.getSnapshot().pendingCount,1);store.receive(await vote(p));assert.equal(store.getSnapshot().pendingCount,1);
 const cache=packCache(key,follow,now()*1000,[p]);assert.ok(cache);assert.equal((await verifiedUserPosts(key,[p],signal()))[0]?.id,p.id);assert.equal((await validateCache(cache,key,signal()))?.notes[0]?.id,p.id);assert.equal(POLL_LIMITS.resultEvents,1000);assert.equal(POLL_LIMITS.timeout,8000);
});
test('offscreen cancellation can requeue visible consumers; own queries serialize and results preempt without clearing votes',async()=>{
 const p=await poll(),q=await poll([['endsAt',String(now()+100)]]),key=await signer.getPublicKey(),own=await vote(p);let calls=0,active=0,max=0;const a=account(key,{getPublicKey:()=>signer.getPublicKey()}),controller=new PollController(a,async(_p,_owner,abort)=>{calls++;active++;max=Math.max(max,active);try{await new Promise<void>((resolve,reject)=>{const timer=setTimeout(resolve,25);abort.addEventListener('abort',()=>{clearTimeout(timer);reject(new DOMException('Aborted','AbortError'));},{once:true});});return {events:[own],complete:true};}finally{active--; }},async()=>{throw Error('no publish');});
 try{const offscreen=new AbortController();controller.watch(p,offscreen.signal);await wait(()=>calls===1);offscreen.abort();await wait(()=>controller.snapshot(p.id).phase==='idle');controller.watch(p,signal());controller.watch(q,signal());await wait(()=>controller.snapshot(p.id).phase==='ready'&&controller.snapshot(q.id).phase==='ready');assert.equal(max,1);assert.equal(controller.snapshot(p.id).vote?.id,own.id);
 controller.suspend();controller.watch(await poll([['polltype','multiplechoice']]),signal());const previous=calls;await new Promise(r=>setTimeout(r,20));assert.equal(calls,previous);controller.resume();await controller.results(p,signal());assert.equal(controller.snapshot(p.id).vote?.id,own.id);
 }finally{controller.dispose();}
});
test('cancelled result collection does not publish or resurrect account state',async()=>{
 const p=await poll(),key=await signer.getPublicKey(),a=account(key,{getPublicKey:()=>signer.getPublicKey()});let started=false;const controller=new PollController(a,async(_p,_owner,abort)=>{started=true;return new Promise((_resolve,reject)=>abort.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));},async()=>{throw Error('must not publish');});
 try{const job=new AbortController(),pending=controller.results(p,job.signal);await wait(()=>started);job.abort();await assert.rejects(pending,{name:'AbortError'});assert.equal(controller.snapshot(p.id).vote,undefined);
 const pending2=controller.results(p,signal());await new Promise(r=>setTimeout(r,10));a.change();await assert.rejects(pending2,{name:'AbortError'});assert.equal(controller.snapshot(p.id).vote,undefined);
 }finally{controller.dispose();}
});

test('malformed tags remain inert; a forged duplicate cannot suppress a valid signed vote',async()=>{
 const p=await poll(),v=await vote(p),data=parsePoll(p);assert.ok(parsePoll({...p,tags:[null] as any}).error);assert.equal(selectedResponses(data,{...v,tags:[null] as any}),undefined);const tally=await tallyPoll(data,[{...v,sig:'0'.repeat(128)},v]);assert.equal(tally.voters,1);assert.deepEqual(tally.counts,[1,0]);
});
test('retry rechecks active signer identity; no new signature on failed retry',async()=>{
 const p=await poll(),owner=await signer.getPublicKey();let key=owner,signs=0,publishes=0;const provider:Extension={getPublicKey:async()=>key,signEvent:async e=>{signs++;return signer.signEvent(e);}},controller=new PollController(account(owner,provider),async()=>({events:[],complete:true}),async()=>{publishes++;return {accepted:false,relays:[]};});
 try{await controller.send(p,['a']);key=await other.getPublicKey();await controller.send(p,['a']);assert.equal(signs,1);assert.equal(publishes,1);assert.ok(controller.snapshot(p.id).error?.includes('アカウント'));}finally{controller.dispose();}
});
