import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {seckeySigner} from '@rx-nostr/crypto';
import {repostTarget} from '../src/post/repost';
import {embeddedNote} from '../src/nostr/validation';
import {EventRepository} from '../src/nostr/repository';
import {DetailController} from '../src/detail/controller';
import {TimelineStore,type Note} from '../src/timeline/store';
import {PostCard} from '../src/components/PostCard';
import {QuotePreview} from '../src/components/QuotePreview';
import {MAX_EVENT_BYTES} from '../src/nostr/config';
const id=(n:number)=>n.toString(16).padStart(64,'0');
const base:Note={id:id(1),pubkey:id(3),kind:6,created_at:3,content:'',tags:[['e',id(2),'wss://relay.example']],sig:'a'.repeat(128)};
const signal=()=>new AbortController().signal;
const tick=()=>new Promise<void>(r=>setImmediate(r));
test('repost target is a unique non-self e ID, uses safe hints, never guesses across invalid/ambiguous tags',()=>{
  assert.deepEqual(repostTarget(base),{id:id(2),relayHint:'wss://relay.example'});
  assert.equal(repostTarget({...base,content:'json'})?.embeddedEvent,'json');
  assert.equal(repostTarget({...base,kind:16}),undefined);
  for(const tags of [[],[['e','bad']],[['e',base.id]],[['e',id(2)],['e',id(3)]],[['e',id(2)],['e','bad']],[['e',id(2),null]]])assert.equal(repostTarget({...base,tags}),undefined);
  assert.deepEqual(repostTarget({...base,tags:[['e',id(2),'ws://127.0.0.1'],['e',id(2),'wss://safe.example']]}),{id:id(2),relayHint:'wss://safe.example'});
});
test('embedded notes require kind/ID/hash/signature, shape, bounded size and safe timestamp',async()=>{
  const signer=seckeySigner('c'.repeat(64));
  const note=await signer.signEvent({kind:1,created_at:1,content:'てすてす',tags:[]});
  assert.deepEqual(await embeddedNote(note.id,JSON.stringify(note)),note);
  for(const value of ['', '{', 'null', JSON.stringify({...note,kind:6}),JSON.stringify({...note,id:id(9)}),JSON.stringify({...note,sig:'0'.repeat(128)}),JSON.stringify({...note,tags:[['e',{}]]})])assert.equal(await embeddedNote(note.id,value),undefined);
  // A matching requested ID with a valid signature over different content must still fail.
  assert.equal(await embeddedNote(id(9),JSON.stringify({...note,id:id(9)})),undefined);
  for(const created_at of [-1,1.5,Math.floor(Date.now()/1000)+10000]){
    const bad=await signer.signEvent({kind:1,created_at,content:'bad time',tags:[]});
    assert.equal(await embeddedNote(bad.id,JSON.stringify(bad)),undefined);
  }
  const expired=await signer.signEvent({kind:1,created_at:1,content:'expired',tags:[['expiration','2']]});
  assert.equal(await embeddedNote(expired.id,JSON.stringify(expired)),undefined);
  const large=await signer.signEvent({kind:1,created_at:1,content:'x'.repeat(MAX_EVENT_BYTES),tags:[]});
  assert.equal(await embeddedNote(large.id,JSON.stringify(large)),undefined);
});
test('embedded repost notes share bounded cache with Quote/detail, bad JSON falls back and account clear cancels late validation',async()=>{
  const signer=seckeySigner('d'.repeat(64)),note=await signer.signEvent({kind:1,created_at:1,content:'original',tags:[['e',id(8),'','reply']]});
  let calls=0;const repo=new EventRepository(()=>undefined,async()=>{calls++;return note;});
  const ref={id:note.id,embeddedEvent:JSON.stringify(note)};
  const [preview,detail]=await Promise.all([repo.getPreview(ref,signal()),repo.get(ref,signal())]);
  assert.equal(preview.id,note.id);assert.equal(detail.id,note.id);assert.equal(calls,0);
  assert.equal((await repo.getPreview({id:note.id},signal())).id,note.id);assert.equal(calls,0);
  const controller=new DetailController(repo.get);controller.open(ref,id(9),'repost');await tick();
  assert.equal(controller.getSnapshot().referenceType,'repost');assert.equal(controller.getSnapshot().note?.id,note.id);
  controller.follow({id:id(8)});await tick();assert.equal(controller.getSnapshot().referenceType,'reply');controller.back();await tick();assert.equal(controller.getSnapshot().referenceType,'repost');
  controller.close();repo.clear();calls=0;
  await repo.getPreview({...ref,embeddedEvent:'bad'},signal());assert.equal(calls,1);
  repo.clear();const pending=repo.get(ref,signal());repo.clear();await assert.rejects(pending,{name:'AbortError'});repo.dispose();
});
test('kind1 and kind6 use repost timestamp/ID, dedup and pending bounds without inserting originals',()=>{
  const store=new TimelineStore(0,[]),original={...base,kind:1,id:id(5),created_at:1};
  store.receive(original);store.receive(base);store.receive(base);
  assert.deepEqual(store.getSnapshot().notes.map(n=>n.id),[base.id,original.id]);
  store.setAtTop(false);store.receive({...base,id:id(4),created_at:4});store.receive({...base,id:id(4),created_at:4});
  assert.equal(store.getSnapshot().pendingCount,1);assert.equal(store.getSnapshot().notes.length,2);
  store.revealPending();assert.equal(store.getSnapshot().notes[0].id,id(4));store.reset();assert.equal(store.getSnapshot().notes.length,0);
});
test('Repost/Quote badges are the only interactive references; inner cards are selectable display divs and never render JSON',()=>{
  let requests=0;const props={note:{...base,content:'UNTRUSTED JSON'},onRepost:()=>{},getQuote:async()=>{requests++;return base;}};
  const html=renderToStaticMarkup(createElement(PostCard,props));
  assert.match(html,/repost-badge/);assert.match(html,/⇄ Repost/);assert.match(html,/<div class="quote-card">/);assert.doesNotMatch(html,/UNTRUSTED JSON|<button[^>]*quote-card|<div[^>]*quote-card[^>]*(?:tabindex|role=)/i);assert.equal(requests,0);
  const inner=renderToStaticMarkup(createElement(QuotePreview,{reference:{id:id(2)},enabled:true}));
  assert.doesNotMatch(inner,/<button|onclick|tabindex|role="button"/i);
  const invalid=renderToStaticMarkup(createElement(PostCard,{note:{...base,tags:[]},onRepost:()=>{}}));assert.match(invalid,/disabled/);assert.match(invalid,/元投稿の参照が無効/);
});
