import type {Note} from '../src/timeline/store';
import {wireDraft} from '../src/compose/mentions';
import {shortNpub} from '../src/post/body';
import {npub} from '../src/account/nip07';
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


const alice='a'.repeat(64),bob='b'.repeat(64);
test('mention spans distinguish same names, manual text, duplicate users and selection edits',async()=>{
 const {composer:c,signer,change}=await fixture(),owner=await signer.getPublicKey();
 const add=(key:string,start:number,end=start)=>c.insertMention(key,{displayName:'花'}, {start,end},c.getSnapshot().draft,owner);
 const read=()=>c.getSnapshot(),wire=()=>wireDraft(read().draft,read().mentions);
 c.setDraft('🍊@花\n後');
 add(alice,0);add(bob,4);add(alice,read().draft.length);
 assert.equal(wire(),'nostr:'+npub(alice)+'🍊nostr:'+npub(bob)+'@花\n後nostr:'+npub(alice));
 c.setDraft('前'+read().draft,{start:0,end:0});
 const [,second,third]=read().mentions;
 c.removeMention(second.id);
 assert.equal(wire(),'前nostr:'+npub(alice)+'🍊@花\n後nostr:'+npub(alice));
 c.setDraft(read().draft.replace('前@花','前@人'),{start:2,end:3});
 assert.deepEqual(read().mentions.map(m=>m.id),[third.id]);
 c.setDraft(read().draft,read().mentions[0]);
 assert.equal(read().mentions.length,0);
 add(alice,0,2);change({pubkey:bob});
 assert.equal(read().draft,'');assert.deepEqual(read().mentions,[]);
 assert.equal(c.insertMention(alice,undefined,{start:0,end:0},'',owner),undefined);
 c.dispose();
});
test('mention boundaries, npub fallback, emoji insertion and ambiguous history',async()=>{
 const {composer:c,signer}=await fixture(),owner=await signer.getPublicKey();
 c.setDraft('aXb');
 const caret=c.insertMention(alice,undefined,{start:1,end:2},'aXb',owner)!;
 const text='a '+shortNpub(alice)+' b';
 assert.equal(c.getSnapshot().draft,text);assert.equal(caret,text.length-1);
 c.insertEmoji('🍊',0,0,text);
 assert.equal(c.getSnapshot().mentions[0].start,4);
 c.setDraft('日本語'+c.getSnapshot().draft);
 assert.equal(c.getSnapshot().mentions[0].start,7);
 c.setDraft('');c.insertMention(alice,{name:'花'},{start:0,end:0},'',owner);
 c.insertMention(bob,{name:'花'},{start:2,end:2},'@花',owner);
 assert.equal(c.getSnapshot().draft,'@花 @花');
 c.setDraft('@花');assert.deepEqual(c.getSnapshot().mentions,[]);
 c.setDraft('@花 @花');assert.deepEqual(c.getSnapshot().mentions,[]);
 c.dispose();
});
for(const method of ['nip07','nosskey'] as const)for(const mode of ['reply','quote','comment'] as const)
test('selected mentions preserve parent and CW tags, deduplicate p and retry '+method+' '+mode,async()=>{
 const events:Note[]=[];
 const {composer:c,signer,signs,change,extension}=await fixture(async event=>{events.push(event);return {accepted:events.length===2,relays:[]};});
 extension.method=method;change({method});
 const owner=await signer.getPublicKey(),parent=await seckeySigner('4'.repeat(64)).signEvent({kind:1,content:'root',tags:[],created_at:100});
 c.setTarget({mode:mode==='quote'?'quote':'reply',event:parent});
 c.setReplyWithComment(mode==='comment');c.setContentWarning('注意');
 c.setDraft('@花 #雪\n');
 for(const key of [parent.pubkey,alice,alice]){
  const {draft}=c.getSnapshot();
  c.insertMention(key,{name:'花'},{start:draft.length,end:draft.length},draft,owner);
 }
 const visible=c.getSnapshot().draft;
 const sign=extension.signEvent;extension.signEvent=async()=>{throw Error('拒否');};
 await c.send();assert.equal(c.getSnapshot().mentions.length,3);assert.equal(events.length,0);
 extension.signEvent=sign;
 await Promise.all([c.send(),c.send()]);
 assert.equal(c.getSnapshot().draft,visible);assert.equal(c.getSnapshot().mentions.length,3);
 await c.send();assert.equal(signs(),1);assert.equal(events.length,2);assert.equal(events[0].id,events[1].id);
 const {content,tags,kind}=events[0];
 assert.deepEqual(tags.filter(t=>t[0]==='t'),[['t','雪']]);
 assert.equal(kind,mode==='comment'?1111:1);
 assert.equal(content.split('\nnostr:note')[0],'@花 #雪\nnostr:'+npub(parent.pubkey)+' nostr:'+npub(alice)+' nostr:'+npub(alice));
 assert.deepEqual(tags.filter(t=>t[0]==='p'),[['p',parent.pubkey],['p',alice]]);
 assert.equal(tags[0][0],mode==='comment'?'E':mode==='reply'?'e':'q');
 assert.equal(tags[0][1],parent.id);
 if(mode==='comment')assert.ok(tags.some(t=>t[0]==='P'&&t[1]===parent.pubkey));
 assert.ok(tags.some(t=>t[0]==='content-warning'&&t[1]==='注意'));
 assert.deepEqual(tags.at(-1),NOSQUERADE_CLIENT_TAG);
 assert.deepEqual(c.getSnapshot().mentions,[]);c.dispose();
});
test('same visible draft with replaced recipient invalidates failed signature',async()=>{
 const events:Note[]=[];
 const {composer:c,signer,signs}=await fixture(async event=>{events.push(event);return {accepted:false,relays:[]};});
 const owner=await signer.getPublicKey();
 for(const key of [alice,bob]){
  const {draft}=c.getSnapshot();
  c.insertMention(key,{name:'a'},{start:0,end:draft.length},draft,owner);await c.send();
 }
 c.setDraft('@a',{start:0,end:2});await c.send();
 assert.equal(signs(),3);assert.deepEqual(events.map(e=>e.content),['nostr:'+npub(alice),'nostr:'+npub(bob),'@a']);
 assert.ok(!events[2].tags.some(t=>t[0]==='p'));c.dispose();
});
test('hashtag content unchanged across refusal and retry',async()=>{
 const events:Note[]=[];
 const {composer:c,extension,signs}=await fixture(async e=>{events.push(e);return {accepted:events.length===2,relays:[]};});
 const content=' #秋田\n#Test #test ',sign=extension.signEvent;
 extension.signEvent=async()=>{throw Error('refused');};c.setDraft(content);await c.send();
 assert.equal(c.getSnapshot().draft,content);extension.signEvent=sign;
 await c.send();await c.send();assert.equal(signs(),1);assert.equal(events[0].id,events[1].id);
 assert.equal(events[0].content,content);assert.deepEqual(events[0].tags.filter(t=>t[0]==='t'),[['t','秋田'],['t','test']]);c.dispose();
});
