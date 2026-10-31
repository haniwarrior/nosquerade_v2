import {test} from 'node:test';import assert from 'node:assert/strict';import {createElement} from 'react';import {renderToStaticMarkup} from 'react-dom/server';import {About} from '../src/components/About';import {UserInfoContext} from '../src/user/context';import {npub} from '../src/account/nip07';import {profileInfo} from '../src/profile/data';import type {Note} from '../src/timeline/store';
const key='a'.repeat(64),uri='nostr:'+npub(key);
test('about references use cached display_name priority, safe custom emoji, no plain npub or HTML execution; preserve full web links and newlines',()=>{
 const event={content:JSON.stringify({display_name:'表示 :seed:',displayName:'ignored',name:'name',username:'username'}),tags:[['emoji','seed','https://emoji.example/seed.png']]} as Note,info=profileInfo(event)!;
 const lookup=Object.assign(async()=>info,{peek:()=>info});const html=renderToStaticMarkup(createElement(UserInfoContext.Provider,{value:()=>{}},createElement(About,{text:'hello\n'+uri+' さん\nhttps://example.com/long/path?q=full#fragment <script>x</script>',lookup})));
 assert.match(html,/about-profile/);assert.match(html,/@表示/);assert.doesNotMatch(html,/ignored|自己紹介|nostr:npub|<script>/);assert.ok(html.includes('https://example.com/long/path?q=full#fragment'));assert.match(html,/target="_blank" rel="noopener noreferrer"/);assert.ok(html.includes('hello\n'));
 // Offscreen SSR does not create name emoji images; the visible browser component enables the same safe renderer.
 assert.doesNotMatch(html,/<img/);
});
test('invalid npub remains original text, valid missing profile uses shortened npub and repeated references are bounded',()=>{
 const invalid=renderToStaticMarkup(createElement(About,{text:'nostr:npub1invalid'}));assert.match(invalid,/nostr:npub1invalid/);assert.doesNotMatch(invalid,/about-profile/);
 const fallback=renderToStaticMarkup(createElement(About,{text:uri+' '+uri}));assert.match(fallback,/@npub1/);assert.equal((fallback.match(/class="about-profile"/g)??[]).length,2);
 const many=renderToStaticMarkup(createElement(About,{text:(uri+' ').repeat(50)}));assert.equal((many.match(/class="about-profile"/g)??[]).length,16);assert.match(many,/nostr:npub/);
 const unsafe=renderToStaticMarkup(createElement(About,{text:'javascript:alert(1) data:text/html,hello'}));assert.doesNotMatch(unsafe,/<a /);
});
