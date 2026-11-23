import test from 'node:test';import assert from 'node:assert/strict';import {createElement} from 'react';import {renderToStaticMarkup} from 'react-dom/server';
import {HomeAbout,AUTHOR_NPUB,AUTHOR_REFERENCE} from '../src/components/HomeAbout';import {profileInfo} from '../src/profile/data';import type {ProfileInfoLookup} from '../src/profile/query';import {readFileSync} from 'node:fs';
test('guest concept card preserves exact copy, emphasis, shared surface, author fallback and safe route without images',()=>{
 const html=renderToStaticMarkup(createElement(HomeAbout));
 assert.ok(html.includes('nosqueradeは、タイムラインから投稿者の情報を排除することにより「誰が」ではなく「何を」を重視することを目指したNostrクライアントです。「誰だか分からないけど面白いことを言っている」感覚をお楽しみください。'));
 assert.ok(html.includes('なお投稿者はタイムライン上で伏せられているだけで🎭ボタンで投稿者を確認することはできますし、そもそも一般的なNostrクライアントでは同じ投稿が投稿者の情報付きで表示されます。<br/>決して<strong>「匿名だから何を言っても許される」という趣旨のものではない</strong>ことにご注意ください。'));
 assert.ok(html.includes('post-card home-about'));assert.ok(html.includes('href="/'+AUTHOR_NPUB+'"'));assert.ok(html.includes(AUTHOR_NPUB.slice(0,13)+'…'+AUTHOR_NPUB.slice(-6)));assert.doesNotMatch(html,/<img|<button/);
});
test('shared profile metadata selects display_name/displayName before legacy fallback; plain React escaping',()=>{
 for(const field of ['display_name','displayName']){const info=profileInfo({content:JSON.stringify({[field]:'作者<表示>',name:'別名'}),tags:[]} as any)!;const lookup=Object.assign(async()=>info,{peek:()=>info}) as ProfileInfoLookup;const html=renderToStaticMarkup(createElement(HomeAbout,{lookup}));assert.ok(html.includes('作者&lt;表示&gt;'));assert.ok(!html.includes('別名'));}
 const lookup=Object.assign(async()=>undefined,{peek:()=>({label:'名前'})}) as ProfileInfoLookup;assert.ok(renderToStaticMarkup(createElement(HomeAbout,{lookup})).includes('>名前</a>'));assert.equal(AUTHOR_REFERENCE.pubkey.length,64);
});
test('only unauthenticated home mounts the card; auth handlers unchanged and theme geometry uses shared card class',()=>{
 const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');assert.match(app,/account&&!panel&&!viewingPage/);assert.match(app,/!accountState\?\.pubkey&&<HomeAbout lookup=\{getProfileInfo\}/);
 const css=readFileSync(new URL('../src/styles/home-about.css',import.meta.url),'utf8');assert.doesNotMatch(css,/#|background:|border:|border-radius:/);assert.match(css,/overflow-wrap: anywhere/);
});
