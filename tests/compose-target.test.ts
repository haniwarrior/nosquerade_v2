import {test} from 'node:test';import assert from 'node:assert/strict';import {seckeySigner} from '@rx-nostr/crypto';
import {composePayload,threadRoot} from '../src/compose/target';import {resolveComposeTarget} from '../src/compose/resolve';import {ComposerController} from '../src/compose/controller';import {quotePresentation} from '../src/post/quote';import {replyTarget} from '../src/post/reply';import {EventRepository} from '../src/nostr/repository';
const signer=seckeySigner('2'.repeat(64));const make=async(tags:string[][]=[],content='target',kind=1)=>signer.signEvent({kind,content,tags,created_at:Math.floor(Date.now()/1000)-10});
test('NIP10 direct/root/legacy, conservative ambiguity, valid participants only',async()=>{
 const e=await make(),owner='1'.repeat(64),payload=composePayload('reply',owner,{mode:'reply',event:e});assert.deepEqual(payload.tags,[['e',e.id,'','root',e.pubkey],['p',e.pubkey]]);assert.equal(replyTarget({...payload,kind:1})?.id,e.id);
 const root='3'.repeat(64),reply=await make([['e',root,'wss://relay.example','root',e.pubkey],['p',owner],['p',e.pubkey],['p','bad']]);const tags=composePayload('text',owner,{mode:'reply',event:reply,relayHint:'ws://localhost'}).tags;
 assert.deepEqual(tags.filter(t=>t[0]==='e'),[['e',root,'wss://relay.example','root',e.pubkey],['e',reply.id,'','reply',reply.pubkey]]);assert.equal(tags.filter(t=>t[0]==='p').length,1);
 assert.equal(threadRoot(await make([['e',root,'','root'],['e','4'.repeat(64),'','root']])),undefined);
 assert.equal(threadRoot(await make([['e',root,'','mention']])),undefined);
 assert.equal(threadRoot(await make([['e',root],['e',e.id]]))?.id,root);
 const unknown=await make([['e',e.id,'','reply']]);assert.equal(composePayload('x',owner,{mode:'reply',event:unknown}).tags.filter(t=>t[0]==='e').length,1);
});
test('quote q/p and matching URI, no e, no mutation or guessed hint',async()=>{
 const e=await make(),snapshot=JSON.stringify(e),draft='  comment\n unchanged ';const p=composePayload(draft,'1'.repeat(64),{mode:'quote',event:e,relayHint:'wss://relay.example'});
 assert.equal(p.tags.some(t=>t[0]==='e'),false);assert.deepEqual(p.tags[0],['q',e.id,'wss://relay.example',e.pubkey]);assert.equal(quotePresentation({kind:1,...p}).target?.id,e.id);assert.equal(quotePresentation({kind:1,...p}).content,draft);assert.equal(JSON.stringify(e),snapshot);assert.equal(composePayload('x',e.pubkey,{mode:'quote',event:e}).tags.some(t=>t[0]==='p'),false);
});
test('repost resolves validated original via shared repository, invalid/abort never targets wrapper',async()=>{
 const original=await make(),wrapper=await make([['e',original.id,'wss://relay.example']],JSON.stringify(original),6);let queries=0;const repo=new EventRepository(()=>undefined,async()=>{queries++;return original;});
 const resolved=await resolveComposeTarget(wrapper,repo.getPreview,new AbortController().signal);assert.equal(resolved.event.id,original.id);assert.equal(queries,0);
 assert.equal((await resolveComposeTarget(wrapper,repo.getPreview,new AbortController().signal)).event.id,original.id);assert.equal(queries,0);
 await assert.rejects(resolveComposeTarget(await make([], '',6),repo.getPreview,new AbortController().signal));
 const job=new AbortController();job.abort();await assert.rejects(resolveComposeTarget(wrapper,repo.getPreview,job.signal));
 await assert.rejects(resolveComposeTarget(wrapper,async()=>({...original,content:'tampered'}),new AbortController().signal));repo.dispose();
});
test('reply/quote retry identity includes mode/target; failure retains draft and successful send clears target',async()=>{
 const owner=await signer.getPublicKey(),a=await make(),b=await make([],'other'),sent:any[]=[];let accepted=false,signs=0;
 const account={getSnapshot:()=>({pubkey:owner,relays:[{url:'wss://write.example',write:true,read:true}]}),subscribe:()=>()=>{}};
 const extension={getPublicKey:async()=>owner,signEvent:async (e:any)=>{signs++;return signer.signEvent(e);}};
 const composer=new ComposerController(account as any,()=>extension,async e=>{sent.push(e);return {accepted,relays:[]};});
 composer.setDraft('draft');composer.setTarget({mode:'reply',event:a});await composer.send();await composer.send();assert.equal(signs,1);assert.equal(sent[0].id,sent[1].id);assert.equal(composer.getSnapshot().target?.event.id,a.id);
 composer.setTarget({mode:'reply',event:b});await composer.send();assert.equal(signs,2);assert.notEqual(sent[2].id,sent[0].id);
 composer.setTarget({mode:'quote',event:b});assert.equal(composer.getSnapshot().draft,'draft');await composer.send();assert.equal(signs,3);assert.ok(sent[3].tags.some((t:string[])=>t[0]==='q'));assert.equal(composer.getSnapshot().draft,'draft');
 composer.setTarget(undefined);assert.equal(composer.getSnapshot().draft,'draft');composer.setTarget({mode:'quote',event:b});accepted=true;await composer.send();assert.equal(composer.getSnapshot().target,undefined);assert.equal(composer.getSnapshot().draft,'');composer.dispose();
});
test('late repost lookup is cancelled, source hint precedes reference, unsafe source ignored',async()=>{
 const {recordEventSource,eventSource}=await import('../src/nostr/eventSource');const original=await make(),wrapper=await make([['e',original.id,'wss://hint.example']],'',6);let resolve!:(e:typeof original)=>void;const job=new AbortController();
 const pending=resolveComposeTarget(wrapper,()=>new Promise(r=>resolve=r),job.signal);job.abort();resolve(original);await assert.rejects(pending);
 recordEventSource(original,'ws://localhost');assert.equal(eventSource(original),undefined);recordEventSource(original,'wss://received.example');
 assert.equal((await resolveComposeTarget(wrapper,async()=>original,new AbortController().signal)).relayHint,'wss://received.example');
});
test('attachment metadata survives target change/clear and failed quote send',async()=>{
 const owner=await signer.getPublicKey(),event=await make();let sent:any;const extension={getPublicKey:async()=>owner,signEvent:(e:any)=>signer.signEvent(e)};
 const composer=new ComposerController({getSnapshot:()=>({pubkey:owner,relays:[{url:'wss://write.example',write:true}]}),subscribe:()=>()=>{}} as any,()=>extension,async e=>{sent=e;return {accepted:false,relays:[]};},{prepare:async()=>new Blob(['image'],{type:'image/jpeg'}),upload:async()=>({url:'https://media.example/file.jpg',hash:'a'.repeat(64),type:'image/jpeg',size:5})});
 composer.setDraft('comment');composer.setTarget({mode:'reply',event});await composer.uploadFiles([new File(['image'],'photo.jpg',{type:'image/jpeg'})]);const draft=composer.getSnapshot().draft;
 composer.setTarget(undefined);assert.equal(composer.getSnapshot().draft,draft);composer.setTarget({mode:'quote',event});await composer.send();assert.equal(sent.tags.filter((t:string[])=>t[0]==='imeta').length,1);assert.equal(sent.tags.filter((t:string[])=>t[0]==='q').length,1);assert.equal(composer.getSnapshot().draft,draft);assert.equal(composer.getSnapshot().target?.mode,'quote');composer.dispose();
});
