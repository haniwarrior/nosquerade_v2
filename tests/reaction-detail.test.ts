import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {reactionReference} from '../src/post/reaction';
import {replyTarget} from '../src/post/reply';
import {quotePresentation} from '../src/post/quote';
import {PostCard} from '../src/components/PostCard';
import {DetailController} from '../src/detail/controller';
import {EventRepository,LookupError} from '../src/nostr/repository';
import {TimelineStore,type Note} from '../src/timeline/store';
const self='a'.repeat(64),other='b'.repeat(64),id='c'.repeat(64);
const note:Note={id,pubkey:self,kind:1,tags:[['e','1'.repeat(64),'','reply'],['q','2'.repeat(64)]],content:'元投稿',created_at:1,sig:'e'.repeat(128)};
const reaction:Note={...note,id:'d'.repeat(64),kind:7,pubkey:other,content:'+',tags:[['e',id,'wss://relay.example'],['p',self]]};
const tick=()=>new Promise<void>(r=>setImmediate(r));
test('Reaction reference reuses recipient validation and only the final e relay hint; disabled when invalid or signed out',()=>{
  const original=JSON.stringify(reaction);
  assert.deepEqual(reactionReference(reaction,self),{id,expectedAuthor:self,relayHint:'wss://relay.example'});
  assert.equal(JSON.stringify(reaction),original);
  for(const hint of ['ws://relay.example','wss://127.0.0.1','wss://user:pass@relay.example','wss://localhost']){
    assert.deepEqual(reactionReference({...reaction,tags:[['e',id,hint],['p',self]]},self),{id,expectedAuthor:self});
  }
  assert.deepEqual(reactionReference({...reaction,tags:[null,['e',id],['p',self]] as unknown as string[][]},self),{id,expectedAuthor:self});
  for(const event of [reaction,{...reaction,tags:[['e','bad'],['p',self]]},{...reaction,tags:[['e',id],['p',other]]}]){
    const viewer=event===reaction?undefined:self;
    assert.equal(reactionReference(event,viewer),undefined);
    const html=renderToStaticMarkup(createElement(PostCard,{note:event,viewer,onReaction:()=>assert.fail('render must not navigate')}));
    assert.match(html,/<button[^>]+class="reaction-badge"[^>]+disabled=""/);assert.doesNotMatch(html,/post-card__footer/);
  }
  const html=renderToStaticMarkup(createElement(PostCard,{note:reaction,viewer:self,onReaction:()=>assert.fail()}));
  assert.match(html,/<button[^>]+class="reaction-badge"[^>]*>❤︎ Reaction<\/button>/);assert.doesNotMatch(html,/disabled=|post-card__footer/);
  assert.match(html,/<div class="reaction-body"><span>❤️<\/span><\/div>/);
});
test('Reaction detail uses held/pending and LRU before lookup; ID/hint flow through unchanged, targets never inserted',async()=>{
  const store=new TimelineStore(0,[]);store.setReactionOwner(self);store.receive(reaction);store.setAtTop(false);store.receive(note);
  let requests=0;const repo=new EventRepository(store.findEvent,async ref=>{requests++;assert.equal(ref.id,id);assert.equal(ref.relayHint,'wss://relay.example');return note;});
  let controller=new DetailController(repo.get);controller.open(reactionReference(reaction,self)!,reaction.id,'reaction');await tick();
  assert.equal(controller.getSnapshot().note?.id,id);assert.equal(requests,0);controller.close();repo.dispose();
  const remote=new EventRepository(()=>undefined,async ref=>{requests++;assert.equal(ref.id,id);assert.equal(ref.relayHint,'wss://relay.example');return note;});
  controller=new DetailController(remote.get);controller.open(reactionReference(reaction,self)!,reaction.id,'reaction');await tick();assert.equal(requests,1);
  controller.close();controller.open(reactionReference(reaction,self)!,reaction.id,'reaction');await tick();assert.equal(requests,1);
  assert.equal(store.getSnapshot().notes.length,1);assert.equal(store.getSnapshot().pendingCount,1);controller.close();remote.dispose();
});
test('Reaction detail follows Reply and Quote, restores reference type on back and rejects contradictory targets',async()=>{
  const controller=new DetailController(async ref=>({...note,id:ref.id}));
  controller.open(reactionReference(reaction,self)!,reaction.id,'reaction');await tick();
  for(const [ref,type]of [[replyTarget(note)!,'reply'],[quotePresentation(note).target!,'quote']] as const){
    controller.follow(ref,type);await tick();assert.equal(controller.getSnapshot().note?.id,ref.id);
    controller.back();await tick();assert.equal(controller.getSnapshot().note?.id,id);assert.equal(controller.getSnapshot().referenceType,'reaction');
  }controller.close();
  for(const invalid of [{...note,pubkey:other},{...note,kind:6},{...note,id:'f'.repeat(64)}]){
    const detail=new DetailController(async()=>invalid);detail.open(reactionReference(reaction,self)!,reaction.id,'reaction');await tick();
    assert.equal(detail.getSnapshot().status,'error');assert.equal(detail.getSnapshot().note,undefined);assert.match(detail.getSnapshot().message!,/リアクション対象の取得に失敗/);detail.close();
  }
});
test('Reaction lookup failures keep existing timeout states, cancellation prevents late account results; cache contradictions remove the card',async()=>{
  for(const [code,text]of [['not-found','見つかりません'],['timeout','タイムアウト'],['network','失敗']] as const){
    const detail=new DetailController(async()=>{throw new LookupError(code);});detail.open(reactionReference(reaction,self)!,reaction.id,'reaction');await tick();
    assert.match(detail.getSnapshot().message!,new RegExp('リアクション対象.*'+text));detail.close();
  }
  let resolve!:(value:Note)=>void,signal!:AbortSignal;
  const detail=new DetailController((_,s)=>{signal=s;return new Promise(r=>{resolve=r;});});detail.open(reactionReference(reaction,self)!,reaction.id,'reaction');detail.close();assert.ok(signal.aborted);resolve(note);await tick();assert.equal(detail.getSnapshot().open,false);
  const store=new TimelineStore(0,[]),repo=new EventRepository(store.findEvent,async()=>({...note,pubkey:other}));
  store.setReactionOwner(self,repo.peek);const end=repo.subscribe(store.revalidateReactions);store.receive(reaction);
  const invalid=new DetailController(repo.get);invalid.open(reactionReference(reaction,self)!,reaction.id,'reaction');await tick();assert.equal(invalid.getSnapshot().status,'error');assert.equal(store.getSnapshot().notes.length,0);
  invalid.close();end();repo.dispose();
});
