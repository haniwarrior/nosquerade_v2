import {NOSQUERADE_CLIENT_TAG} from '../src/compose/clientTag';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {seckeySigner} from '@rx-nostr/crypto';
import {ComposerController} from '../src/compose/controller';
import type {AccountState} from '../src/account/controller';
import type {Publish} from '../src/nostr/publish';
import type {Extension} from '../src/account/nip07';
import {hiddenRatio} from '../src/compose/floating';
const tick=()=>new Promise<void>(r=>setImmediate(r));
async function fixture(publish:Publish=async()=>({accepted:true,relays:[]})){
 const signer=seckeySigner('1'.repeat(64)),key=await signer.getPublicKey();let signs=0;
 let state:AccountState={pubkey:key,busy:false,source:'manual',relays:[{url:'wss://write.example',read:false,write:true},{url:'wss://read.example',read:true,write:false}],follow:{status:'ready',keys:[]},server:{status:'idle'}};
 const listeners=new Set<()=>void>(),account={getSnapshot:()=>state,subscribe:(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn);};}};
 const extension:Extension={getPublicKey:async()=>key,signEvent:async e=>{signs++;return signer.signEvent(e);}};
 const composer=new ComposerController(account,()=>extension,publish);
 return {composer,extension,signer,signs:()=>signs,change:(value:Partial<AccountState>)=>{state={...state,...value};listeners.forEach(fn=>fn());}};
}
test('normal verified post: write only, exact content, silent success and duplicate prevention',async()=>{
 let calls=0;const f=await fixture(async(e,urls)=>{calls++;assert.equal(e.kind,1);assert.deepEqual(e.tags,[[...NOSQUERADE_CLIENT_TAG]]);assert.equal(e.content,'  本文\nそのまま  ');assert.deepEqual(urls,['wss://write.example']);await tick();return {accepted:true,relays:[]};});
 f.composer.setDraft('  本文\nそのまま  ');await Promise.all([f.composer.send(),f.composer.send()]);assert.equal(calls,1);assert.equal(f.signs(),1);assert.equal(f.composer.getSnapshot().draft,'');assert.equal(f.composer.getSnapshot().error,undefined);assert.equal(f.composer.getSnapshot().completed,1);f.composer.dispose();
});
test('all fail preserves draft; retry reuses exactly the same signed id; partial success is silent',async()=>{
 const ids:string[]=[];const f=await fixture(async e=>{ids.push(e.id);return {accepted:ids.length>1,relays:[]};});f.composer.setDraft('retry');await f.composer.send();assert.equal(f.composer.getSnapshot().draft,'retry');assert.ok(f.composer.getSnapshot().error);await f.composer.send();assert.equal(f.signs(),1);assert.equal(ids[0],ids[1]);assert.equal(f.composer.getSnapshot().error,undefined);f.composer.dispose();
});
test('empty/no write/logged out do not sign; rejection and tampered result never publish',async()=>{
 let sent=0;const f=await fixture(async()=>{sent++;return {accepted:true,relays:[]};});await f.composer.send();f.change({relays:[]});f.composer.setDraft('draft');await f.composer.send();assert.equal(f.signs(),0);f.change({relays:[{url:'wss://write.example',read:true,write:true}]});
 f.extension.signEvent=async()=>{throw Error('denied');};await f.composer.send();assert.match(f.composer.getSnapshot().error!,/拒否/);assert.equal(f.composer.getSnapshot().draft,'draft');
 for(const change of [{content:'changed'},{pubkey:'2'.repeat(64)},{id:'0'.repeat(64)},{sig:'0'.repeat(128)},{kind:7},{tags:[['p','2'.repeat(64)]]},{created_at:0}]){f.extension.signEvent=async e=>({...await f.signer.signEvent(e),...change});await f.composer.send();assert.ok(f.composer.getSnapshot().error);}
 assert.equal(sent,0);f.change({pubkey:undefined});await f.composer.send();assert.equal(sent,0);f.composer.dispose();
});
test('late signature/account change and extension account mismatch cannot send',async()=>{
 let sent=0,resolve!:(v:unknown)=>void;const f=await fixture(async()=>{sent++;return {accepted:true,relays:[]};});f.extension.signEvent=e=>new Promise(r=>{resolve=async()=>r(await f.signer.signEvent(e));});f.composer.setDraft('old');const job=f.composer.send();await tick();f.change({pubkey:'3'.repeat(64)});resolve({});await job;await tick();assert.equal(sent,0);assert.equal(f.composer.getSnapshot().draft,'');
 f.extension.signEvent=e=>f.signer.signEvent(e);f.change({pubkey:await f.signer.getPublicKey()});f.extension.getPublicKey=async()=>'3'.repeat(64);f.composer.setDraft('wrong');await f.composer.send();assert.equal(sent,0);assert.match(f.composer.getSnapshot().error!,/アカウント/);f.composer.dispose();
});
test('write switch aborts in-flight publisher; old completion cannot clear newer state',async()=>{
 let signal:AbortSignal|undefined,release!:()=>void;const f=await fixture(async(_e,_u,s)=>{signal=s;await new Promise<void>(r=>{release=r;});return {accepted:true,relays:[]};});f.composer.setDraft('draft');const job=f.composer.send();for(let i=0;i<20&&!signal;i++)await tick();assert.ok(signal);f.change({relays:[]});assert.equal(signal.aborted,true);release();await job;assert.equal(f.composer.getSnapshot().draft,'draft');assert.equal(f.composer.getSnapshot().completed,0);assert.match(f.composer.getSnapshot().error!,/届いている可能性/);f.composer.dispose();
});
test('floating progress depends on hidden fraction, not scroll direction or below-viewport form',()=>{
 assert.equal(hiddenRatio(100,80,60),0);assert.equal(hiddenRatio(20,80,60),.5);assert.equal(hiddenRatio(-20,80,60),1);assert.equal(hiddenRatio(900,80,60),0);assert.equal(hiddenRatio(0,0),0);
});
test('CW is independent from reply/quote, signed before publish, retained on failure and reset only on success/account change',async()=>{
 const sent:any[]=[];let accept=false;const f=await fixture(async e=>{sent.push(e);return {accepted:accept,relays:[]};});
 const target=await f.signer.signEvent({kind:1,created_at:1,content:'target',tags:[['content-warning','do not inherit']]});
 f.composer.setDraft('cw draft');f.composer.setTarget({mode:'quote',event:target});assert.equal(f.composer.getSnapshot().contentWarning,undefined);
 f.composer.setContentWarning('');f.composer.clearTarget();assert.equal(f.composer.getSnapshot().contentWarning,'');f.composer.setTarget({mode:'quote',event:target});
 await f.composer.send();assert.deepEqual(sent[0].tags.find((t:string[])=>t[0]==='content-warning'),['content-warning','']);assert.ok(sent[0].tags.some((t:string[])=>t[0]==='q'));assert.equal(f.composer.getSnapshot().contentWarning,'');assert.equal(f.composer.getSnapshot().draft,'cw draft');
 accept=true;await f.composer.send();assert.equal(sent[1].id,sent[0].id);assert.equal(sent[1].sig,sent[0].sig);assert.equal(f.signs(),1);assert.equal(f.composer.getSnapshot().contentWarning,undefined);
 f.composer.setTarget({mode:'reply',event:target});f.composer.setContentWarning('reason');f.composer.setContentWarning(undefined);assert.equal(f.composer.getSnapshot().target?.mode,'reply');f.composer.setContentWarning('reason');f.composer.setDraft('reply');await f.composer.send();assert.ok(sent[2].tags.some((t:string[])=>t[0]==='e'));assert.deepEqual(sent[2].tags.find((t:string[])=>t[0]==='content-warning'),['content-warning','reason']);
 f.composer.setContentWarning('account private draft');f.change({pubkey:'3'.repeat(64)});assert.equal(f.composer.getSnapshot().contentWarning,undefined);f.composer.dispose();
});
test('CW edit invalidates signed retry; refusal preserves warning and reply mode',async()=>{
 const f=await fixture(async()=>({accepted:false,relays:[]}));f.composer.setDraft('draft');f.composer.setContentWarning('one');await f.composer.send();f.composer.setContentWarning('two');await f.composer.send();assert.equal(f.signs(),2);f.extension.signEvent=async()=>{throw Error('denied');};f.composer.setContentWarning('three');await f.composer.send();assert.equal(f.composer.getSnapshot().contentWarning,'three');assert.equal(f.composer.getSnapshot().draft,'draft');f.composer.dispose();
});
test('CW on kind1111 is signed with NIP22 tags and is not changed by in-flight edits',async()=>{
 let signedTags:string[][]|undefined;const f=await fixture(async e=>{assert.equal(e.kind,1111);assert.deepEqual(e.tags.find(t=>t[0]==='content-warning'),['content-warning','cw']);return {accepted:true,relays:[]};});
 const target=await f.signer.signEvent({kind:1,created_at:1,content:'root',tags:[]});f.composer.setReplyWithComment(true);f.composer.setTarget({mode:'reply',event:target});f.composer.setDraft('comment');f.composer.setContentWarning('cw');const sign=f.extension.signEvent!;f.extension.signEvent=async e=>{signedTags=structuredClone(e.tags);f.composer.setContentWarning('in flight');return sign(e);};await f.composer.send();assert.deepEqual(signedTags?.find(t=>t[0]==='content-warning'),['content-warning','cw']);assert.ok(signedTags?.some(t=>t[0]==='E'));f.composer.dispose();
});
