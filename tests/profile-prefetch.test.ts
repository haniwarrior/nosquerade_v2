import {test} from 'node:test';import assert from 'node:assert/strict';
import {seckeySigner} from '@rx-nostr/crypto';import {IDBFactory} from 'fake-indexeddb';
import {createElement} from 'react';import {renderToStaticMarkup} from 'react-dom/server';
import {ProfileRepository} from '../src/profile/repository';import {ProfileDatabase,type ProfileStorage} from '../src/profile/database';
import {ProfileUser,UserAvatar} from '../src/components/ProfileUser';import {AccountArea} from '../src/components/AccountPanel';import {watchAuthor} from '../src/profile/visible';
import type {Note} from '../src/timeline/store';import type {ProfileInfoLookup,ProfileFetch} from '../src/profile/query';import type {AccountState} from '../src/account/controller';
const signer=seckeySigner('3'.repeat(64)),key=await signer.getPublicKey(),signal=()=>new AbortController().signal,tick=()=>new Promise<void>(r=>setImmediate(r));
const event=(created_at:number,name='user',tags:string[][]=[])=>signer.signEvent({kind:0,created_at,content:JSON.stringify({name,username:'username',display_name:'表示名',picture:'https://images.example/icon.png'}),tags});
function memory(value?:unknown){let saved=value;const storage:ProfileStorage={read:async()=>structuredClone(saved),write:async value=>{saved=structuredClone(value);},close:()=>{}};return {storage,value:()=>saved as {version:number;entries:any[]}};}
test('SWR keeps cached identity and names, refreshes after 30s, never rolls back, suppresses failed retries without losing data',async()=>{
 const original=Date.now;let now=original(),calls=0;Date.now=()=>now;let next:ProfileFetch={complete:true,event:await event(1)};
 const repo=new ProfileRepository(async()=>{calls++;return next;});const ref={pubkey:key};let updates=0;repo.subscribe(key,()=>updates++);
 try{
  const first=await repo.getInfo(ref,signal());assert.equal(first?.name,'user');assert.equal(calls,1);
  now+=29000;await repo.getInfo(ref,signal(),{refresh:true});assert.equal(calls,1);
  now+=2000;next={complete:true,event:await event(2,'new')};assert.equal(repo.peek(key),first);await repo.getInfo(ref,signal(),{refresh:true});assert.equal(calls,2);assert.equal(repo.peek(key)?.name,'new');
  const stable=repo.peek(key),count=updates;now+=31000;next={complete:true,event:await event(1,'old')};await repo.getInfo(ref,signal(),{refresh:true});assert.equal(repo.peek(key),stable);assert.equal(updates,count);
  now+=31000;next={complete:false};await repo.getInfo(ref,signal(),{refresh:true});assert.equal(repo.peek(key),stable);const failed=calls;now+=14000;await repo.getInfo(ref,signal(),{refresh:true});assert.equal(calls,failed);now+=2000;await repo.getInfo(ref,signal(),{refresh:true});assert.equal(calls,failed+1);
 }finally{Date.now=original;repo.dispose();}
});
test('replaceable equal timestamps choose smaller ID; same event does not emit or recreate image information',async()=>{
 const a=await event(1,'a'),b=await event(1,'b'),best=a.id<b.id?a:b,worst=best===a?b:a;let next=worst;const repo=new ProfileRepository(async()=>({event:next,complete:true}));
 await repo.getInfo({pubkey:key},signal());repo.resetNetwork();next=best;await repo.getInfo({pubkey:key},signal());const stable=repo.peek(key);let updates=0;repo.subscribe(key,()=>updates++);
 repo.resetNetwork();const before=updates;await repo.getInfo({pubkey:key},signal());assert.equal(repo.peek(key),stable);assert.equal(updates,before);assert.equal(stable?.name,best===a?'a':'b');repo.dispose();
});
test('foreground request preempts a background transport, same-key requests share and consumer cancellation is independent',async()=>{
 const pending:{key:string;signal:AbortSignal;resolve:(value:any)=>void}[]=[];const repo=new ProfileRepository((ref,s)=>new Promise(resolve=>pending.push({key:ref.pubkey,signal:s,resolve})));
 const lowAbort=new AbortController(),low=repo.getInfo({pubkey:key},lowAbort.signal,{priority:3});await tick();assert.equal(pending.length,1);
 const other='a'.repeat(64),modal=repo.getInfo({pubkey:other},signal(),{priority:0});await tick();assert.equal(pending[0].signal.aborted,true);assert.equal(pending[1].key,other);
 pending[1].resolve({name:'modal'});await modal;await tick();assert.equal(pending[2].key,key);
 const highAbort=new AbortController(),shared=repo.getInfo({pubkey:key},highAbort.signal,{priority:0});await tick();assert.equal(pending.length,3);lowAbort.abort();await assert.rejects(low,{name:'AbortError'});assert.equal(pending[2].signal.aborted,false);pending[2].resolve({name:'shared'});assert.equal((await shared)?.name,'shared');repo.dispose();
});
test('account and network reset reject old requests, ignore late responses, preserve network-switch cached metadata',async()=>{
 const pending:{resolve:(v:any)=>void;signal:AbortSignal}[]=[];const repo=new ProfileRepository((_r,s)=>new Promise(resolve=>pending.push({resolve,signal:s})));
 const first=repo.getInfo({pubkey:key},signal());await tick();pending[0].resolve({name:'cached'});await first;
 repo.resetNetwork();const old=repo.getInfo({pubkey:key},signal());await tick();repo.clear();await assert.rejects(old,{name:'AbortError'});pending[1].resolve({name:'stale'});await tick();assert.equal(repo.peek(key),undefined);
 const fresh=repo.getInfo({pubkey:key},signal());await tick();pending[2].resolve({name:'fresh'});await fresh;repo.resetNetwork();assert.equal(repo.peek(key)?.name,'fresh');repo.dispose();
});
test('verified public event persists through IndexedDB; invalid author, signature, JSON, expiration and future check timestamps are untrusted',async()=>{
 const factory=new IDBFactory(),db=new ProfileDatabase(()=>factory,500,'test-profiles'),repo=new ProfileRepository(async()=>({event:await event(1),complete:true}),256,256*1024,32,db);
 await repo.getInfo({pubkey:key},signal());await repo.flush();repo.dispose();await tick();
 let calls=0;const restored=new ProfileRepository(async()=>{calls++;throw Error('offline');},256,256*1024,32,new ProfileDatabase(()=>factory,500,'test-profiles'));
 const info=await restored.getInfo({pubkey:key},signal());assert.equal(info?.name,'user');assert.equal(calls,0);restored.dispose();
 const good=await event(1),badJSON=await signer.signEvent({kind:0,created_at:2,content:'[]',tags:[]}),expired=await event(2,'expired',[['expiration','1']]);
 for(const row of [{pubkey:'a'.repeat(64),event:good},{pubkey:key,event:{...good,sig:'0'.repeat(128)}},{pubkey:key,event:badJSON},{pubkey:key,event:expired}]){
  const data=memory({version:1,entries:[{...row,checkedAt:Date.now(),usedAt:Date.now()}]}),broken=new ProfileRepository(async()=>({complete:false}),256,256*1024,32,data.storage);await broken.getInfo({pubkey:row.pubkey},signal());assert.equal(broken.peek(row.pubkey),undefined);broken.dispose();
 }
});
test('persistent cache is bounded by count and bytes, image URLs remain strings and IDB failures fall back to transport',async()=>{
 let supplied:Note|undefined;const data=memory(),repo=new ProfileRepository(async()=>({event:supplied,complete:true}),256,256*1024,32,data.storage);
 // Generate distinct signed authors while requests still go through one serialized repository.
 for(let i=1;i<=258;i++){const s=seckeySigner(i.toString(16).padStart(64,'0')),pubkey=await s.getPublicKey();
  // Use a valid event whose author is exactly the requested key.
  const signed=await s.signEvent({kind:0,created_at:1,content:'{"name":"x"}',tags:[]});
  supplied=signed;await repo.getInfo({pubkey},signal());
 }
 await repo.flush();assert.equal(data.value().entries.length,256);assert.ok(new TextEncoder().encode(JSON.stringify(data.value())).length<=256*1024);repo.dispose();
 let calls=0;const unavailable=new ProfileRepository(async()=>{calls++;return {event:await event(1),complete:true};},256,256*1024,32,{read:async()=>{throw Error('blocked');},write:async()=>{throw Error('quota');},close:()=>{}});assert.equal((await unavailable.getInfo({pubkey:key},signal()))?.picture,'https://images.example/icon.png');await unavailable.flush();assert.equal(calls,1);unavailable.dispose();
});
test('follow page renders only 15 shared profile rows, safe images and noninteractive names; hidden follow screen has no icon images; settings loads only own icon',()=>{
 const keys=Array.from({length:31},(_,i)=>i.toString(16).padStart(64,'0')),snapshot={pubkey:key,busy:false,relays:[],source:'manual',follow:{status:'ready',keys,event:{kind:3}},server:{status:'idle'}} as unknown as AccountState;
 const controller={getSnapshot:()=>snapshot,subscribe:()=>()=>{},errors:undefined} as any,lookup=Object.assign(async()=>undefined,{peek:()=>({name:'user',displayName:'表示名',picture:'https://images.example/avatar.png'})});
 const html=renderToStaticMarkup(createElement(AccountArea,{controller,panel:'follows',openPanel:()=>{},close:()=>{},connections:[],profileLookup:lookup}));
 assert.equal((html.match(/class="user-info__row"/g)??[]).length,15);assert.equal((html.match(/<img /g)??[]).length,15);assert.match(html,/1\/3/);assert.match(html,/前へ/);assert.match(html,/次へ/);assert.doesNotMatch(html,/aria-haspopup|rel="preload"/);
 assert.equal((html.match(/class="user-page__avatar-link"/g)??[]).length,15);
 assert.doesNotMatch(html,/<div class="user-info__names"><a\b/);
 const hidden=renderToStaticMarkup(createElement(AccountArea,{controller,panel:'home',openPanel:()=>{},close:()=>{},connections:[],profileLookup:lookup}));assert.equal((hidden.match(/<img /g)??[]).length,1);assert.doesNotMatch(hidden.slice(hidden.indexOf('aria-label="フォローリスト"')),/<img /);
 const fallback=renderToStaticMarkup(createElement(ProfileUser,{reference:{pubkey:key}}));assert.match(fallback,/npub1/);assert.match(fallback,/デフォルトユーザーアイコン/);
 assert.doesNotMatch(renderToStaticMarkup(createElement(UserAvatar)),/<img/);
});
test('future confirmation timestamps cannot suppress refresh; oversized metadata never enters persistent cache',async()=>{
 const good=await event(1),data=memory({version:1,entries:[{pubkey:key,event:good,checkedAt:Date.now()+86400000,usedAt:Date.now()}]});let calls=0;
 const repo=new ProfileRepository(async()=>{calls++;return {complete:false};},256,256*1024,32,data.storage);await repo.getInfo({pubkey:key},signal(),{refresh:true});assert.equal(calls,1);assert.equal(repo.peek(key)?.name,'user');repo.dispose();
 const large=await event(2,'x'.repeat(3000)),small=memory(),bounded=new ProfileRepository(async()=>({event:large,complete:true}),256,1024,32,small.storage);
 await bounded.getInfo({pubkey:key},signal());await bounded.flush();assert.equal(bounded.peek(key),undefined);assert.equal(small.value().entries.length,0);assert.ok(JSON.stringify(small.value()).length<1024);bounded.dispose();
});
test('range observers request metadata only, promote shared authors, cancel offscreen consumers and disconnect',async()=>{
 const previous=globalThis.IntersectionObserver,observers:any[]=[];class Observer{callback:any;elements=new Set();options:any;constructor(cb:any,options:any){this.callback=cb;this.options=options;observers.push(this);}observe=(el:any)=>this.elements.add(el);unobserve=(el:any)=>this.elements.delete(el);disconnect=()=>this.elements.clear();}
 globalThis.IntersectionObserver=Observer as any;
 const requests:{signal:AbortSignal;priority?:number}[]=[],el={} as Element;const lookup:ProfileInfoLookup=async(_ref,s,options)=>{requests.push({signal:s,priority:options?.priority});return {picture:'https://never-preloaded.example/avatar.png'};};
 try{const end=watchAuthor(el,key,lookup);assert.equal(requests.length,0);observers[0].callback([{target:el,isIntersecting:true}]);assert.equal(requests[0].priority,3);observers[1].callback([{target:el,isIntersecting:true}]);assert.equal(requests[1].priority,2);assert.equal(requests[0].signal.aborted,true);observers[1].callback([{target:el,isIntersecting:false}]);observers[0].callback([{target:el,isIntersecting:false}]);assert.equal(requests.at(-1)?.signal.aborted,true);end();assert.ok(observers.every(o=>o.elements.size===0));}finally{globalThis.IntersectionObserver=previous;}
});
