import {test} from 'node:test';import assert from 'node:assert/strict';import {seckeySigner} from '@rx-nostr/crypto';
import {AccountController} from '../src/account/controller';import {Preferences} from '../src/account/preferences';import {FollowController} from '../src/follow/controller';import {followTemplate,followDifferences,sameFollows} from '../src/follow/events';import type {Note} from '../src/timeline/store';import type {AccountQueryResult} from '../src/nostr/replaceable';import {watchFollowTimeline} from '../src/timeline/follow';
const signer=seckeySigner('1'.repeat(64)),owner=await signer.getPublicKey(),target=await seckeySigner('2'.repeat(64)).getPublicKey(),a='a'.repeat(64),b='b'.repeat(64),c='c'.repeat(64),tick=()=>new Promise(r=>setImmediate(r));
const metadata=(time:number,keys:string[],extra:string[][]=[],content='relay content')=>signer.signEvent({kind:3,created_at:time,content,tags:[...keys.map(k=>['p',k,'wss://hint.example','petname']),...extra]});
async function wait(fn:()=>unknown){for(let i=0;i<200;i++){if(fn())return;await tick();}throw Error('timeout');}
async function fixture(initial?:Note){
 const memory=new Map<string,string>(),prefs=new Preferences({getItem:k=>memory.get(k)??null,setItem:(k,v)=>{memory.set(k,v);},removeItem:k=>{memory.delete(k);}});prefs.save(owner,[{url:'wss://read.example',read:true,write:false},{url:'wss://write.example',read:false,write:true}]);
 let signs=0,accepted=true,remote:AccountQueryResult={event:initial,complete:true,responded:1,total:1},fetches=0;const sent:Note[]=[],urls:string[][]=[];
 const extension={getPublicKey:async()=>owner,signEvent:async(value:any)=>{signs++;return signer.signEvent(value);}};
 const account=new AccountController({preferences:prefs,provider:()=>extension,setRelays:()=>{},query:async()=>({event:initial,complete:true,responded:1,total:1})});await account.login();await wait(()=>['ready','missing'].includes(account.getSnapshot().follow.status));
 const follow=new FollowController({account,provider:()=>extension,query:async()=>{fetches++;return remote;},publish:async(event,to)=>{sent.push(event);urls.push([...to]);return {accepted,relays:[]};}});
 return {account,follow,sent,urls,extension,signer,signs:()=>signs,fetches:()=>fetches,remote:(result:AccountQueryResult)=>{remote=result;},accepted:(value:boolean)=>{accepted=value;},dispose:()=>{follow.dispose();account.dispose();}};
}
test('kind3 surgery preserves content, hints, petnames, unknown tags and order; target removal only, immutable source',async()=>{
 const base=await metadata(1,[a,b],[['x','opaque'],['p',a,'wss://second.example','alias'],['client','other']]);const before=structuredClone(base),add=followTemplate(base,target,true,100);
 assert.equal(add.content,base.content);assert.deepEqual(add.tags.slice(0,-1),base.tags);assert.deepEqual(add.tags.at(-1),['p',target,'','']);assert.equal(add.created_at,100);assert.deepEqual(base,before);
 const remove=followTemplate(base,a,false,100);assert.deepEqual(remove.tags,base.tags.filter(t=>!(t[0]==='p'&&t[1]===a)));assert.equal(sameFollows([a,b,a],[b,a]),true);
 const diff=followDifferences([a],[a,target],target,true);assert.deepEqual(diff,[{key:target,follow:true,requested:true}]);assert.equal(followDifferences([a],[b],c,true).length,3);
});
test('same A/B follows with current writes only, accepted kind3 updates switch and timeline after publication',async()=>{
 const base=await metadata(1,[a]),f=await fixture(base),bindings:readonly string[][]=[];const calls:string[][]=[];const binding=watchFollowTimeline(f.account,(_owner,keys)=>calls.push([...keys]));
 await f.follow.start(target);assert.equal(f.follow.getSnapshot().phase,'idle');assert.equal(f.signs(),1);assert.deepEqual(f.urls,[['wss://write.example']]);assert.deepEqual(f.account.getSnapshot().follow.keys,[a,target]);assert.ok(calls.some(keys=>keys.includes(target)));assert.equal(f.account.getSnapshot().followWriting,false);binding.unsubscribe();f.dispose();
});
test('conflict cancellation changes nothing; confirmation bases event on B, including current operation exactly once',async()=>{
 const base=await metadata(1,[a]),remote=await metadata(2,[b],[['x','preserve']],'B content'),f=await fixture(base);f.remote({event:remote,complete:true,responded:2,total:2});
 await f.follow.start(target);assert.equal(f.follow.getSnapshot().phase,'confirm');assert.equal(f.signs(),0);assert.equal(f.follow.getSnapshot().differences?.length,3);f.follow.cancel();assert.equal(f.account.getSnapshot().follow.event?.id,base.id);assert.equal(f.sent.length,0);
 await f.follow.start(target);await f.follow.continue();assert.equal(f.sent[0].content,'B content');assert.deepEqual(f.sent[0].tags,followTemplate(remote,target,true).tags);assert.deepEqual(f.account.getSnapshot().follow.keys,[b,target]);f.dispose();
});
test('partial responses proceed silently; missing evidence prevents signing; retry maintains desire; genuine missing list initializes safely',async()=>{
 const base=await metadata(1,[a]),f=await fixture(base);f.remote({complete:false,responded:0,total:2});await f.follow.start(target);assert.equal(f.follow.getSnapshot().phase,'fetch-error');assert.equal(f.signs(),0);
 f.remote({event:base,complete:false,responded:1,total:2});f.follow.retryOperation();await wait(()=>f.follow.getSnapshot().phase==='idle');assert.equal(f.signs(),1);assert.equal(f.fetches(),2);assert.ok(f.account.getSnapshot().follow.keys.includes(target));f.dispose();
 const missing=await fixture();await missing.follow.start(target);assert.equal(missing.sent[0].content,'');assert.deepEqual(missing.account.getSnapshot().follow.keys,[target]);missing.dispose();
});
test('missing on relays retains held signed list; already desired B adopts without new signature; self-follow is inert',async()=>{
 const base=await metadata(1,[a]),f=await fixture(base);f.remote({complete:true,responded:1,total:1});await f.follow.start(target);assert.deepEqual(f.sent[0].tags.slice(0,-1),base.tags);f.dispose();
 const g=await fixture(base),remote=await metadata(2,[a,target]);g.remote({event:remote,complete:true,responded:1,total:1});await g.follow.start(target);assert.equal(g.follow.getSnapshot().phase,'confirm');await g.follow.continue();assert.equal(g.signs(),0);assert.equal(g.sent.length,0);assert.deepEqual(g.account.getSnapshot().follow.keys,[a,target]);await g.follow.start(owner);assert.equal(g.signs(),0);g.dispose();
});
test('failed publication preserves old list and reuses exact signed ID after refetch; denied/tampered signer cannot publish',async()=>{
 const base=await metadata(1,[a]),f=await fixture(base);f.accepted(false);await f.follow.start(target);assert.equal(f.follow.getSnapshot().phase,'error');assert.equal(f.account.getSnapshot().follow.event?.id,base.id);const id=f.sent[0].id;f.accepted(true);f.follow.retryOperation();await wait(()=>f.follow.getSnapshot().phase==='idle');assert.equal(f.signs(),1);assert.equal(f.sent[1].id,id);f.dispose();
 for(const tamper of [false,true]){const g=await fixture(base);g.extension.signEvent=async value=>{if(!tamper)throw Error('denied');return {...await signer.signEvent(value),content:'tampered'};};await g.follow.start(target);assert.equal(g.sent.length,0);assert.equal(g.account.getSnapshot().follow.event?.id,base.id);assert.equal(g.follow.getSnapshot().phase,'error');g.dispose();}
});
test('login does not automatically follow, logout/account/relay changes cancel late signatures, repeated clicks do not duplicate',async()=>{
 const f=await fixture();f.account.logout();await f.follow.start(target);assert.equal(f.follow.getSnapshot().phase,'login');f.follow.cancel();assert.equal(f.sent.length,0);await f.follow.start(target);await f.follow.login();assert.equal(f.sent.length,0);f.dispose();
 const g=await fixture(await metadata(1,[a]));let release!:(v:any)=>void;g.extension.signEvent=()=>new Promise(r=>release=r);const pending=g.follow.start(target);await wait(()=>release);await g.follow.start(target);g.account.logout();release(await signer.signEvent(followTemplate(undefined,target,true)));await pending;assert.equal(g.sent.length,0);assert.equal(g.account.getSnapshot().pubkey,undefined);g.dispose();
});
test('changes to the held list while confirming require renewed confirmation, never overwrite a newer accepted list',async()=>{
 const f=await fixture(await metadata(1,[a])),remote=await metadata(2,[b]);f.remote({event:remote,complete:true,responded:1,total:1});await f.follow.start(target);
 const newer=await metadata(3,[c]);await f.account.acceptFollowEvent(newer,owner);await f.follow.continue();assert.equal(f.follow.getSnapshot().phase,'confirm');assert.equal(f.sent.length,0);await f.follow.continue();assert.deepEqual(f.account.getSnapshot().follow.keys,[c,target]);f.dispose();
});
test('invalid-only responses and tampered kind3 cannot initialize an unknown list',async()=>{
 for(const remote of [{event:undefined,invalidOnly:true},{event:{...await metadata(1,[a]),sig:'0'.repeat(128)}}]){const f=await fixture();f.remote({...remote,complete:false,responded:1,total:1});await f.follow.start(target);assert.equal(f.sent.length,0);assert.equal(f.follow.getSnapshot().phase,'fetch-error');f.dispose();}
});
test('double confirmation signs once; a newer list received while publishing cannot be rolled back',async()=>{
 const f=await fixture(await metadata(1,[a]));f.remote({event:await metadata(2,[b]),complete:true,responded:1,total:1});await f.follow.start(target);await Promise.all([f.follow.continue(),f.follow.continue()]);assert.equal(f.sent.length,1);assert.equal(f.signs(),1);f.dispose();
 const g=await fixture(await metadata(1,[a]));let resolve!:(value:any)=>void;
 // Replace only the mock publisher; production ports still use the shared existing transport.
 const current=(g.follow as any).ports;current.publish=()=>new Promise(r=>resolve=r);
 const pending=g.follow.start(target);await wait(()=>resolve);const newer=await metadata(Math.floor(Date.now()/1000)+100,[c]);await g.account.acceptFollowEvent(newer,owner);resolve({accepted:true,relays:[]});await pending;assert.equal(g.account.getSnapshot().follow.event?.id,newer.id);assert.equal(g.follow.getSnapshot().phase,'error');g.dispose();
});
test('cancelling an extension prompt retains the signing slot until its actual response; no writes means no signing',async()=>{
 const f=await fixture(await metadata(1,[a]));let release!:(value:any)=>void;f.extension.signEvent=()=>new Promise(r=>release=r);const pending=f.follow.start(target);await wait(()=>release);f.follow.cancel();await pending;assert.equal(f.account.getSnapshot().followWriting,true);release(await signer.signEvent(followTemplate(undefined,target,true)));await wait(()=>!f.account.getSnapshot().followWriting);assert.equal(f.sent.length,0);f.dispose();
 const g=await fixture(await metadata(1,[a]));await g.account.saveRelays([{url:'wss://read.example',read:true,write:false}]);await g.follow.start(target);assert.equal(g.signs(),0);assert.equal(g.follow.getSnapshot().phase,'error');assert.equal(g.sent.length,0);g.dispose();
});
test('kind3 checking does not use the global busy flag or optimistically change the held list',async()=>{
 const base=await metadata(1,[a]),f=await fixture(base);const pending=f.follow.start(target);
 assert.equal(f.follow.getSnapshot().phase,'fetching');assert.equal(f.account.getSnapshot().busy,false);assert.deepEqual(f.account.getSnapshot().follow.keys,[a]);await pending;assert.ok(f.account.getSnapshot().follow.keys.includes(target));f.dispose();
});

test('verified original without EOSE permits update but partial absence cannot initialize',async()=>{
 const base=await metadata(1,[a]),f=await fixture(base),g=await fixture();
 try{
  f.remote({event:base,complete:false,responded:0,total:2});await f.follow.start(target);
  assert.deepEqual(f.sent[0].tags.slice(0,-1),base.tags);
  g.remote({complete:false,responded:1,total:2});await g.follow.start(target);
  assert.equal(g.signs(),0);
 }finally{f.dispose();g.dispose();}
});
