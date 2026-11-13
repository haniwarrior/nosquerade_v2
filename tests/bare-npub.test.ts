import test from 'node:test';import assert from 'node:assert/strict';import {bech32} from '@scure/base';import {createElement} from 'react';import {renderToStaticMarkup} from 'react-dom/server';
import {bodyTokens,decodeProfile,profileOccurrences,shortNpub} from '../src/post/body';import {hasMention,mentionReferences} from '../src/post/mention';import {referencePresentation} from '../src/post/reference';import {PostBody,ProfileContext} from '../src/components/PostBody';import {PostCard} from '../src/components/PostCard';import {About} from '../src/components/About';import {UserInfoContext} from '../src/user/context';import {ProfileRepository} from '../src/profile/repository';import type {Note} from '../src/timeline/store';
const bytes=new Uint8Array(32).fill(33),key='21'.repeat(32),bare=bech32.encode('npub',bech32.toWords(bytes)),note=(content:string):Note=>({kind:1,id:'a'.repeat(64),pubkey:'b'.repeat(64),sig:'c'.repeat(128),created_at:1,tags:[],content});
test('bare npub recognizes Japanese, punctuation, whitespace and newline boundaries without source mutation',()=>{
 for(const content of [bare,`こんにちは${bare}さん`,`（${bare}）、ありがとう。`,`\n${bare}\t`,`${bare}.`,`${bare}!`,`${bare}。`]){
  const event=note(content),before=JSON.stringify(event),tokens=bodyTokens(event);assert.equal(tokens.filter(t=>t.type==='profile').length,1,content);assert.equal(hasMention(event),true);assert.deepEqual(mentionReferences(event),[{pubkey:key}]);assert.equal(JSON.stringify(event),before);
 }
});
test('bare npub rejects bad checksum, lengths, mixed case, word fragments and URL/email components',()=>{
 const invalid=[bare.slice(0,-1)+(bare.endsWith('q')?'p':'q'),bech32.encode('npub',bech32.toWords(bytes.slice(1))),bare.slice(0,-2),bare+'a',bare.replace('npub','Npub'),`prefix${bare}`,`_${bare}`,`${bare}_suffix`,`https://example.org/${bare}`,`https://example.org/?q=${bare}`,`www.example.org/${bare}`,`example.org?q=${bare}`,`user@${bare}.com`,`${bare}.com`,`${bare}/path`,`#${bare}`,`data:${bare}`];
 for(const content of invalid){const e=note(content);assert.equal(hasMention(e),false,content);assert.equal(bodyTokens(e).filter(t=>t.type==='profile').length,0,content);}
});
test('bare and prefixed forms share decoded reference and Mention dedup; bare post identifiers remain text',()=>{
 const e=note(`${bare} nostr:${bare}`),found=profileOccurrences(e);assert.equal(found.length,2);assert.equal(found[0].reference,found[1].reference);assert.equal(mentionReferences(e).length,1);assert.equal(bodyTokens(e).filter(t=>t.type==='profile').length,2);
 const n=bech32.encode('note',bech32.toWords(bytes)),post=note(n);assert.equal(bodyTokens(post)[0].type,'text');assert.equal(referencePresentation(post).references.length,0);assert.equal(referencePresentation(note('nostr:'+n)).references.length,1);
});
test('shared PostBody and about render bare npub with display name, fallback and existing modal button; card has one badge',()=>{
 const info={displayName:'表示名',name:'handle',label:'handle'},lookup=Object.assign(async()=> '表示名',{peekInfo:()=>info}),e=note(bare);
 const render=(node:ReturnType<typeof createElement>)=>renderToStaticMarkup(createElement(UserInfoContext.Provider,{value:()=>{}},node));
 const html=render(createElement(ProfileContext.Provider,{value:lookup},createElement(PostBody,{note:e,truncate:false})));assert.match(html,/@表示名/);assert.match(html,/button.*aria-haspopup="dialog"/);assert.doesNotMatch(html,/@handle/);
 const fallback=render(createElement(PostBody,{note:e,truncate:false}));assert.ok(fallback.includes(shortNpub(key)));assert.match(fallback,/aria-haspopup="dialog"/);
 const about=render(createElement(About,{text:bare}));assert.ok(about.includes(shortNpub(key)));assert.match(about,/class="about-profile"/);
 const card=render(createElement(PostCard,{note:note(`${bare} nostr:${bare}`)}));assert.equal((card.match(/>@ Mention<\/button>/g)??[]).length,1);
});
test('bare/prefixed mentions reuse the existing public-key request sharing and cached profile',async()=>{
 let calls=0,release!:(v:string)=>void;const repo=new ProfileRepository(async()=>{calls++;return new Promise<string>(r=>{release=r;});});
 try{const a=repo.get(decodeProfile(bare)!,new AbortController().signal),b=repo.get(decodeProfile('nostr:'+bare)!,new AbortController().signal);for(let i=0;!release&&i<50;i++)await new Promise(r=>setTimeout(r,2));assert.equal(calls,1);release('表示名');assert.deepEqual(await Promise.all([a,b]),['表示名','表示名']);assert.equal(await repo.get(decodeProfile(bare)!,new AbortController().signal),'表示名');assert.equal(calls,1);}finally{repo.dispose();}
});
