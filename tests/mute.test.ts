import test from 'node:test';
import assert from 'node:assert/strict';
import {seckeySigner} from '@rx-nostr/crypto';
import {IDBFactory} from 'fake-indexeddb';
import {MuteStore} from '../src/mute/store';
import {MuteDatabase,type MuteStorage,type MuteCache} from '../src/mute/database';
import {validMute,privateTags,publicKeys,cipherScheme,MUTE_LIMITS} from '../src/mute/data';
import {createSigner,signerCryptoCall,SignerCryptoError} from '../src/account/signer';
import type {Extension} from '../src/account/nip07';
import type {MuteQuery} from '../src/nostr/mutes';
import type {Note} from '../src/timeline/store';
const signer=seckeySigner('1'.repeat(64)),owner=await signer.getPublicKey(),other=await seckeySigner('2'.repeat(64)).getPublicKey(),key='3'.repeat(64),cipher='Ag'+'A'.repeat(130),iv='YWJj?iv=YWJj';
const event=(tags:string[][]=[],content='',time=10,kind=10000)=>signer.signEvent({kind,created_at:time,tags,content});
const result=(e?:Note,complete=true)=>({event:e,complete,responded:complete?1:0,total:1});
const tick=()=>new Promise(r=>setTimeout(r,0));
function memory(){const map=new Map<string,MuteCache>();const storage:MuteStorage={read:async key=>structuredClone(map.get(key)),write:async c=>{map.set(c.owner,structuredClone(c));},close:()=>{}};return {storage,map};}
async function setup(e?:Note,provider?:Extension,query?:MuteQuery){const m=memory(),calls:number[]=[],store=new MuteStore(query??(async(_o,kind)=>{calls.push(kind);return result(e);}),m.storage,()=>provider);store.configure(owner,'read');await store.ready();await store.refresh();return {...m,store,calls};}
test('public/private tags retain unknown fields/order, canonical keys only, strict bounds and event validation',async()=>{
 const tags=[['p',other,'relay','pet'],['e','thread'],['t','Tag'],['word','word'],['unknown','x','y'],['p',other],['p','bad'],['p',other.toUpperCase()]],e=await event(tags,cipher);
 assert.deepEqual((await validMute(e,owner))?.tags,tags);assert.deepEqual(publicKeys(tags),[other]);assert.deepEqual(privateTags(JSON.stringify(tags)),tags);assert.deepEqual(privateTags('[]'),[]);
 for(const text of ['{}','null','[1]','[["p",1]]','not json'])assert.throws(()=>privateTags(text),/invalid/);
 assert.throws(()=>privateTags(' '.repeat(65537)),/limit/);assert.throws(()=>privateTags(JSON.stringify(Array.from({length:4097},()=>[]))),/limit/);
 for(const bad of [{...e,sig:'0'.repeat(128)},{...e,id:'0'.repeat(64)},{...e,pubkey:other},await event([['expiration','1']]),await event([], '',Math.floor(Date.now()/1000)+601)])assert.equal(await validMute(bad,owner),undefined);
 await assert.rejects(validMute(await event([], 'a'.repeat(65536)),owner),/limit/);
 assert.equal(await validMute(await event([['d','other']], '',10,30000),owner),undefined);assert.ok(await validMute(await event([['d','mute']], '',10,30000),owner));
 assert.equal(cipherScheme(cipher),'nip44');assert.equal(cipherScheme(iv),'nip04');assert.throws(()=>cipherScheme('garbage'));assert.throws(()=>cipherScheme('bad?iv=!'));
});
test('modern mixed list, duplicate origin, explicit self-decrypt, authorized plaintext cache and original revalidation',async()=>{
 const tags=[['p',other],['e','thread'],['unknown','kept','extra']],raw=await event([['p',other],['word','keep']],cipher);let decrypts=0;
 const provider:Extension={getPublicKey:async()=>owner,nip44:{decrypt:async(peer,input)=>{assert.equal(peer,owner);assert.equal(input,cipher);decrypts++;return JSON.stringify(tags);}}};
 const f=await setup(raw,provider);try{
  assert.equal(decrypts,0);assert.equal(f.store.getSnapshot().privateStatus,'pending');assert.deepEqual(f.store.check(key),{muted:undefined});assert.deepEqual(f.store.check(other),{muted:true,origin:'public'});
  await Promise.all([f.store.decrypt(),f.store.decrypt()]);assert.equal(decrypts,1);assert.deepEqual(f.store.getSnapshot().privateTags,tags);assert.deepEqual(f.store.check(other),{muted:true,origin:'mixed'});assert.deepEqual(f.store.check(key),{muted:false});
  const saved=f.map.get(owner)!;assert.deepEqual(Object.keys(saved).sort(),['decrypted','event','owner','savedAt','version']);assert.equal(saved.event.content,cipher);assert.deepEqual(saved.decrypted?.tags,tags);
  const restored=new MuteStore(async()=>{throw Error('network');},f.storage,()=>provider);restored.configure(owner,'read');await restored.ready();assert.equal(restored.getSnapshot().privateStatus,'ready');assert.equal(decrypts,1);assert.deepEqual(restored.getSnapshot().publicKeys,[other]);await restored.refresh();assert.deepEqual(restored.getSnapshot().publicKeys,[other]);restored.dispose();
 }finally{f.store.dispose();}
});
test('empty modern beats legacy; legacy only after complete modern absence, never after partial/failure',async()=>{
 const modern=await event(),legacy=await event([['d','mute'],['p',other]],'',20,30000);
 for(const mode of ['modern','missing','partial','failure'] as const){const calls:number[]=[],f=await setup(undefined,undefined,async(_o,kind)=>{calls.push(kind);return kind===30000?result(legacy):mode==='modern'?result(modern):mode==='missing'?result():mode==='partial'?{complete:false,responded:1,total:2}:Promise.reject(Error('fail'));});try{assert.deepEqual(calls,mode==='missing'?[10000,30000]:[10000]);assert.equal(f.store.getSnapshot().fetch,mode==='modern'?'current':mode==='missing'?'legacy':'error');}finally{f.store.dispose();}}
 const f=await setup(undefined,undefined,async()=>result());try{assert.equal(f.store.getSnapshot().fetch,'missing');assert.deepEqual(f.store.check(other),{muted:false});}finally{f.store.dispose();}
});
test('partial valid results adopted, old revisions cannot roll back, same timestamp smallest ID wins',async()=>{
 const one=await event([['p',other]],'',20),two=await event([['p',key]],'',20),winner=[one,two].sort((a,b)=>a.id.localeCompare(b.id))[0];let next=winner;
 const f=await setup(undefined,undefined,async()=>result(next,false));try{assert.equal(f.store.getSnapshot().event?.id,winner.id);assert.equal(f.store.getSnapshot().coverage,'partial');next=await event([], '',10);await f.store.refresh();assert.equal(f.store.getSnapshot().event?.id,winner.id);next=[one,two].find(e=>e.id!==winner.id)!;await f.store.refresh();assert.equal(f.store.getSnapshot().event?.id,winner.id);}finally{f.store.dispose();}
});
test('empty content differs from decrypted [], NIP04 uses only matching API, failures never become private zero',async()=>{
 const f=await setup(await event());try{assert.equal(f.store.getSnapshot().privateStatus,'absent');}finally{f.store.dispose();}
 for(const [text,reply,status] of [[cipher,'[]','ready'],[iv,'[]','ready'],[cipher,'bad','invalid'],[cipher,' '.repeat(65537),'limit']] as const){let used='';const provider:Extension={getPublicKey:async()=>owner,nip44:{decrypt:async()=>{used='nip44';return reply;}},nip04:{decrypt:async()=>{used='nip04';return reply;}}},f=await setup(await event([],text),provider);try{await f.store.decrypt();assert.equal(used,text===iv?'nip04':'nip44');assert.equal(f.store.getSnapshot().privateStatus,status);if(status!=='ready'){assert.equal(f.store.getSnapshot().privateTags,undefined);assert.deepEqual(f.store.check(other),{muted:undefined});}}finally{f.store.dispose();}}
 for(const [error,status] of [[new SignerCryptoError('unsupported'),'unsupported'],[Object.assign(Error('denied'),{code:4001}),'rejected'],[Error('timed out'),'timeout'],[Error('bad MAC'),'failed']] as const){const f=await setup(await event([],cipher),{getPublicKey:async()=>owner,nip44:{decrypt:async()=>{throw error;}}});try{await f.store.decrypt();await f.store.decrypt();assert.equal(f.store.getSnapshot().privateStatus,status);assert.equal(f.store.getSnapshot().privateTags,undefined);}finally{f.store.dispose();}}
 const noApi=await setup(await event([],cipher),{getPublicKey:async()=>owner});try{await noApi.store.decrypt();assert.equal(noApi.store.getSnapshot().privateStatus,'unsupported');}finally{noApi.store.dispose();}
});
test('read change aborts old fetch, loading retains evidence, logout and pagehide discard pending/private data',async()=>{
 let resolve!:(s:string)=>void;const f=await setup(await event([['p',other]],cipher),{getPublicKey:async()=>owner,nip44:{decrypt:()=>new Promise(r=>{resolve=r;})}});
 try{const decrypt=f.store.decrypt();await tick();f.store.suspend();resolve(JSON.stringify([['p',key]]));await decrypt;assert.equal(f.store.getSnapshot().privateTags,undefined);assert.deepEqual(f.store.getSnapshot().publicKeys,[other]);f.store.resume();f.store.configure(undefined);assert.equal(f.store.getSnapshot().event,undefined);assert.equal(f.store.getSnapshot().privateTags,undefined);assert.deepEqual(f.store.check(other),{muted:undefined});}finally{f.store.dispose();}
 let firstSignal:AbortSignal|undefined,release!:(r:any)=>void;const m=memory(),store=new MuteStore(async(_o,_k,s)=>{firstSignal=s;return new Promise(r=>{release=r;});},m.storage,()=>undefined);store.configure(owner,'a');await store.ready();const pending=store.refresh();await tick();store.configure(owner,'b',false);assert.equal(firstSignal?.aborted,true);release(result(await event([['p',other]])));await pending;assert.equal(store.getSnapshot().event,undefined);store.dispose();
});
test('IDB limits accounts, persists only bounded ciphertext records, aborted/invalid restore never trusts flags',async()=>{
 const factory=new IDBFactory(),db=new MuteDatabase(()=>factory);for(let i=1;i<=4;i++){const user=seckeySigner(String(i).repeat(64)),key=await user.getPublicKey(),e=await user.signEvent({kind:10000,created_at:10,content:cipher,tags:[]});await db.write({version:1,owner:key,event:e,savedAt:i});}
 assert.equal(await db.read(owner,new AbortController().signal),undefined);assert.ok(await db.read(other,new AbortController().signal));await assert.rejects(db.write({version:1,owner,event:await event([], 'x'.repeat(66000)),savedAt:5}),/bounds/);db.close();
 const m=memory();m.map.set(owner,{version:1,owner,event:{...await event([['p',other]]),sig:'0'.repeat(128)},savedAt:Date.now()});const s=new MuteStore(async()=>{throw Error('offline');},m.storage,()=>undefined);s.configure(owner);await s.ready();assert.deepEqual(s.getSnapshot().publicKeys,[]);assert.equal(s.getSnapshot().storageError,true);s.dispose();
});
for(const method of ['nip07','nosskey'] as const)test(`${method}: optional encrypt/decrypt bridge and stale async result guard`,async()=>{
 let current=true,keyReads=0;const calls:string[]=[],raw:Extension={getPublicKey:async()=>{keyReads++;return owner;}};
 for(const scheme of ['nip44','nip04'] as const)raw[scheme]={encrypt:async(peer,text)=>{assert.equal(peer,owner);calls.push(scheme+'e');return 'encrypted:'+text;},decrypt:async(peer,text)=>{assert.equal(peer,owner);calls.push(scheme+'d');return 'plain:'+text;}};
 const s=createSigner({method,pubkey:owner},async()=>raw,()=>current);for(const scheme of ['nip44','nip04'] as const){assert.equal(await s[scheme]!.encrypt!(owner,'x'),'encrypted:x');assert.equal(await s[scheme]!.decrypt!(owner,'x'),'plain:x');}assert.equal(calls.length,4);assert.equal(keyReads,method==='nip07'?8:0);
 let release!:(s:string)=>void;raw.nip44!.decrypt=()=>new Promise(r=>{release=r;});const pending=s.nip44!.decrypt!(owner,'x');await tick();current=false;release('secret');await assert.rejects(pending,/認証状態/);
 const unavailable=createSigner({method,pubkey:owner},async()=>({getPublicKey:async()=>owner}),()=>true);await assert.rejects(unavailable.nip04!.decrypt!(owner,'x'),(e:unknown)=>e instanceof SignerCryptoError&&e.code==='unsupported');
});
test('crypto deadline and late account switch cannot return private data; private material never reaches console or authentication storage',async t=>{
 const original=setTimeout;let released!:(s:string)=>void;const controller=new AbortController(),p:Extension={getPublicKey:async()=>owner};
 t.mock.method(globalThis,'setTimeout',((fn:()=>void,ms:number)=>original(fn,ms===15000?1:ms)) as typeof setTimeout);
 await assert.rejects(signerCryptoCall(p,()=>new Promise<string>(r=>{released=r;}),controller.signal),(e:unknown)=>e instanceof SignerCryptoError&&e.code==='timeout');released('never returned');
 const logs:unknown[][]=[];for(const method of ['log','debug','info','warn','error'] as const)t.mock.method(console,method,(...args:unknown[])=>{logs.push(args);});
 const f=await setup(await event([],cipher),{getPublicKey:async()=>owner,nip44:{decrypt:async()=>JSON.stringify([['p',other]])}});try{await f.store.decrypt();assert.ok(f.store.getSnapshot().privateKeys.includes(other));assert.equal(logs.length,0);assert.deepEqual(Object.keys(f.map.get(owner)!).sort(),['decrypted','event','owner','savedAt','version']);f.store.configure(other,'read',false);assert.equal(f.store.getSnapshot().event,undefined);assert.equal(f.store.getSnapshot().privateTags,undefined);}finally{f.store.dispose();}
});
test('storage failure keeps network evidence; account-separated read cannot restore foreign original; original-size budget fixture',async()=>{
 const raw=await event([['p',other]]),storage:MuteStorage={read:async()=>({version:1,owner:other,event:raw,savedAt:Date.now()}),write:async()=>{throw Error('quota');},close:()=>{}},s=new MuteStore(async()=>result(raw),storage,()=>undefined);s.configure(owner);await s.ready();assert.equal(s.getSnapshot().event,undefined);await s.refresh();assert.equal(s.getSnapshot().event?.id,raw.id);assert.equal(s.getSnapshot().storageError,true);s.dispose();
 const tags=Array.from({length:4096},()=>['p',other]),start=performance.now();assert.equal(publicKeys(tags).length,1);assert.ok(performance.now()-start<1000,'bounded duplicate-heavy extraction');assert.throws(()=>privateTags(JSON.stringify(tags)),/limit/);
});
test('uncancellable old approval keeps a single underlying request across read/account changes and timeout',async t=>{
 const original=setTimeout;t.mock.method(globalThis,'setTimeout',((fn:()=>void,ms:number)=>original(fn,ms===15000?1:ms)) as typeof setTimeout);
 let calls=0,release!:(s:string)=>void;const provider:Extension={getPublicKey:async()=>owner,nip44:{decrypt:()=>{calls++;return new Promise(r=>{release=r;});}}},f=await setup(await event([],cipher),provider);
 try{await f.store.decrypt();assert.equal(f.store.getSnapshot().privateStatus,'timeout');await f.store.decrypt();assert.equal(calls,1);f.store.configure(owner,'new read',false);await f.store.decrypt();assert.equal(calls,1);release('[]');await tick();assert.equal(f.store.getSnapshot().privateTags,undefined);}finally{f.store.dispose();}
});
test('unknown NIP44 version is unsupported, malformed ciphertext invalid, restore is cancelled on logout',async()=>{
 const f=await setup(await event([], 'AA'+'A'.repeat(130)),{getPublicKey:async()=>owner,nip44:{decrypt:async()=>{throw Error('must not run');}}});try{await f.store.decrypt();assert.equal(f.store.getSnapshot().privateStatus,'unsupported');assert.equal(f.store.getSnapshot().privateTags,undefined);}finally{f.store.dispose();}
 let signal!:AbortSignal;const s=new MuteStore(async()=>result(),{read:async(_o,input)=>{signal=input;return new Promise(resolve=>input.addEventListener('abort',()=>resolve(undefined),{once:true}));},write:async()=>{},close:()=>{}},()=>undefined);s.configure(owner);await tick();s.configure(undefined);assert.equal(signal.aborted,true);await s.ready();assert.equal(s.getSnapshot().event,undefined);s.dispose();
});
