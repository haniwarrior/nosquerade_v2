import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {bech32} from '@scure/base';
import {PostBody} from '../src/components/PostBody';
import {MediaContext} from '../src/media/context';
import type {Note} from '../src/timeline/store';
const note:Note={id:'a'.repeat(64),kind:1,pubkey:'b'.repeat(64),sig:'c'.repeat(128),created_at:1,tags:[],content:''};
const render=(event:Note)=>renderToStaticMarkup(createElement(MediaContext.Provider,{value:()=>assert.fail('render must never open/fetch media')},createElement(PostBody,{note:event,truncate:false})));
test('shared body renders media buttons from classified original URLs without media sources, while web stays a safe link',()=>{
  const event={...note,content:'https://example.org/photo.JPG?x=1&y=2#image http://example.org/movie.mp4?x=1#video https://example.org/article?x=1#page'},original=JSON.stringify(event);
  const html=render(event);
  assert.equal((html.match(/<button/g)??[]).length,2);assert.match(html,/>🖼️ example.org\/\.\.\.jpg<\/button>/);assert.match(html,/>🎥 example.org\/\.\.\.mp4<\/button>/);
  assert.match(html,/<a class="post-url" href="https:\/\/example.org\/article\?x=1#page" target="_blank" rel="noopener noreferrer">🔗 example.org\/\.\.\.article<\/a>/);
  assert.doesNotMatch(html,/<img|<video|<source|src=|preload=|<dialog|onclick/i);assert.equal(JSON.stringify(event),original);
});
test('invalid schemes/URLs and Nostr identifiers never become media controls, and Reaction cannot open media',()=>{
  const data=bech32.toWords(new Uint8Array(32).fill(1)),npub='nostr:'+bech32.encode('npub',data),nprofile='nostr:'+bech32.encode('nprofile',bech32.toWords(Uint8Array.from([0,32,...new Uint8Array(32).fill(1)])));
  const html=render({...note,content:`${npub} ${nprofile} nostr:note1invalid javascript:alert(1) data:image/png,x ftp://example.org/a.jpg https://user:pass@example.org/a.mp4 https://`});
  assert.doesNotMatch(html,/post-url--media|<a |<img|<video|src=/);assert.match(html,/@npub/);
  const reaction=render({...note,kind:7,content:'https://example.org/photo.png https://example.org/video.mp4'});assert.doesNotMatch(reaction,/<button|<img|<video/);
});
