import {test} from 'node:test';
import assert from 'node:assert/strict';
import {foldBudget,bodyPieces} from '../src/post/fold';
import type {BodyToken} from '../src/post/body';
import {PostBody} from '../src/components/PostBody';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import type {Note} from '../src/timeline/store';
test('fold thresholds use actual height, strictly greater than half; controls share the one-third budget',()=>{
  for(const height of [0,400,450])assert.equal(foldBudget(height,900),undefined);
  for(const height of [500,900,10000]){const b=foldBudget(height,900)!;assert.equal(b.max,300);assert.ok(Math.abs(b.head/b.tail-1.5)<1e-9);assert.equal(b.head+b.tail+32,300);}
  assert.equal(foldBudget(1000,0),undefined);
  assert.equal(foldBudget(401,800)?.max,800/3);
  const tiny=foldBudget(500,60)!;assert.equal(tiny.head,0);assert.equal(tiny.tail,0);
});
test('token slicing preserves exact text and atomic profile/URL/emoji data, without modifying source',()=>{
  const tokens:BodyToken[]=[{type:'text',text:'先頭\n日本語🙂末尾'},{type:'profile',reference:{pubkey:'a'.repeat(64)},fallback:'@npub'},{type:'url',url:'https://e.org/?x=1',text:'🔗 e.org',category:'web'},{type:'emoji',shortcode:'cat',url:'https://e.org/cat.png'},{type:'text',text:'last\n'}];
  const original=JSON.stringify(tokens);
  const head=bodyPieces(tokens,{index:0,offset:0},{index:0,offset:3});assert.equal(head[0].text,'先頭\n');
  const tail=bodyPieces(tokens,{index:1,offset:0});assert.equal(tail.length,4);assert.equal(tail[0].token,tokens[1]);assert.equal(tail[1].token,tokens[2]);assert.equal(tail[2].token,tokens[3]);
  const a=bodyPieces(tokens,{index:0,offset:0},{index:0,offset:6}),b=bodyPieces(tokens,{index:0,offset:6});assert.equal(a[0].text!+b[0].text!,(tokens[0] as Extract<BodyToken,{type:'text'}>).text);
  assert.equal(bodyPieces(tokens,{index:tokens.length,offset:0}).length,0);assert.equal(JSON.stringify(tokens),original);
});
test('unmeasured SSR and detail-mode rendering keep safe full text; no measurement copies or collapse controls',()=>{
  const note:Note={id:'a'.repeat(64),pubkey:'b'.repeat(64),kind:1,created_at:1,content:'<script>本文</script>\n'+ '長文🙂'.repeat(500),tags:[],sig:'c'.repeat(128)};
  const html=renderToStaticMarkup(createElement(PostBody,{note,truncate:false}));assert.match(html,/data-body-mode="full"/);assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/post-body__measure|post-body__toggle/);
  assert.match(html,/data-emoji-preview=""/);
  const text=html.replace(/<span data-emoji-preview="">🙂<\/span>/g,'🙂');
  assert.ok(text.includes('長文🙂'.repeat(500)));
  assert.equal((text.match(/長文🙂/g)??[]).length,500);
});

test('hotpostrank fixture has ten unique automatic references in the original signed event',async()=>{
 const {default:event}=await import('./fixtures/hotpostrank.json',{with:{type:'json'}});
 const {verifier,getEventHash}=await import('@rx-nostr/crypto');
 const {referenceTokens}=await import('../src/post/reference');
 assert.equal(getEventHash(event),event.id);
 assert.equal(await verifier(event),true);
 const tokens=referenceTokens(event);
 const refs=tokens.flatMap(t=>t.type==='event'&&!t.linkOnly?[t.raw]:[]);
 assert.equal(new Set(refs).size,10);
 assert.deepEqual(refs,event.content.match(/nostr:note1\w+/g));
});
