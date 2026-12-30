import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {UserInfoContext} from '../src/user/context';
import {readFileSync} from 'node:fs';
import {RepostContext} from '../src/compose/repostContext';
import {PostFooter} from '../src/components/PostFooter';
import {PostCard} from '../src/components/PostCard';
import {QuotePreview} from '../src/components/QuotePreview';
import type {Note} from '../src/timeline/store';
const note=(kind=1,tags:string[][]=[]):Note=>({id:'a'.repeat(64),pubkey:'b'.repeat(64),sig:'c'.repeat(128),created_at:1,kind,tags,content:'本文'});
test('footer uses four display-only symbols and one disabled author button without a provider in legacy order, with text Reply selector',()=>{
  const html=renderToStaticMarkup(createElement(PostFooter));
  assert.deepEqual([...html.matchAll(/data-post-action="(.*?)"/g)].map(m=>m[1]),['reply','repost','quote','like','zap','reaction']);
  for(const symbol of ['↩\uFE0E','⇄','“ ”','♡','🎭'])assert.ok(html.includes(symbol));
  assert.match(html,/post-action--right" data-post-action="reaction"/);
  assert.doesNotMatch(html,/<a\b|tabindex|onclick|onkeydown|↩\uFE0F/);
  assert.equal((html.match(/<button/g)??[]).length,1);assert.match(html,/aria-label="投稿者の情報を表示"[^>]*disabled=""/);
  assert.equal((html.match(/role="img"/g)??[]).length,4);
});
test('ordinary, Reply, Quote and Repost share one footer; detail footer follows its scroll body',()=>{
  let requests=0;
  const variants=[note(),note(1,[['e','d'.repeat(64),'','reply']]),note(1,[['q','d'.repeat(64)]]),note(6,[['e','d'.repeat(64)]])];
  for(const event of variants)for(const detail of [false,true]){
    const html=renderToStaticMarkup(createElement(PostCard,{note:event,detail,truncate:!detail,onReply:()=>{},onQuote:()=>{},onRepost:()=>{},getQuote:async()=>{requests++;return note();}}));
    assert.equal((html.match(/class="post-card__footer"/g)??[]).length,1);
    assert.equal((html.match(/data-post-action=/g)??[]).length,6);
    if(detail)assert.ok(html.indexOf('post-card__content')<html.indexOf('post-card__footer'));
  }
  assert.equal(requests,0);
  const preview=renderToStaticMarkup(createElement(QuotePreview,{reference:{id:'d'.repeat(64)},enabled:true}));
  assert.doesNotMatch(preview,/post-card__footer|post-action/);
});

test('only the operated post footer displays direct reaction failure, including detail cards',()=>{
 const event=note(),state={reactionOrigin:event.id,reactionError:'署名要求が拒否されました。'},controller={getSnapshot:()=>state,subscribe:()=>()=>{},ownReactions:{latest:()=>undefined,subscribe:()=>()=>{}}};
 const context={controller,lookup:async()=>event,before:()=>{}} as any;
 const render=(n:Note)=>renderToStaticMarkup(createElement(RepostContext.Provider,{value:context},createElement(PostFooter,{note:n})));
 assert.match(render(event),/role="alert">署名要求が拒否されました。/);assert.doesNotMatch(render({...event,id:'d'.repeat(64)}),/role="alert"/);
});

test('Reaction notifications share the full footer in normal and detail cards without lookup',()=>{
 const sender='b'.repeat(64),recipient='d'.repeat(64);
 const event={...note(7,[['e','e'.repeat(64)],['p',recipient]]),pubkey:sender,content:'🌱'};
 let requests=0;
 for(const detail of [false,true]){
  const html=renderToStaticMarkup(createElement(UserInfoContext.Provider,{value:()=>assert.fail('render must not open user info')},createElement(PostCard,{note:event,viewer:recipient,detail,onReaction:()=>{},getQuote:async()=>{requests++;return note();}})));
  assert.equal((html.match(/class="post-card__footer"/g)??[]).length,1);
  assert.deepEqual([...html.matchAll(/data-post-action="(.*?)"/g)].map(m=>m[1]),['reply','repost','quote','like','zap','reaction']);
  assert.match(html,/<button[^>]*post-action--right[^>]*aria-label="投稿者の情報を表示"[^>]*>🎭<\/button>/);
  assert.doesNotMatch(html,/disabled=""|reaction-picker|zap-slot/);
  assert.match(html,/class="reaction-badge"/);
  assert.match(html,/<div class="reaction-body"><span data-emoji-preview="">🌱<\/span><\/div>/);
  if(detail)assert.ok(html.indexOf('post-card__content')<html.indexOf('post-card__footer'));
 }
 assert.equal(requests,0);
 // Shared handler receives the event author, never the p-tag recipient or reference author.
 const card=readFileSync(new URL('../src/components/PostCard.tsx',import.meta.url),'utf8');
 const footer=readFileSync(new URL('../src/components/PostFooter.tsx',import.meta.url),'utf8');
 assert.match(card,/<PostFooter pubkey=\{note.pubkey\}/);
 assert.match(footer,/openUsers\?\.\(\[\{pubkey\}\]/);
});
