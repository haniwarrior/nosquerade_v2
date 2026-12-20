import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {contentWarning} from '../src/post/contentWarning';
import {PostCard} from '../src/components/PostCard';
import {QuotePreview} from '../src/components/QuotePreview';
import {UserAvatar} from '../src/components/ProfileUser';
import type {Note} from '../src/timeline/store';
const event=(kind=1,tags:string[][]=[['content-warning','reason <img src=x>']]):Note=>({kind,tags,content:'HIDDEN :secret: https://example.com/secret.png',id:'1'.repeat(64),pubkey:'2'.repeat(64),sig:'0'.repeat(128),created_at:1});
test('NIP36 presence including missing/empty reason, plain text and first warning wins',()=>{
 assert.equal(contentWarning(event(1,[])),undefined);for(const tag of [['content-warning'],['content-warning',''],['content-warning','  ']])assert.equal(contentWarning(event(1,[tag])),'閲覧注意');assert.equal(contentWarning(event(1,[['content-warning','first'],['content-warning','second']])),'first');
});
test('cards and detail never mount CW content, custom images, poll controls or embedded components before reveal',()=>{
 for(const kind of [1,7,1111,1068,6,16,30023,20,21,22])for(const detail of [true,false]){
 const n=event(kind,[...event().tags,['emoji','secret','https://example.com/secret.png'],['q','3'.repeat(64)],['option','a','A'],['option','b','B']]);
 const html=renderToStaticMarkup(createElement(PostCard,{note:n,detail,onQuote:()=>{}}));
 assert.match(html,/>reason &lt;img src=x&gt;<\/button>/);assert.doesNotMatch(html,/内容を表示|content-warning__reason/);assert.match(html,/reason &lt;img src=x&gt;/);assert.doesNotMatch(html,/HIDDEN|<img|<video|class="quote-card|class="poll|class="post-body"/);assert.match(html,/post-card__footer/);
 }
});
test('known embedded CW stays hidden in Quote, Reference and Repost; outer normal body remains',()=>{
 for(const compact of [true,false])for(const inline of [true,false]){
 const n=event(),html=renderToStaticMarkup(createElement(QuotePreview,{reference:{id:n.id,expectedKind:1},known:n,enabled:true,compact,inline}));assert.match(html,/>reason &lt;img src=x&gt;<\/button>/);assert.doesNotMatch(html,/内容を表示|content-warning__reason/);assert.doesNotMatch(html,/HIDDEN|secret.png/);
 }
 const n=event(1,[]);n.content='ordinary';assert.match(renderToStaticMarkup(createElement(PostCard,{note:n})),/ordinary/);
});
test('avatar missing or unsafe picture uses mask and never creates unsafe image',()=>{
 for(const picture of [undefined,'','javascript:alert(1)','data:image/png;base64,foo']){const html=renderToStaticMarkup(createElement(UserAvatar,{picture}));assert.match(html,/🎭/);assert.doesNotMatch(html,/<img/);}
 const html=renderToStaticMarkup(createElement(UserAvatar,{picture:'https://example.com/a.png'}));assert.match(html,/🎭/);assert.match(html,/visibility:hidden/);assert.match(html,/src="https:\/\/example.com\/a.png"/);
});

test('CW label is the only warning text, with a fallback only for missing reasons',()=>{
 for(const reason of [undefined,'','  ','閲覧注意','ネタバレ注意','X'.repeat(1000)]){
  const n=event(1,[reason===undefined?['content-warning']:['content-warning',reason]]);
  const html=renderToStaticMarkup(createElement(PostCard,{note:n}));
  const gate=html.match(/class="content-warning">(.+?)<\/div>/)?.[1];
  assert.equal(gate?.replace(/<[^>]+>/g,''),reason?.trim()||'内容を表示');
  assert.match(gate!,/^<button [^>]+>[^<]+<\/button>$/);
 }
});
