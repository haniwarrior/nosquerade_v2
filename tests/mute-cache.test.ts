import test from 'node:test';
import assert from 'node:assert/strict';
import {seckeySigner} from '@rx-nostr/crypto';
import {IDBFactory} from 'fake-indexeddb';
import {MuteStore} from '../src/mute/store';
import {MuteDatabase,type MuteCache,type MuteStorage} from '../src/mute/database';
import {decryptedMuteCache,readDecryptedMuteCache,MUTE_LIMITS} from '../src/mute/data';
import type {Note} from '../src/timeline/store';
const signer=seckeySigner('1'.repeat(64)),owner=await signer.getPublicKey(),other=await seckeySigner('2'.repeat(64)).getPublicKey(),third=await seckeySigner('3'.repeat(64)).getPublicKey(),cipher='Ag'+'A'.repeat(130),cipher2='Ag'+'B'.repeat(130);
const tags=[['p',other,'extra'],['e','thread'],['t','Tag'],['word','private word'],['unknown','extra','value'],[]];
const event=(content=cipher,time=10,publicTags:string[][]=[])=>signer.signEvent({kind:10000,created_at:time,content,tags:publicTags});
const record=(e:Note,items=tags):MuteCache=>({version:1,owner,event:e,savedAt:Date.now(),decrypted:decryptedMuteCache(e,items)});
const wait=async(fn:()=>boolean)=>{for(let i=0;i<500;i++){if(fn())return;await new Promise(r=>setTimeout(r,2));}throw Error('timeout');};
const response=(e?:Note)=>({event:e,complete:true,responded:1,total:1});
function session(storage:MuteStorage,initial?:Note){let remote=initial,decrypts=0,queries=0,fail=false;const provider={getPublicKey:async()=>owner,nip44:{decrypt:async()=>{decrypts++;if(fail)throw Error('MAC');return JSON.stringify(remote?.content===cipher2?[['p',third]]:tags);}}},s=new MuteStore(async()=>{queries++;return response(remote);},storage,()=>provider);s.enableAutomatic();s.configure(owner,'read',true,'nip07');return {s,calls:()=>decrypts,queries:()=>queries,remote:(e:Note)=>{remote=e;},fail:()=>{fail=true;}};}

test('IDB first decrypt persists full tags; restart revalidates and makes zero approval calls, but still fetches latest',async()=>{
 const factory=new IDBFactory(),raw=await event(),first=session(new MuteDatabase(()=>factory),raw);await first.s.ready();await first.s.refresh();await wait(()=>first.s.getSnapshot().privateStatus==='ready');await first.s.decrypt();assert.equal(first.calls(),1);first.s.dispose();
 const db=new MuteDatabase(()=>factory),stored=await db.read(owner,new AbortController().signal) as MuteCache;assert.deepEqual(stored.decrypted?.tags,tags);assert.equal(stored.decrypted?.eventId,raw.id);assert.equal(stored.event.content,cipher);assert.deepEqual(Object.keys(stored.decrypted!).sort(),['cipherHash','createdAt','eventId','tags','version']);
 const second=session(db,raw);try{await second.s.ready();assert.equal(second.calls(),0);assert.equal(second.s.display(other),'muted');assert.deepEqual(second.s.getSnapshot().privateTags,tags);await second.s.refresh();assert.equal(second.calls(),0);assert.equal(second.queries(),1);}finally{second.s.dispose();}
});
test('legacy raw-only IDB record survives additive format upgrade and is filled after one decrypt',async()=>{
 const factory=new IDBFactory(),db=new MuteDatabase(()=>factory),raw=await event();await db.write({version:1,owner,event:raw,savedAt:Date.now()});db.close();const nextDb=new MuteDatabase(()=>factory),f=session(nextDb,raw);try{await f.s.ready();await wait(()=>f.s.getSnapshot().privateStatus==='ready');await f.s.decrypt();assert.equal(f.calls(),1);assert.deepEqual((await nextDb.read(owner,new AbortController().signal) as MuteCache).decrypted?.tags,tags);}finally{f.s.dispose();}
});
test('event IDs, same-second revision, ciphertext reuse, changed ciphertext and rollback are independent',async()=>{
 const factory=new IDBFactory(),db=new MuteDatabase(()=>factory),a=await event(cipher,10,[['word','a']]),b=await event(cipher,10,[['word','b']]),[winner,older]=[a,b].sort((x,y)=>x.id.localeCompare(y.id));await db.write(record(older));const f=session(db,winner);
 try{await f.s.ready();await f.s.refresh();assert.equal(f.s.getSnapshot().event?.id,winner.id);assert.equal(f.calls(),0);assert.equal((await db.read(owner,new AbortController().signal) as MuteCache).decrypted?.eventId,winner.id);
 const changed=await event(cipher2,11);f.remote(changed);await f.s.refresh();await wait(()=>f.s.getSnapshot().privateStatus==='ready');await f.s.decrypt();assert.equal(f.calls(),1);assert.equal(f.s.display(third),'muted');assert.equal(f.s.display(other),'show');f.remote(older);await f.s.refresh();assert.equal(f.s.getSnapshot().event?.id,changed.id);assert.equal((await db.read(owner,new AbortController().signal) as MuteCache).decrypted?.eventId,changed.id);
 }finally{f.s.dispose();}
});
test('corrupt, foreign, incompatible and over-budget private caches fall back to decrypt without discarding signed public original',async()=>{
 const raw=await event(cipher,10,[['p',other]]),good=record(raw);const badValues:unknown[]=[{...good.decrypted,version:2},{...good.decrypted,eventId:'0'.repeat(64)},{...good.decrypted,createdAt:11},{...good.decrypted,cipherHash:'0'.repeat(64)},{...good.decrypted,tags:[['p',123]]},{...good.decrypted,tags:Array.from({length:4097},()=>[])},{...good.decrypted,tags:[['word','x'.repeat(65536)]]},JSON.parse('{"__proto__":{},"version":1}'),{...good.decrypted,tags:{p:other}}];
 for(const value of badValues){let stored:unknown={...good,decrypted:value};const f=session({read:async()=>stored,write:async c=>{stored=c;},close:()=>{}},raw);try{await f.s.ready();assert.equal(f.s.display(other),'muted');await wait(()=>f.s.getSnapshot().privateStatus==='ready');await f.s.decrypt();assert.equal(f.calls(),1);}finally{f.s.dispose();}}
 const foreign=session({read:async()=>({...good,owner:third}),write:async()=>{},close:()=>{}},raw);try{await foreign.s.ready();assert.equal(foreign.s.getSnapshot().event,undefined);await foreign.s.refresh();await wait(()=>foreign.s.getSnapshot().privateStatus==='ready');assert.equal(foreign.calls(),1);}finally{foreign.s.dispose();}
});
test('invalid signature and expired original cannot authorize cached private tags',async()=>{
 for(const raw of [{...await event(),sig:'0'.repeat(128)},await event(cipher,10,[['expiration','1']])]){const f=session({read:async()=>record(raw),write:async()=>{},close:()=>{}});try{await f.s.ready();assert.equal(f.s.getSnapshot().event,undefined);assert.equal(f.s.getSnapshot().privateTags,undefined);assert.equal(f.calls(),0);assert.equal(f.s.display(other),'show');}finally{f.s.dispose();}}
});
test('logout/account/signer/read changes and pagehide restore only the correct account cache with zero reapprovals',async()=>{
 const factory=new IDBFactory(),db=new MuteDatabase(()=>factory),raw=await event();await db.write(record(raw));const f=session(db,raw);
 try{await f.s.ready();f.s.suspend();assert.equal(f.s.getSnapshot().privateTags,undefined);f.s.resume();await f.s.ready();assert.deepEqual(f.s.getSnapshot().privateTags,tags);assert.equal(f.calls(),0);
 f.s.configure(owner,'new read',true,'nip07');await f.s.ready();f.s.configure(owner,'new read',true,'nosskey');await f.s.ready();assert.equal(f.calls(),0);assert.equal(f.s.display(other),'muted');
 f.s.configure(third,'read',false,'nip07');assert.equal(f.s.getSnapshot().privateTags,undefined);await f.s.ready();assert.equal(f.s.display(other),'show');f.s.configure(undefined);assert.equal(f.s.getSnapshot().event,undefined);f.s.configure(owner,'read',true,'nip07');await f.s.ready();assert.equal(f.s.display(other),'muted');assert.equal(f.calls(),0);
 }finally{f.s.dispose();}
});
test('IDB cache is one bounded record/account, at most three accounts, and preserves old data on rejected writes',async()=>{
 const factory=new IDBFactory(),db=new MuteDatabase(()=>factory),raw=await event();await db.write(record(raw));
 await assert.rejects(db.write({...record(raw),decrypted:{...record(raw).decrypted!,tags:Array.from({length:4097},()=>[])}}));assert.deepEqual((await db.read(owner,new AbortController().signal) as MuteCache).decrypted?.tags,tags);
 for(let i=2;i<=4;i++){const sign=seckeySigner(String(i).repeat(64)),key=await sign.getPublicKey(),e=await sign.signEvent({kind:10000,created_at:10,content:cipher,tags:[]});await db.write({version:1,owner:key,event:e,savedAt:Date.now()+i,decrypted:decryptedMuteCache(e,[])});}assert.equal(await db.read(owner,new AbortController().signal),undefined);db.close();assert.equal(MUTE_LIMITS.accounts,3);
});
test('save failure keeps valid memory and unknown decryption failure never becomes a confirmed empty private list',async()=>{
 const f=session({read:async()=>undefined,write:async()=>{throw Error('quota');},close:()=>{}},await event());try{await f.s.ready();await f.s.refresh();await wait(()=>f.s.getSnapshot().privateStatus==='ready');await f.s.decrypt();assert.equal(f.s.display(other),'muted');assert.equal(f.s.getSnapshot().storageError,true);}finally{f.s.dispose();}
 const rejected=session({read:async()=>undefined,write:async()=>{},close:()=>{}},await event());rejected.fail();try{await rejected.s.ready();await rejected.s.refresh();await wait(()=>rejected.s.getSnapshot().privateStatus==='failed');assert.deepEqual(rejected.s.check(other),{muted:undefined});assert.equal(rejected.s.getSnapshot().privateTags,undefined);}finally{rejected.s.dispose();}
});
test('slow cache read does not hold ordinary display and late account result cannot leak private cache',async()=>{
 const raw=await event();let release!:(v:unknown)=>void;const f=session({read:async()=>new Promise(r=>{release=r;}),write:async()=>{},close:()=>{}},raw);await new Promise(r=>setTimeout(r,0));assert.equal(f.s.display(other),'show');const prior=f.s.ready();f.s.configure(third,'read',false);release(record(raw));await prior;assert.equal(f.s.getSnapshot().privateTags,undefined);assert.equal(f.calls(),0);f.s.dispose();
});
test('cache validation retains exact case and unknown fields but never treats invalid p as valid keys',async()=>{
 const e=await event(),items=[['p',other.toUpperCase()],['p','invalid'],['p',other],['unknown','__proto__','x']];assert.deepEqual(readDecryptedMuteCache(decryptedMuteCache(e,items),e),items);assert.equal(({} as any).polluted,undefined);
});
test('late decryption cannot persist under a changed account and bounded empty-tag arrays are valid',async()=>{
 const raw=await event();let finish!:(s:string)=>void;const saved:MuteCache[]=[],provider={getPublicKey:async()=>owner,nip44:{decrypt:()=>new Promise<string>(r=>{finish=r;})}},s=new MuteStore(async()=>response(raw),{read:async()=>undefined,write:async c=>{saved.push(structuredClone(c));},close:()=>{}},()=>provider);s.enableAutomatic();s.configure(owner);await s.ready();await s.refresh();await wait(()=>!!finish);s.configure(third,'read',false);finish(JSON.stringify(tags));await new Promise(r=>setTimeout(r,5));assert.equal(s.getSnapshot().privateTags,undefined);assert.ok(saved.every(c=>!c.decrypted));s.dispose();assert.equal(readDecryptedMuteCache(decryptedMuteCache(raw,Array.from({length:4096},()=>[])),raw).length,4096);
});
