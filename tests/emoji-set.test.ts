import test from 'node:test';
import assert from 'node:assert/strict';
import {seckeySigner} from '@rx-nostr/crypto';
import {createElement as h} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import {fixture} from './preference-fixture';
import {PostCard} from '../src/components/PostCard';
import {QuotePreview} from '../src/components/QuotePreview';
import {EventRepository} from '../src/nostr/repository';
import {displayableEvent} from '../src/event/display';
import {DISPLAY_KINDS} from '../src/event/data';
import {targetAddressKey,targetCoordinate} from '../src/post/addressTarget';
import {eventEmojis} from '../src/emoji/data';
import {commentPayload} from '../src/compose/comment';
import {composePayload} from '../src/compose/target';
import {repostPayload} from '../src/compose/repost';
import {resolveComposeTarget} from '../src/compose/resolve';
import {resolveGenericRepost} from '../src/nostr/genericReposts';
import {supportedPost} from '../src/post/comment';
import {reactionPayload,ownReactionTarget} from '../src/reaction/events';
import {reactionTarget} from '../src/post/reaction';
import {zapRequest} from '../src/zap/payment';
import {zapRecipient,zapTarget} from '../src/zap/data';
import {timelineFilters,planTimeline} from '../src/nostr/timelinePlan';
import {CustomEmojiStore} from '../src/emoji/store';

const author=seckeySigner('3'.repeat(64)),sender=seckeySigner('4'.repeat(64));
const signal=new AbortController().signal,emoji=['emoji','wave','https://example.org/w.png'];
const make=(tags:string[][]=[],created_at=1)=>author.signEvent({kind:30030,tags:[['d','iynut8h4'],...tags],created_at,content:'DO_NOT_RENDER'});
const set=await make([['title','テストセット'],emoji,emoji,['emoji','bad','javascript:alert(1)']]);
const key=targetAddressKey(set)!,updated=await make([emoji],2);
test('30030 cards are tag-only, ordered, bounded, CW gated, discoverable without home subscription',async()=>{
 assert.ok(displayableEvent(set)&&DISPLAY_KINDS.includes(30030));
 for(const open of [false,true])for(const filter of timelineFilters(planTimeline([set.pubkey],{},open).parts[0]))assert.ok(!filter.kinds.includes(30030));
 assert.ok(!displayableEvent(await make([['d','x']])));
 assert.equal(eventEmojis(set,key).length,1);
 const many=await make(Array.from({length:300},(_,i)=>['emoji','c'+i,emoji[2]]));
 assert.equal(eventEmojis(many,key).length,256);
 for(const html of [render(h(PostCard,{note:set})),render(h(PostCard,{note:set,detail:true})),render(h(QuotePreview,{enabled:true,known:set,reference:{id:set.id}}))]){
  assert.match(html,/テストセット/);assert.match(html,/この絵文字セットを追加する/);
  assert.doesNotMatch(html,/DO_NOT_RENDER|javascript:|<img/);
 }
 assert.match(render(h(PostCard,{note:updated})),/iynut8h4/);
 assert.doesNotMatch(render(h(PostCard,{note:await make([emoji,['content-warning','注意']])})),/emoji-set|iynut8h4|<img/);
});
test('30030 fixed event, latest coordinate, NIP22/18/25/57 and quote',async()=>{
 const repo=new EventRepository(()=>undefined,async r=>r.id?set:updated);
 try{
  assert.equal((await repo.getPage({id:set.id,purpose:'page'},signal)).id,set.id);
  assert.equal((await repo.getPage({coordinate:targetCoordinate(set)!,purpose:'page'},signal)).id,updated.id);
 }finally{repo.dispose();}
 const reply=await sender.signEvent(await commentPayload('reply',{mode:'reply',event:set},undefined,signal));
 assert.ok(supportedPost(reply));assert.deepEqual(reply.tags.map(t=>t[1]),[key,'30030',set.pubkey,key,set.id,'30030',set.pubkey]);
 const reaction=await sender.signEvent(reactionPayload(set,'❤️'));
 assert.equal(ownReactionTarget(reaction,reaction.pubkey),set.id);assert.equal(reactionTarget(reaction,set.pubkey),set.id);
 assert.equal(reaction.tags.find(t=>t[0]==='a')?.[1],key);
 for(const mode of ['fixed','latest'] as const){
  const q=composePayload('quote',reaction.pubkey,{mode:'quote',event:set,articleMode:mode});
  assert.equal(q.tags[0][1],mode==='fixed'?set.id:key);
  const wrapper=await sender.signEvent(repostPayload(set,'wss://relay.example',mode));
  assert.equal(wrapper.kind,16);assert.ok(await resolveGenericRepost(wrapper,async()=>updated,signal));
  const target=mode==='fixed'?set:updated;
  assert.ok(supportedPost(wrapper));assert.equal((await resolveComposeTarget(wrapper,async()=>set,signal)).event.id,target.id);
  assert.equal(zapTarget(wrapper)?.id,target.id);
  const req=zapRequest(target,zapRecipient(target)!.pubkey,21000,{endpoint:'https://wallet.example/pay',callback:'https://wallet.example/cb',nostrPubkey:set.pubkey,minSendable:1,maxSendable:100000,metadata:'[["text/plain","test"]]'},['wss://relay.example']);
  assert.equal(req.tags.find(t=>t[0]==='a')?.[1],key);assert.equal(req.tags.find(t=>t[0]==='e')?.[1],target.id);
 }
 assert.throws(()=>repostPayload({...set,tags:[...set.tags,['-']]},'wss://relay.example','fixed'));
});
for(const noss of [true,false])test('10030 preserves opaque content and tags, retries and shares coordinate '+noss,async()=>{
 const f=await fixture(noss),tags=[['x','opaque'],['emoji','old',emoji[2]]];
 const root=await f.signer.signEvent({kind:10030,tags,created_at:1,content:'encrypted'});
 f.events.set(10030,root);f.flags.accept=false;
 assert.match((await f.emoji.add(set))!,/失敗/);assert.ok(!f.emoji.registered(key));assert.equal(f.emoji.available().length,0);
 f.flags.accept=true;
 await Promise.all([f.emoji.add(set),f.emoji.add(set)]);
 assert.equal(f.sent.length,2);assert.equal(f.sent[0].id,f.sent[1].id);assert.equal(f.flags.signs,1);
 assert.deepEqual(f.sent[0].tags,[...tags,['a',key]]);assert.equal(f.sent[0].content,root.content);
 assert.ok(f.emoji.registered(targetAddressKey(updated)!));assert.deepEqual(f.emoji.available().map(e=>e.shortcode),['old','wave']);
 assert.ok(!f.calls.includes(30030));f.events.set(10030,f.sent[0]);
 assert.match((await f.emoji.add(updated))!,/追加済み/);assert.equal(f.flags.signs,1);assert.equal(f.sent.length,2);
});
test('10030 fail closed, safe creation, conflict and local failure',async()=>{
 const f=await fixture();f.flags.complete=false;await f.emoji.add(set);assert.equal(f.flags.signs,0);
 f.flags.complete=true;await f.emoji.add(set);assert.deepEqual(f.sent[0].tags,[['a',key]]);
 const other=await f.signer.signEvent({kind:10030,tags:[emoji],content:'retained',created_at:5});
 let reads=0,sends=0;
 const store=new CustomEmojiStore(async()=>({complete:true,responded:1,total:1,event:++reads===2||reads>=4?other:undefined}),{load:()=>[],save:()=>{throw Error();}},{account:f.account,publish:async()=>{sends++;return {accepted:true,relays:[]};}});
 store.configure(f.owner);assert.match((await store.add(set))!,/更新/);assert.equal(sends,0);
 await store.add(set);assert.equal(sends,0); // missing after a verified conflicting original
 assert.match((await store.add(set))!,/端末/);assert.equal(sends,1);assert.ok(store.registered(key));
 f.account.logout();assert.equal(f.emoji.registered(key),false);
});
test('signing rejection and logout during approval never publish or update another picker',async()=>{
 const f=await fixture();
 f.provider.signEvent=async()=>{throw Error('denied');};
 assert.match((await f.emoji.add(set))!,/失敗/);
 f.provider.signEvent=async draft=>{f.account.logout();return f.signer.signEvent(draft);};
 await f.emoji.add(set);assert.equal(f.sent.length,0);assert.equal(f.emoji.loaded(),false);
});

test('a verified existing list survives partial relay responses, while incomplete absence cannot create a list',async()=>{
 const f=await fixture(),prior=await f.signer.signEvent({kind:10030,created_at:1,content:'opaque',tags:[['emoji','prior',emoji[2]],['a','30030:'+set.pubkey+':old']]});

 const sent:typeof f.sent=[];
 let event:typeof prior|undefined;
 const store=new CustomEmojiStore(async()=>({event,total:2,responded:1,complete:false,reason:'timeout'}),{load:()=>[],save:()=>{}},{account:f.account,publish:async e=>{sent.push(e);return {accepted:true,relays:[]};}});
 store.configure(f.owner);
 await store.add(set);assert.equal(f.flags.signs,0);
 event=prior;await store.add(set);
 assert.equal(sent.length,1);assert.equal(sent[0].content,'opaque');assert.deepEqual(sent[0].tags,[...prior.tags,['a',key]]);
 assert.ok(store.registered(key));assert.deepEqual(store.available().map(e=>e.shortcode),['prior','wave']);
});
