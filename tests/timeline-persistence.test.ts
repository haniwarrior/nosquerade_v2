import {eventSource,recordEventSource} from '../src/nostr/eventSource';
import {createTimelineClient} from '../src/nostr/client';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory,IDBObjectStore} from 'fake-indexeddb';
import {seckeySigner} from '@rx-nostr/crypto';
import {TimelineDatabase,type TimelineStorage} from '../src/persistence/database';
import {TimelinePersistence} from '../src/persistence/controller';
import {packCache,validateCache,CACHE_COUNT,CACHE_BYTES,FOLLOW_MAX_AGE,type TimelineCache} from '../src/persistence/data';
import {TimelineStore,type Note} from '../src/timeline/store';
import {AccountController,type AccountState} from '../src/account/controller';
import {Preferences} from '../src/account/preferences';
import {followTimeline,watchFollowTimeline} from '../src/timeline/follow';
import {ComposerController} from '../src/compose/controller';
import {verifiedEvent} from '../src/nostr/validation';
const signer=seckeySigner('1'.repeat(64)),other=seckeySigner('2'.repeat(64)),owner=await signer.getPublicKey(),author=await other.getPublicKey();
const tick=()=>new Promise<void>(r=>setImmediate(r));
const wait=async(fn:()=>boolean)=>{for(let i=0;i<250;i++){if(fn())return;await new Promise(r=>setTimeout(r,4));}throw Error('timeout');};
const signal=()=>new AbortController().signal;
const follow=(keys=[author],at=1)=>signer.signEvent({kind:3,created_at:at,content:'',tags:keys.map(k=>['p',k])});
const note=(at=1,content='cached')=>other.signEvent({kind:1,created_at:at,content,tags:[]});
async function cache(){const n=await note(),f=await follow();recordEventSource(n,'wss://cached.example');return packCache(owner,f,Date.now(),[n],{id:n.id,top:70,y:400})!;}
function memoryStorage(value?:unknown){let raw=value,writes=0;return {storage:{read:async()=>raw,write:async(v:TimelineCache)=>{writes++;raw=structuredClone(v);},remove:async()=>{raw=undefined;},close:()=>{}} satisfies TimelineStorage,get:()=>raw,writes:()=>writes};}
function preferences(){const values=new Map<string,string>();return new Preferences({getItem:k=>values.get(k)??null,setItem:(k,v)=>{values.set(k,v);},removeItem:k=>{values.delete(k);}});}
test('IndexedDB transactions persist exact signed data/position across connections and isolate/prune three accounts',async()=>{
 const factory=new IDBFactory(),db=new TimelineDatabase(()=>factory),c=await cache();await db.write(c);assert.deepEqual(await db.read(owner,signal()),c);db.close();const reopen=new TimelineDatabase(()=>factory);assert.deepEqual(await reopen.read(owner,signal()),c);
 for(let i=2;i<=4;i++)await reopen.write({...c,owner:String(i).repeat(64),savedAt:c.savedAt+i});assert.equal(await reopen.read(owner,signal()),undefined);assert.equal((await reopen.read('4'.repeat(64),signal()) as TimelineCache).owner,'4'.repeat(64));await reopen.remove('4'.repeat(64));assert.equal(await reopen.read('4'.repeat(64),signal()),undefined);reopen.close();
});
test('cache validation rejects corrupt signatures/IDs/expiry/owner/schema/age and rebuilds author keys',async()=>{
 const c=await cache(),before=JSON.stringify(c);assert.deepEqual((await validateCache({...c,keys:['f'.repeat(64)]},owner,signal()))?.keys,[author]);
 for(const bad of [{...c,version:2},{...c,owner:author},{...c,followVerifiedAt:Date.now()-FOLLOW_MAX_AGE-1},{...c,follow:{...c.follow,sig:'0'.repeat(128)}},{...c,follow:{...c.follow,id:'0'.repeat(64)}},{...c,follow:await signer.signEvent({kind:3,created_at:1,content:'',tags:[['expiration','1']]})},{...c,savedAt:Infinity},null])assert.equal(await validateCache(bad,owner,signal()),undefined);
 const expired=await other.signEvent({kind:1,created_at:2,content:'expired',tags:[['expiration','1']]}),foreign=await signer.signEvent({kind:1,created_at:3,content:'not followed',tags:[]});
 const result=await validateCache({...c,notes:[...c.notes,{...c.notes[0],id:'e'.repeat(64)},{...c.notes[0],sig:'0'.repeat(128)},expired,foreign]},owner,signal());assert.deepEqual(result?.notes,c.notes);assert.equal(JSON.stringify(c),before);
 const abort=new AbortController();abort.abort();assert.equal(await validateCache(c,owner,abort.signal),undefined);
});
test('cache and restored memory respect event counts/byte budgets, deduplicate and preserve pending updates',async()=>{
 const f=await follow(),n=await note(),events:Note[]=[];for(let i=0;i<130;i++)events.push(await note(i+1));const c=packCache(owner,f,Date.now(),events)!;assert.equal(c.notes.length,CACHE_COUNT);assert.equal(c.notes[0].created_at,130);assert.ok(new TextEncoder().encode(JSON.stringify(c)).length<=CACHE_BYTES);
 const big=await note(200,'字'.repeat(19000)),bigEvents=Array.from({length:100},(_,i)=>({...big,id:i.toString(16).padStart(64,'0')}));assert.ok(new TextEncoder().encode(JSON.stringify(packCache(owner,f,Date.now(),bigEvents))).length<=CACHE_BYTES);
 const store=new TimelineStore(1000,[]);store.reset(false,owner);store.restore([n,n],c.position);assert.equal(store.getSnapshot().notes.length,1);const revision=store.getSnapshot().revision;store.setAtTop(true);store.receive(n);store.receive(await note(2));assert.equal(store.getSnapshot().notes.length,1);assert.equal(store.getSnapshot().pendingCount,1);store.finishRestore();assert.equal(store.getSnapshot().pendingCount,1);store.revealPending();assert.equal(store.getSnapshot().notes.length,2);assert.equal(store.getSnapshot().revision,revision);
});
test('IDB unavailable, throwing open, blocked open, quota and newer database schema fail softly',async()=>{
 const c=await cache();for(const factory of [()=>undefined,()=>{throw Error('SecurityError');},()=>({open:()=>({})}) as unknown as IDBFactory]){const db=new TimelineDatabase(factory,5);assert.equal(await db.read(owner,signal()),undefined);await db.write(c);db.close();}
 const real=new IDBFactory();await new Promise<void>((resolve,reject)=>{const r=real.open('nosquerade-timeline',2);r.onerror=()=>reject(r.error);r.onsuccess=()=>{r.result.close();resolve();};});const newer=new TimelineDatabase(()=>real);assert.equal(await newer.read(owner,signal()),undefined);newer.close();
 const quotaFactory=new IDBFactory(),quotaDb=new TimelineDatabase(()=>quotaFactory);await quotaDb.read(owner,signal());const originalPut=IDBObjectStore.prototype.put;try{IDBObjectStore.prototype.put=function(){throw new DOMException('full','QuotaExceededError');};await quotaDb.write(c);assert.equal(await quotaDb.read(owner,signal()),undefined);}finally{IDBObjectStore.prototype.put=originalPut;quotaDb.close();}
 const broken=memoryStorage(c);broken.storage.write=async()=>{throw new DOMException('full','QuotaExceededError');};const p=new TimelinePersistence(broken.storage,5),store=new TimelineStore(10,[]);store.reset(false,owner);store.restore(c.notes);store.finishRestore();const a={getSnapshot:()=>({pubkey:owner,follow:{event:c.follow,verifiedAt:c.followVerifiedAt}}),subscribe:()=>()=>{}} as unknown as AccountController;p.bind(a,store);await p.flush();assert.equal(store.getSnapshot().notes.length,1);p.dispose();
});
async function setup(c:TimelineCache|undefined,providerKey:()=>Promise<string>=async()=>owner){
 const mem=memoryStorage(c),persistence=new TimelinePersistence(mem.storage,15),store=new TimelineStore(100,[]),prefs=preferences(),targets:string[][]=[];let networkResolve!:(value:any)=>void,queries=0;
 const account=new AccountController({preferences:prefs,provider:()=>({getPublicKey:providerKey}),setRelays:()=>{},restoreTimeline:persistence.load,applyTimeline:v=>store.restore(v.notes,v.position),query:async()=>{queries++;return new Promise(r=>{networkResolve=r;});}});
 const client=createTimelineClient(store,{relays:[]});let fingerprint='';const binding=watchFollowTimeline(account,(key,authors,enabled)=>{const target=JSON.stringify([key,[...new Set(authors)].sort(),enabled]);if(target!==fingerprint){targets.push([...authors]);fingerprint=target;}client.setTimeline(key,authors,enabled);},client.setReactionAccount);
 persistence.bind(account,store);return {account,persistence,store,mem,prefs,targets,queries:()=>queries,respond:(result:any)=>networkResolve(result),close:()=>{binding.unsubscribe();account.dispose();persistence.dispose();client();}};
}
test('confirmed login restores cached posts/follows before delayed kind3, posting works and failures never blank it',async()=>{
 const c=await cache();let confirm!:(s:string)=>void;const f=await setup(c,()=>new Promise(r=>{confirm=r;}));const login=f.account.login();await tick();assert.equal(f.store.getSnapshot().notes.length,0);assert.equal(f.queries(),0);confirm(owner);await login;await wait(()=>f.queries()===1);
 try{
 assert.deepEqual(f.store.getSnapshot().notes,c.notes);assert.equal(followTimeline(f.account.getSnapshot()).status,'ready');assert.equal(f.account.getSnapshot().follow.status,'loading');assert.equal(f.account.getSnapshot().relaysReady,true);f.store.finishRestore();
 const extension={getPublicKey:async()=>owner,signEvent:(base:any)=>signer.signEvent(base)};const signed:Note[]=[],composer=new ComposerController(f.account,()=>extension,async event=>{signed.push(event);return {accepted:true,relays:[]};},{preferences:f.prefs});
 for(const mode of [undefined,'reply','quote'] as const){composer.setDraft('送信 '+mode);composer.setTarget(mode?{mode,event:c.notes[0],relayHint:'wss://hint.example'}:undefined);await composer.send();assert.equal(composer.getSnapshot().error,undefined);}
 await composer.repost(f.store.getSnapshot().notes[0],async()=>c.notes[0]);assert.equal(signed.at(-1)!.kind,6);await composer.react(f.store.getSnapshot().notes[0],'❤️',async()=>c.notes[0]);assert.equal(signed.at(-1)!.kind,7);assert.equal(signed.filter(e=>e.kind===1).length,3);assert.ok(signed.filter(e=>e.kind===1).every(e=>e.tags.some(t=>t[0]==='client')));assert.ok(await verifiedEvent(signed[0]));composer.dispose();
 f.respond({complete:false,total:1,responded:0});await wait(()=>f.account.getSnapshot().follow.status==='error');assert.equal(f.store.getSnapshot().notes.length,1);assert.equal(followTimeline(f.account.getSnapshot()).status,'ready');
 }finally{f.close();}
});
test('same verified follow set/reordered list does not reset; explicit signed empty prunes, missing response retains list',async()=>{
 const c=await cache(),f=await setup(c);try{await f.account.login();await wait(()=>f.queries()===1);const revision=f.store.getSnapshot().revision;f.respond({event:await follow([author,author],2),complete:true,total:1,responded:1});await wait(()=>f.account.getSnapshot().follow.status==='ready');assert.equal(f.store.getSnapshot().notes.length,1);assert.equal(f.store.getSnapshot().revision,revision);
 const refresh=f.account.reloadFollows();await wait(()=>f.queries()===2);f.respond({complete:true,total:1,responded:1});await refresh;assert.equal(f.store.getSnapshot().notes.length,1);
 const empty=f.account.reloadFollows();await wait(()=>f.queries()===3);f.respond({event:await follow([],3),complete:true,total:1,responded:1});await empty;assert.equal(followTimeline(f.account.getSnapshot()).status,'empty');assert.equal(f.store.getSnapshot().notes.length,0);assert.equal(f.store.getSnapshot().revision,revision);
 }finally{f.close();}
});
test('first login/no cache waits for network, stale account loads cannot apply after logout or mismatch',async()=>{
 const f=await setup(undefined);try{await f.account.login();await wait(()=>f.queries()===1);assert.equal(f.store.getSnapshot().notes.length,0);assert.equal(followTimeline(f.account.getSnapshot()).status,'loading');f.respond({complete:true,total:1,responded:1});await wait(()=>f.account.getSnapshot().follow.status==='missing');}finally{f.close();}
 const c=await cache(),prefs=preferences(),store=new TimelineStore(0,[]);let release!:(c:TimelineCache)=>void,applied=0,queries=0;
 const a=new AccountController({preferences:prefs,provider:()=>({getPublicKey:async()=>owner}),setRelays:()=>{},restoreTimeline:()=>new Promise(r=>{release=r;}),applyTimeline:()=>{applied++;},query:async()=>{queries++;return {complete:true,total:1,responded:1};}});
 const login=a.login();await wait(()=>!!release);a.logout();release(c);await login;assert.equal(a.getSnapshot().pubkey,undefined);assert.equal(applied,0);assert.equal(queries,0);a.dispose();
 const mismatch=await setup(c,async()=>author);mismatch.prefs.saveSession(owner);await mismatch.account.restore();assert.equal(mismatch.store.getSnapshot().notes.length,0);assert.equal(mismatch.queries(),0);mismatch.close();
});
test('cache can render during slow getRelays but no sign/publish until selected relays are ready',async()=>{
 const c=await cache(),prefs=preferences(),memory=memoryStorage(c),p=new TimelinePersistence(memory.storage);let release!:(v:any)=>void,restored=0,signs=0,posts=0;
 const a=new AccountController({preferences:prefs,provider:()=>({getPublicKey:async()=>owner,getRelays:()=>new Promise(r=>{release=r;})}),setRelays:()=>{},restoreTimeline:p.load,applyTimeline:()=>{restored++;},query:async()=>({complete:true,total:1,responded:1})});const extension={getPublicKey:async()=>owner,signEvent:async(base:any)=>{signs++;return signer.signEvent(base);}};const composer=new ComposerController(a,()=>extension,async()=>{posts++;return {accepted:true,relays:[]};});
 const login=a.login();await wait(()=>restored===1);assert.equal(a.getSnapshot().relaysReady,false);composer.setDraft('下書き');await composer.send();assert.equal(signs,0);assert.equal(posts,0);assert.equal(composer.getSnapshot().draft,'下書き');release({'wss://manual.example':{read:true,write:true}});await login;await composer.send();assert.equal(signs,1);assert.equal(posts,1);composer.dispose();a.dispose();p.dispose();
});
test('writes are throttled, account-keyed and quota errors do not affect UI; disposal cancels scheduling',async()=>{
 const c=await cache(),m=memoryStorage(),p=new TimelinePersistence(m.storage,20),store=new TimelineStore(100,[]);store.reset(false,owner);store.restore(c.notes);store.finishRestore();const state={pubkey:owner,follow:{event:c.follow,verifiedAt:c.followVerifiedAt}};p.bind({getSnapshot:()=>state,subscribe:()=>()=>{}} as unknown as AccountController,store,()=>c.position);
 for(let i=0;i<100;i++)p.schedule();await wait(()=>m.writes()===1);assert.deepEqual((m.get() as TimelineCache).position,c.position);store.connection('irrelevant','connected');await new Promise(r=>setTimeout(r,30));assert.equal(m.writes(),1);p.suspend();p.schedule();await new Promise(r=>setTimeout(r,25));assert.equal(m.writes(),2);p.resume();await wait(()=>m.writes()===3);p.dispose();
});

test('cached kind6/kind7 restore with existing recipient rules and safe source metadata; no event mutation',async()=>{
 const n=await note(),f=await follow(),repost=await other.signEvent({kind:6,created_at:3,content:JSON.stringify(n),tags:[['e',n.id],['p',n.pubkey]]}),reaction=await other.signEvent({kind:7,created_at:4,content:'+',tags:[['e','e'.repeat(64)],['p',owner],['k','1']]}),bad=await other.signEvent({kind:7,created_at:5,content:'+',tags:[['e','e'.repeat(64)],['p',author]]});
 const c=packCache(owner,f,Date.now(),[n,repost,reaction,bad])!,serialized=JSON.stringify(c);c.sources={[n.id]:'wss://safe.example',[repost.id]:'ws://localhost'};
 const restored=await validateCache(structuredClone(c),owner,signal());assert.deepEqual(restored?.notes.map(n=>n.kind),[7,6,1]);assert.equal(eventSource(restored!.notes.find(v=>v.id===n.id)!),'wss://safe.example');assert.equal(eventSource(restored!.notes.find(v=>v.id===repost.id)!),undefined);
 const store=new TimelineStore(10,[]),client=createTimelineClient(store,{relays:[]});client.setTimeline(owner,[]);store.restore(restored!.notes);client.setTimeline(owner,[author]);client.setReactionAccount(owner);assert.equal(store.getSnapshot().notes.some(n=>n.kind===7),true);assert.equal(await verifiedEvent(store.getSnapshot().notes[0]),true);client();assert.equal(store.getSnapshot().notes.some(n=>n.kind===7),true);const resumed=createTimelineClient(store,{relays:[]});resumed.setTimeline(owner,[author]);resumed.setReactionAccount(owner);assert.equal(store.getSnapshot().notes.some(n=>n.kind===7),true);resumed();assert.ok(serialized.includes(reaction.id));
});

test('provisional follow expiry stops only follow transport and fresh verified response re-enables without blanking cached posts',async()=>{
 const c=await cache();c.followVerifiedAt=Date.now()-FOLLOW_MAX_AGE+300;const f=await setup(c);
 try{await f.account.login();await wait(()=>f.account.getSnapshot().follow.streamExpired===true);assert.equal(f.store.getSnapshot().notes.length,1);assert.equal(followTimeline(f.account.getSnapshot()).status,'ready');assert.equal(f.account.getSnapshot().relaysReady,true);assert.match(followTimeline(f.account.getSnapshot()).message!,/購読を停止/);
 f.respond({event:c.follow,complete:true,total:1,responded:1});await wait(()=>f.account.getSnapshot().follow.status==='ready');assert.equal(f.account.getSnapshot().follow.streamExpired,false);assert.equal(f.account.getSnapshot().follow.provisional,false);assert.equal(f.store.getSnapshot().notes.length,1);
 }finally{f.close();}
});

test('verification yields in small batches so a cancelled restore cannot publish a partially checked snapshot',async()=>{
 const events:Note[]=[];for(let i=1;i<=24;i++)events.push(await note(i));const c=packCache(owner,await follow(),Date.now(),events)!,abort=new AbortController();setTimeout(()=>abort.abort(),0);assert.equal(await validateCache(c,owner,abort.signal),undefined);
});

test('refresh flush serializes after an old delayed write and persists an empty replacement',async()=>{
 const store=new TimelineStore(20,[]),f=await follow(),verifiedAt=Date.now(),db=new TimelineDatabase(()=>factory),factory=new IDBFactory();
 store.reset(false,owner);store.setReplyFilter(owner,[author],{scope:'all',includeOwn:true});
 const old=await note(),next=await note(2);store.receive(old);
 let release!:()=>void;
 const gate=new Promise<void>(r=>release=r);
 const persistence=new TimelinePersistence({read:db.read,remove:db.remove,close:db.close,write:async c=>{await gate;await db.write(c);}});
 persistence.bind({subscribe:()=>()=>{},getSnapshot:()=>({pubkey:owner,follow:{event:f,verifiedAt}})} as unknown as AccountController,store);
 void persistence.flush();store.replaceFeed('home');store.receive(next);
 const saved=persistence.flush();release();await saved;
 assert.deepEqual((await persistence.load(owner,signal()))?.notes.map(n=>n.id),[next.id]);
 store.replaceFeed('home');await persistence.flush();
 assert.deepEqual((await persistence.load(owner,signal()))?.notes,[]);
 persistence.dispose();
});
