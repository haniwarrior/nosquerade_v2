import {recordEventSource} from '../src/nostr/eventSource';
import test from 'node:test';
import assert from 'node:assert/strict';
import {seckeySigner} from '@rx-nostr/crypto';
import {NosskeyIframeError} from 'nosskey-iframe';
import {AccountController} from '../src/account/controller';
import {Preferences,SESSION_KEY} from '../src/account/preferences';
import {createSigner,toUnsigned,signerCall,type LoginMethod} from '../src/account/signer';
import {nosskeyError} from '../src/account/nosskey';
import {ComposerController} from '../src/compose/controller';
import {FollowController} from '../src/follow/controller';
import type {Extension} from '../src/account/nip07';
import type {Note} from '../src/timeline/store';
const crypto=seckeySigner('1'.repeat(64)),other=seckeySigner('2'.repeat(64)),owner=await crypto.getPublicKey(),targetKey=await other.getPublicKey();
const tick=()=>new Promise<void>(r=>setImmediate(r));
const now=()=>Math.floor(Date.now()/1000);
const template=(kind=1)=>({kind,content:'unchanged',created_at:now(),tags:[['client','test']]});
const signal=()=>new AbortController().signal;
function fixture(){
 const memory=new Map<string,string>(),preferences=new Preferences({getItem:k=>memory.get(k)??null,setItem:(k,v)=>{memory.set(k,v);},removeItem:k=>{memory.delete(k);}});
 let mounts=0,nosskeys=0,nossrelays=0,nipkeys=0,signs=0;const inputs:unknown[]=[],sent:Note[]=[];
 const sign=async(e:Parameters<NonNullable<Extension['signEvent']>>[0])=>{signs++;assert.deepEqual(Object.keys(e).sort(),['content','created_at','kind','tags']);inputs.push(structuredClone(e));return crypto.signEvent(e);};
 const nip:Extension={getPublicKey:async()=>{nipkeys++;return owner;},getRelays:async()=>({}),signEvent:sign};
 const noss:Extension={method:'nosskey',getPublicKey:async()=>{nosskeys++;return owner;},getRelays:async()=>{nossrelays++;return {};},signEvent:sign};
 const publish=async(e:Note)=>{sent.push(e);return {accepted:true,relays:[]};};
 const account=new AccountController({preferences,provider:()=>nip,nosskey:async()=>{mounts++;return noss;},query:async()=>({complete:true,total:1,responded:1}),setRelays:()=>{},publishRelays:publish});
 const login=(method:LoginMethod)=>method==='nip07'?account.login():account.loginNosskey();
 return {account,preferences,memory,nip,noss,login,publish,sent,inputs,counts:()=>({mounts,nosskeys,nossrelays,nipkeys,signs})};
}
test('legacy NIP07 markers migrate; invalid session schemas are ignored',()=>{
 const f=fixture();f.memory.set(SESSION_KEY,JSON.stringify({pubkey:owner,continueLogin:true}));assert.deepEqual(f.preferences.sessionInfo(),{method:'nip07',pubkey:owner});
 for(const value of [{pubkey:owner,method:'other',continueLogin:true},{pubkey:'bad',method:'nosskey',continueLogin:true},{pubkey:owner,method:'nosskey'},null]){f.memory.set(SESSION_KEY,JSON.stringify(value));assert.equal(f.preferences.sessionInfo(),undefined);}f.account.dispose();
});
test('NossKey restore is local: no iframe, getPublicKey or getRelays, including metadata refresh and BFCache settings reload',async()=>{
 const f=fixture();f.preferences.saveSession(owner,'nosskey');await f.account.restore();assert.equal(f.account.getSnapshot().method,'nosskey');assert.equal(f.account.getSnapshot().pubkey,owner);assert.equal(await f.account.getSigner()!.getPublicKey(),owner);
 await f.account.reloadFollows();await f.account.readServer();f.account.suspend();await f.account.reloadSettings();assert.deepEqual(f.counts(),{mounts:0,nosskeys:0,nossrelays:0,nipkeys:0,signs:0});
 const signer=f.account.getSigner()!;await signer.signEvent!(template());assert.equal(f.counts().mounts,1);assert.equal(f.counts().nosskeys,0);f.account.logout();assert.equal(f.preferences.session(),undefined);f.account.dispose();
});
test('both login methods store method and key; NossKey does not query relay approval; local relay policy retained',async()=>{
 const f=fixture();f.preferences.save(owner,[{url:'wss://manual.example',read:true,write:true}]);
 for(const method of ['nip07','nosskey'] as const){await f.login(method);assert.deepEqual(f.preferences.sessionInfo(),{method,pubkey:owner});assert.equal(f.account.getSnapshot().source,'manual');assert.equal(f.account.getSigner()!.method,method);f.account.logout();}
 assert.equal(f.counts().nosskeys,1);assert.equal(f.counts().nossrelays,0);f.account.dispose();
});
test('NossKey works without extension and ignores late login after cancellation; no duplicate requests',async()=>{
 const f=fixture();let resolve!:(key:string)=>void,calls=0;f.noss.getPublicKey=()=>{calls++;return new Promise(r=>{resolve=r;});};
 const account=new AccountController({preferences:f.preferences,provider:()=>undefined,nosskey:async()=>f.noss,query:async()=>({complete:true,total:0,responded:0}),setRelays:()=>{}});
 const pending=account.loginNosskey();await tick();await account.loginNosskey();assert.equal(calls,1);account.logout();resolve(owner);await pending;await tick();assert.equal(account.getSnapshot().pubkey,undefined);assert.equal(f.preferences.session(),undefined);
 f.noss.getPublicKey=async()=>owner;await account.loginNosskey();assert.equal(account.getSnapshot().pubkey,owner);account.logout();await account.login();assert.match(account.getSnapshot().error!,/NIP-07/);account.dispose();f.account.dispose();
});
test('same-key method switch invalidates old signer and unresolved signature without adopting new identities',async()=>{
 const f=fixture();await f.login('nosskey');const old=f.account.getSigner()!;let release!:()=>void;
 f.noss.signEvent=e=>new Promise(r=>{release=()=>{void crypto.signEvent(e).then(r);};});const signing=old.signEvent!(template());await tick();await f.login('nip07');release();await assert.rejects(signing,/認証状態/);assert.equal(f.account.getSnapshot().method,'nip07');await assert.rejects(old.getPublicKey(),/認証状態/);f.account.dispose();
});
for(const method of ['nip07','nosskey'] as const){
 test(`${method}: unsigned shape, exact validation for every signing kind and retry data`,async()=>{
  let current=true;const p:Extension={getPublicKey:async()=>owner,signEvent:e=>crypto.signEvent(e)},signer=createSigner({method,pubkey:owner},async()=>p,()=>current);
  for(const kind of [1,1111,6,7,5,3,10002,24242]){const input={...template(kind),pubkey:targetKey,id:'bad',sig:'bad'},before=structuredClone(input);const unsigned=toUnsigned(input);assert.equal('pubkey' in unsigned,false);assert.equal('id' in unsigned,false);assert.equal('sig' in unsigned,false);const event=await signer.signEvent(input);assert.equal(event.pubkey,owner);assert.equal(event.kind,kind);assert.deepEqual(input,before);}
  for(const change of [{pubkey:targetKey},{kind:7},{content:'tamper'},{tags:[]},{created_at:1},{id:'0'.repeat(64)},{sig:'0'.repeat(128)}]){p.signEvent=async e=>({...await crypto.signEvent(e),...change});await assert.rejects(signer.signEvent(template()));}
  p.signEvent=e=>other.signEvent(e);await assert.rejects(signer.signEvent(template()),/アカウント/);current=false;await assert.rejects(signer.getPublicKey(),/認証状態/);
 });
 test(`${method}: real composer normal/Reply/Quote/1111, Repost, Reaction replacement/deletion, follow and relay update, Blossom signature share selected signer`,async()=>{
  const f=fixture();await f.login(method);await tick();
  const target=await other.signEvent({kind:1,content:'target',created_at:now()-10,tags:[]});recordEventSource(target,'wss://source.example');const lookup=async()=>target;
  let uploadSigned:Note|undefined;
  const composer=new ComposerController(f.account,f.account.getSigner,f.publish,{preferences:f.preferences,lookup,prepare:async()=>new Blob(['image'],{type:'image/png'}),upload:async(blob,_server,_owner,sign,s)=>{uploadSigned=await sign({kind:24242,created_at:now()-1,content:'upload',tags:[['t','upload']]},s) as Note;return {url:'https://media.example/image.png',hash:'f'.repeat(64),type:blob.type};}});
  try{
   composer.setDraft('normal');await composer.send();assert.equal(f.sent.at(-1)?.kind,1);
   composer.setTarget({mode:'reply',event:target});composer.setDraft('reply');await composer.send();assert.ok(f.sent.at(-1)?.tags.some(t=>t[0]==='e'));
   composer.setTarget({mode:'quote',event:target});composer.setDraft('quote');await composer.send();assert.ok(f.sent.at(-1)?.tags.some(t=>t[0]==='q'));
   composer.setReplyWithComment(true);composer.setTarget({mode:'reply',event:target});composer.setDraft('comment');await composer.send();assert.equal(f.sent.at(-1)?.kind,1111);
   await composer.repost(target,lookup);assert.equal(f.sent.at(-1)?.kind,6);
   await composer.react(target,'🌱',lookup);assert.equal(f.sent.at(-1)?.kind,7);
   await composer.react(target,'🎉',lookup);assert.deepEqual(f.sent.slice(-2).map(e=>e.kind),[7,5]);
   await composer.uploadFiles([new File(['image'],'image.png',{type:'image/png'})]);assert.equal(uploadSigned?.kind,24242);assert.match(composer.getSnapshot().draft,/https:\/\/media.example/);
   const follow=new FollowController({account:f.account,provider:f.account.getSigner,query:async()=>({complete:true,total:1,responded:1}),publish:f.publish});await follow.start(targetKey,true);assert.equal(f.sent.at(-1)?.kind,3);assert.ok(f.account.getSnapshot().follow.keys.includes(targetKey));follow.dispose();
   await f.account.saveRelaySettings('nip65',[{url:'wss://saved.example',read:true,write:true}]);assert.equal(f.sent.at(-1)?.kind,10002);assert.equal(f.account.getSnapshot().relaySaveError,undefined);
   assert.ok(f.sent.every(e=>e.pubkey===owner));assert.ok(f.inputs.length>=10);if(method==='nosskey'){assert.equal(f.counts().nipkeys,0);assert.equal(f.counts().nosskeys,1);assert.equal(f.counts().nossrelays,0);}
  }finally{composer.dispose();f.account.dispose();}
 });
 test(`${method}: signed retry uses same ID even when preference changes; method switch cancels old retry`,async()=>{
  const f=fixture();await f.login(method);let accepted=false;const events:Note[]=[];const c=new ComposerController(f.account,f.account.getSigner,async e=>{events.push(e);return {accepted,relays:[]};});c.setDraft('retry');await c.send();c.setIncludeClientTag(false);accepted=true;await c.send();assert.equal(events[0].id,events[1].id);assert.equal(f.counts().signs,1);assert.ok(events[1].tags.some(t=>t[0]==='client'));
  accepted=false;c.setDraft('next');await c.send();const first=events.at(-1)!;await f.login(method==='nip07'?'nosskey':'nip07');c.setDraft('next');await c.send();assert.notEqual(events.at(-1)!.id,first.id);c.dispose();f.account.dispose();
 });
}
test('NossKey errors remain distinct; outer signing call preserves errors and cancellation',async()=>{
 for(const code of ['NO_KEY','USER_REJECTED','RATE_LIMITED','NOT_AUTHORIZED','UNKNOWN_METHOD','INVALID_REQUEST','INTERNAL'] as const){const error=new NosskeyIframeError(code,'test');const result=nosskeyError(error);assert.equal(result.link,code==='NO_KEY');assert.ok(result.message.length>10);await assert.rejects(signerCall({method:'nosskey',getPublicKey:async()=>owner},()=>Promise.reject(error),signal()),e=>e===error);}
 assert.match(nosskeyError(Error('Nosskey iframe request timed out (signEvent)')).message,/タイムアウト/);
 const job=new AbortController(),pending=signerCall({method:'nosskey',getPublicKey:async()=>owner},()=>new Promise(()=>{}),job.signal);job.abort();await assert.rejects(pending,{name:'AbortError'});
});

test('NossKey call deadline leaves the full SDK request plus initialization time; NIP07 keeps its deadline',async t=>{
 const original=setTimeout,delays:number[]=[];
 t.mock.method(globalThis,'setTimeout',((fn:()=>void,ms:number)=>{delays.push(ms);return original(fn,ms);}) as typeof setTimeout);
 await signerCall({method:'nosskey',getPublicKey:async()=>owner},async()=>owner,signal());
 await signerCall({method:'nip07',getPublicKey:async()=>owner},async()=>owner,signal());
 assert.equal(delays[0],80000);assert.ok(delays[0]>=60000+15000);assert.equal(delays[1],15000);
});
