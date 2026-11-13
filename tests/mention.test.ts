import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bech32} from '@scure/base';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {hasMention} from '../src/post/mention';
import {bodyTokens,MAX_BODY_TOKENS} from '../src/post/body';
import {PostCard} from '../src/components/PostCard';
import {ProfileContext} from '../src/components/PostBody';
import type {Note} from '../src/timeline/store';
const key='a'.repeat(64),other='b'.repeat(64),bytes=new Uint8Array(32).fill(170);
const uri=(prefix:string,data:Uint8Array)=>'nostr:'+bech32.encode(prefix,bech32.toWords(data),5000);
const npub=uri('npub',bytes),nprofile=uri('nprofile',Uint8Array.from([0,32,...bytes]));
const note=(content:string,tags:string[][]=[],kind=1):Note=>({id:'c'.repeat(64),pubkey:key,kind,created_at:1,content,tags,sig:'d'.repeat(128)});
test('Mention accepts valid NIP27 npub/nprofile without p tags, independently of profile results',()=>{
  for(const reference of [npub,nprofile]){
    const event=note(`こんにちは ${reference} さん`),before=JSON.stringify(event);
    assert.equal(hasMention(event),true);assert.equal(hasMention(event),true);
    assert.equal(bodyTokens(event).filter(t=>t.type==='profile').length,1);
    assert.equal(JSON.stringify(event),before);
  }
});
test('Mention accepts only valid legacy p-tag indices; no body replacement is added',()=>{
  const event=note('こんにちは #[1] さん',[['e',other,'','mention'],['p',key]]);
  assert.equal(hasMention(event),true);assert.equal(bodyTokens(event)[0].type,'text');
  assert.equal(hasMention(note('#[0]',[['p',key,'wss://relay.example']])) ,true);
  for(const content of ['#[1]','#[9999999999999999999999]','#[-1]','#[1.0]','#[1e0]','#[x]','#[0','#[ 0 ]'])assert.equal(hasMention(note(content,[['p',key]])),false,content);
  for(const tags of [[['e',key,'','mention']],[['p','bad']],[['p']],[['q',key]],[null],{},[['p',key,{}]]])assert.equal(hasMention({...note('#[0]'),tags}),false);
});
test('notification p tags, event mentions, q tags and non-kind1 posts are not user Mentions',()=>{
  for(const tags of [[['p',key]],[['e',other,'','reply'],['p',key]],[['q',other],['p',key]],[['e',other,'','mention']]])assert.equal(hasMention(note('ありがとうございます',tags)),false);
  for(const kind of [0,3,6,10002])assert.equal(hasMention(note(npub+' #[0]',[['p',key]],kind)),false);
  assert.equal(hasMention(note(uri('note',bytes),[['e',key,'','mention']])),false);
});
test('malformed checksums, mixed case, TLVs and key lengths are ignored safely',()=>{
  const invalid=[npub.slice(0,-1)+(npub.endsWith('q')?'p':'q'),npub.replace('npub','Npub'),'nostr:npub1bad','nostr:nprofile1bad',uri('npub',bytes.slice(1)),uri('nprofile',Uint8Array.from([0,31,...bytes.slice(1)])),uri('nprofile',Uint8Array.from([0,32,...bytes,0,32,...bytes]))];
  for(const content of invalid)assert.equal(hasMention(note(content)),false,content);
});
test('classification scans original content beyond rendering budgets and shares cached decoding',()=>{
  const event=note(('https://example.org/a ').repeat(MAX_BODY_TOKENS)+npub);
  assert.equal(bodyTokens(event).some(t=>t.type==='profile'),false);
  assert.equal(hasMention(event),true);assert.equal(bodyTokens(event),bodyTokens(event));
  assert.equal(hasMention(note(`https://example.org/${npub}`)),false,'URL token is not a standalone NIP27 reference');
});
test('one Mention trigger coexists with Reply and Quote, in timeline and detail without lookups',()=>{
  const event=note(`${npub} ${nprofile} #[2]`,[['e',other,'','reply'],['q',other],['p',key]]);
  let requests=0;
  for(const detail of [false,true]){
    const html=renderToStaticMarkup(createElement(ProfileContext.Provider,{value:async()=>{requests++;throw Error('offline');}},createElement(PostCard,{note:event,detail,truncate:!detail,onReply:()=>{},onQuote:()=>{},getQuote:async()=>{requests++;return event;}})));
    assert.equal((html.match(/class="mention-badge"/g)??[]).length,1);
    assert.match(html,/<button[^>]*class="mention-badge"[^>]*disabled=""[^>]*>@ Mention<\/button>/);
    assert.match(html,/reply-badge/);assert.match(html,/quote-badge/);
    assert.doesNotMatch(html,/tabindex|onclick/);assert.equal(requests,0);
    if(detail)assert.ok(html.indexOf('mention-badge')<html.indexOf('post-card__content'),'fixed header precedes scroll body');
  }
  assert.doesNotMatch(renderToStaticMarkup(createElement(PostCard,{note:note(npub,[],6)})),/mention-badge/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(PostCard,{note:note('本文',[['p',key]])})),/mention-badge/);
});
