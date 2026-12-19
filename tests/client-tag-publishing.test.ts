import {recordEventSource} from '../src/nostr/eventSource';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {seckeySigner} from '@rx-nostr/crypto';
import {ComposerController} from '../src/compose/controller';
import {postClientTags,NOSQUERADE_CLIENT_TAG} from '../src/compose/clientTag';
import {composePayload} from '../src/compose/target';
import {Preferences} from '../src/account/preferences';
import {RepostSettings} from '../src/components/RepostSettings';
import {npub} from '../src/account/nip07';
import type {AccountState} from '../src/account/controller';
import type {Note} from '../src/timeline/store';
import {verifiedEvent} from '../src/nostr/validation';
const expected=['client','nosquerade','31990:f08a93704245801d7e5e6377f878e9c3ea2dfdf7419dc89efcf2b5d7a5f627d9:nosquerade','wss://relay-jp.haniwar.com'];
const signer=seckeySigner('1'.repeat(64)),author=seckeySigner('2'.repeat(64));
const source=()=>author.signEvent({kind:1,created_at:1,content:'元投稿',tags:[['p','b'.repeat(64)]]});
const tick=()=>new Promise<void>(r=>setImmediate(r));
async function fixture(){
 const owner=await signer.getPublicKey(),sent:Note[]=[],templates:Array<{kind:number;tags:string[][];content:string;created_at:number}>=[],memory=new Map<string,string>();
 const preferences=new Preferences({getItem:k=>memory.get(k)??null,setItem:(k,v)=>{memory.set(k,v);},removeItem:k=>{memory.delete(k);}});
 let state:AccountState={pubkey:owner,busy:false,source:'manual',relays:[{url:'wss://write.example',read:true,write:true}],follow:{status:'ready',keys:[]},server:{status:'idle'}},accepted=true;
 const listeners=new Set<()=>void>(),account={getSnapshot:()=>state,subscribe:(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn);};}};
 const extension={getPublicKey:async()=>state.pubkey!,signEvent:async(base:{kind:number;tags:string[][];content:string;created_at:number})=>{templates.push(structuredClone(base));return signer.signEvent(base);}};
 const controller=new ComposerController(account,()=>extension,async(e,urls)=>{assert.deepEqual(urls,['wss://write.example']);sent.push(structuredClone(e));return {accepted,relays:[]};},{preferences,prepare:async()=>new Blob(['image'],{type:'image/jpeg'}),upload:async()=>({url:'https://cdn.example/photo.jpg',hash:'a'.repeat(64),type:'image/jpeg'})});
 return {owner,sent,templates,memory,preferences,controller,account,extension,accept:(value:boolean)=>{accepted=value;},change:(pubkey?:string)=>{state={...state,pubkey};listeners.forEach(f=>f());}};
}
test('exact immutable client tag; at most one; existing e/p/q/imeta/emoji and caller arrays preserved',()=>{
 assert.deepEqual([...NOSQUERADE_CLIENT_TAG],expected);
 const tags=[['e','a'.repeat(64),'','reply'],['p','b'.repeat(64)],['q','c'.repeat(64)],['imeta','url https://cdn.example/a.jpg','m image/jpeg'],['emoji','cat','https://cdn.example/cat.png'],['client','old'],['client','duplicate']];
 const before=JSON.stringify(tags),on=postClientTags(tags,true),off=postClientTags(tags,false);
 assert.deepEqual(on,[...tags.slice(0,5),expected]);assert.deepEqual(off,tags.slice(0,5));assert.deepEqual(postClientTags(on,true),on);assert.equal(JSON.stringify(tags),before);
 on.at(-1)![1]='changed';on[0][1]='changed';assert.equal(NOSQUERADE_CLIENT_TAG[1],'nosquerade');assert.equal(JSON.stringify(tags),before);
});
for(const mode of [undefined,'reply','quote'] as const)for(const enabled of [true,false])test(`kind1 ${mode??'normal'} ${enabled?'default ON':'OFF'}: before signing, original content/references and attachment metadata retained`,async()=>{
 const f=await fixture(),event=await source(),before=JSON.stringify(event);
 try{
 assert.equal(f.controller.getSnapshot().includeClientTag,true);if(!enabled)f.controller.setIncludeClientTag(false);
 const draft='本文 nostr:'+npub('b'.repeat(64))+'\n:cat:';f.controller.setDraft(draft);if(mode)f.controller.setTarget({mode,event,relayHint:'wss://source.example'});
 await f.controller.uploadFiles([new File(['image'],'photo.jpg',{type:'image/jpeg'})]);
 const withMedia=f.controller.getSnapshot().draft,payload=composePayload(withMedia,f.owner,mode?{mode,event,relayHint:'wss://source.example'}:undefined),imeta=['imeta','url https://cdn.example/photo.jpg','m image/jpeg','x '+'a'.repeat(64)];
 await f.controller.send();assert.equal(f.sent.length,1);assert.equal(f.templates.length,1);
 const tags=[...payload.tags,imeta,...(enabled?[expected]:[])];assert.deepEqual(f.templates[0].tags,tags);assert.deepEqual(f.sent[0].tags,tags);assert.equal(f.sent[0].content,payload.content);assert.equal(f.templates[0].content,payload.content);assert.equal(await verifiedEvent(f.sent[0]),true);assert.equal(JSON.stringify(event),before);
 }finally{f.controller.dispose();}
});
for(const initial of [true,false])for(const mode of [undefined,'reply','quote'] as const)test(`signed ${mode??'normal'} retry survives client ${initial?'ON to OFF':'OFF to ON'} without a new signature or ID`,async()=>{
 const f=await fixture();try{
 f.controller.setIncludeClientTag(initial);f.controller.setDraft('再送');if(mode)f.controller.setTarget({mode,event:await source(),relayHint:'wss://source.example'});f.accept(false);await f.controller.send();const failed=structuredClone(f.sent[0]);assert.ok(f.controller.getSnapshot().error);
 f.controller.setIncludeClientTag(!initial);assert.equal(f.controller.getSnapshot().draft,'再送');assert.ok(f.controller.getSnapshot().error);assert.equal(f.controller.getSnapshot().target?.mode,mode);f.accept(true);await f.controller.send();assert.equal(f.templates.length,1);assert.deepEqual(f.sent[1],failed);assert.equal(f.sent[1].id,failed.id);assert.equal(await verifiedEvent(f.sent[1]),true);
 f.controller.setDraft('次の投稿');await f.controller.send();assert.equal(f.templates.length,2);assert.deepEqual(f.sent[2].tags.filter(t=>t[0]==='client'),initial?[]:[expected]);assert.notEqual(f.sent[2].id,failed.id);
 }finally{f.controller.dispose();}
});
test('settings default ON, boolean-only storage, account isolation, controller reload/logout and save failure',async()=>{
 const f=await fixture(),other='b'.repeat(64);try{
 assert.equal(f.preferences.includeClientTag(f.owner),true);assert.match(renderToStaticMarkup(createElement(RepostSettings,{controller:f.controller})),/role="switch" aria-labelledby="client-tag-label" aria-checked="true"/);assert.throws(()=>f.preferences.saveIncludeClientTag('bad',true),/アカウント/);for(const value of ['null','{}','"false"','0','broken']){f.memory.set('nosquerade:include-client-tag:'+other,value);assert.equal(f.preferences.includeClientTag(other),true);}
 f.controller.setDraft('保持');f.controller.setIncludeClientTag(false);assert.equal(f.preferences.includeClientTag(f.owner),false);assert.equal(f.controller.getSnapshot().draft,'保持');assert.equal(f.sent.length,0);assert.equal(f.templates.length,0);
 f.change(other);assert.equal(f.controller.getSnapshot().includeClientTag,true);f.change(undefined);assert.equal(f.controller.getSnapshot().includeClientTag,true);f.controller.setIncludeClientTag(false);assert.equal(f.controller.getSnapshot().includeClientTag,true);f.change(f.owner);assert.equal(f.controller.getSnapshot().includeClientTag,false);
 const restored=new ComposerController(f.account,()=>f.extension,async()=>({accepted:true,relays:[]}),{preferences:f.preferences});assert.equal(restored.getSnapshot().includeClientTag,false);restored.dispose();
 f.preferences.saveIncludeClientTag=()=>{throw Error('quota');};f.controller.setIncludeClientTag(true);assert.equal(f.controller.getSnapshot().includeClientTag,false);assert.match(f.controller.getSnapshot().clientTagError!,/保存できません/);
 const html=renderToStaticMarkup(createElement(RepostSettings,{controller:f.controller}));assert.match(html,/id="client-tag-label">投稿にクライアント名を付ける/);assert.match(html,/role="switch" aria-labelledby="client-tag-label" aria-checked="false"/);assert.match(html,/role="alert"/);
 }finally{f.controller.dispose();}
});
test('toggle during pending NIP07 signing never changes that template or cached signed retry',async()=>{
 const f=await fixture();try{
 let release!:()=>void;f.extension.signEvent=async base=>{f.templates.push(structuredClone(base));await new Promise<void>(r=>{release=r;});return signer.signEvent(base);};
 f.controller.setDraft('署名待ち');f.accept(false);const pending=f.controller.send();for(let i=0;i<30&&!release;i++)await tick();assert.ok(release);assert.deepEqual(f.templates[0].tags,[expected]);f.controller.setIncludeClientTag(false);release();await pending;assert.deepEqual(f.sent[0].tags,[expected]);assert.equal(await verifiedEvent(f.sent[0]),true);
 f.accept(true);await f.controller.send();assert.equal(f.templates.length,1);assert.deepEqual(f.sent[1],f.sent[0]);
 }finally{f.controller.dispose();}
});
test('extension stripping client tag is rejected; kind6/kind7 and original broadcast remain unchanged',async()=>{
 const f=await fixture(),event=await source();try{
 f.controller.setDraft('本文');f.extension.signEvent=async base=>signer.signEvent({...base,tags:base.tags.filter(t=>t[0]!=='client')});await f.controller.send();assert.equal(f.sent.length,0);assert.match(f.controller.getSnapshot().error!,/署名/);
 f.extension.signEvent=async base=>{f.templates.push(structuredClone(base));return signer.signEvent(base);};
 recordEventSource(event,'wss://source.example');f.controller.setBroadcast(true);await f.controller.repost(event,async()=>event);assert.deepEqual(f.sent.map(e=>e.kind),[6,1]);assert.equal(f.sent[0].tags.some(t=>t[0]==='client'),false);assert.deepEqual(f.sent[1],event);
 await f.controller.react(event,'❤️',async()=>event);assert.equal(f.sent.at(-1)!.kind,7);assert.equal(f.sent.at(-1)!.tags.some(t=>t[0]==='client'),false);assert.equal(f.templates.some(t=>t.kind===31990),false);
 }finally{f.controller.dispose();}
});

for(const enabled of [true,false])test(`kind1111 client ${enabled?'ON':'OFF'} shares pre-sign attribution without changing NIP22 or attachments`,async()=>{
 const f=await fixture();try{
 const event=await source();f.controller.setReplyWithComment(true);f.controller.setIncludeClientTag(enabled);f.controller.setDraft('NIP22');f.controller.setTarget({mode:'reply',event});await f.controller.uploadFiles([new File(['image'],'photo.jpg',{type:'image/jpeg'})]);
 await f.controller.send();assert.equal(f.sent.length,1);const sent=f.sent[0];assert.equal(sent.kind,1111);assert.deepEqual(sent.tags,f.templates[0].tags);assert.deepEqual(sent.tags.filter(t=>t[0]==='client'),enabled?[expected]:[]);assert.deepEqual(sent.tags.slice(0,6),[['E',event.id,'',event.pubkey],['K','1'],['P',event.pubkey],['e',event.id,'',event.pubkey],['k','1'],['p',event.pubkey]]);assert.ok(sent.tags.some(t=>t[0]==='imeta'));assert.equal(await verifiedEvent(sent),true);assert.equal(f.templates.some(t=>t.kind===31990),false);
 }finally{f.controller.dispose();}
});
for(const enabled of [true,false])test(`kind1111 signed retry keeps complete event on client ${enabled?'ON to OFF':'OFF to ON'}`,async()=>{
 const f=await fixture();try{f.controller.setReplyWithComment(true);f.controller.setIncludeClientTag(enabled);f.controller.setDraft('NIP22 retry');f.controller.setTarget({mode:'reply',event:await source()});f.accept(false);await f.controller.send();const first=structuredClone(f.sent[0]);assert.equal(first.kind,1111);f.controller.setIncludeClientTag(!enabled);f.controller.setReplyWithComment(false);f.accept(true);await f.controller.send();assert.deepEqual(f.sent[1],first);assert.equal(f.templates.length,1);assert.equal(await verifiedEvent(f.sent[1]),true);}finally{f.controller.dispose();}
});
test('kind1111 stripped client tag is rejected before publish and retains reply draft',async()=>{
 const f=await fixture();try{f.controller.setReplyWithComment(true);f.controller.setDraft('retained');f.controller.setTarget({mode:'reply',event:await source()});f.extension.signEvent=async base=>signer.signEvent({...base,tags:base.tags.filter(t=>t[0]!=='client')});await f.controller.send();assert.equal(f.sent.length,0);assert.match(f.controller.getSnapshot().error!,/署名/);assert.equal(f.controller.getSnapshot().draft,'retained');}finally{f.controller.dispose();}
});

test('mention + uploaded media + custom emoji survive boundary edits and rejected delivery',async()=>{
 const f=await fixture(),c=f.controller,key='e'.repeat(64);
 try{
  c.insertMention(key,{name:'test'},{start:0,end:0},'',f.owner);
  c.setDraft('A@test',{start:0,end:0});c.setDraft('A@testB',{start:6,end:6});
  c.insertEmoji({shortcode:'cat',url:'https://cdn.example/cat.png'},7,7,'A@testB');
  await c.uploadFiles([new File(['image'],'photo.jpg',{type:'image/jpeg'})]);
  f.accept(false);await c.send();
  assert.ok(c.getSnapshot().draft.startsWith('A @test B:cat:'));
  assert.ok(f.sent[0].content.startsWith('A nostr:'+npub(key)+' B:cat:'));
  assert.deepEqual(f.sent[0].tags.map(t=>t[0]),['p','imeta','emoji','client']);
 }finally{c.dispose();}
});
