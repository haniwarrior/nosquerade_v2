import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bech32} from '@scure/base';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {bodyTokens,decodeProfile,shortNpub,shortenedUrl,safeEmojiUrl,MAX_BODY_EMOJI,MAX_BODY_PROFILES,MAX_BODY_TOKENS} from '../src/post/body';
import {profileName} from '../src/profile/data';
import {quoteDisplayContent} from '../src/post/quote';
import {PostBody,ProfileContext} from '../src/components/PostBody';
import type {Note} from '../src/timeline/store';
const key='a'.repeat(64),bytes=Uint8Array.from(key.match(/../g)!.map(v=>parseInt(v,16)));
const uri=(fields:number[])=>'nostr:'+bech32.encode('nprofile',bech32.toWords(Uint8Array.from(fields)),5000);
const profile=uri([0,32,...bytes]);
const note=(content:string,tags:string[][]=[]):Note=>({id:'b'.repeat(64),kind:1,pubkey:key,created_at:1,sig:'c'.repeat(128),content,tags});
const visibleText=(tokens:ReturnType<typeof bodyTokens>)=>tokens.map(t=>t.type==='text'?t.text:t.type==='profile'?t.fallback:t.type==='emoji'?`:${t.shortcode}:`:t.type==='event'?t.raw:t.text).join('');
test('NIP19 nprofile TLVs validate pubkey/checksum and bound safe optional hints; nprofile converts safely',()=>{
  assert.deepEqual(decodeProfile(profile),{pubkey:key});
  const hint=new TextEncoder().encode('wss://relay.example');assert.equal(decodeProfile(uri([0,32,...bytes,1,hint.length,...hint]))?.relayHint,'wss://relay.example');
  const unsafe=new TextEncoder().encode('ws://127.0.0.1');assert.deepEqual(decodeProfile(uri([0,32,...bytes,1,unsafe.length,...unsafe])),{pubkey:key});
  assert.equal(decodeProfile(uri([9,1,7,0,32,...bytes]))?.pubkey,key);
  for(const raw of [profile.slice(0,-1)+'x',uri([0,31,...bytes.slice(1)]),uri([0,32,...bytes,0,32,...bytes]),uri([0,32,...bytes,1,2,0]),uri([1,0]),'nostr:nprofile1invalid'])assert.equal(decodeProfile(raw),undefined);
  const npub='nostr:'+bech32.encode('npub',bech32.toWords(bytes));assert.equal(bodyTokens(note(npub))[0].type,'profile');
  assert.match(shortNpub(key),/^@npub1[a-z0-9]{8}…[a-z0-9]{6}$/);
});
test('profile names use display_name/displayName then name/username, skip blanks/invalid fields, remain plain bounded strings',()=>{
  const name=(value:unknown)=>profileName(note(JSON.stringify(value)));
  assert.equal(name({username:' alice ',name:'name',displayName:'display'}),'display');
  assert.equal(name({username:' ',name:'bob',displayName:'display'}),'display');
  assert.equal(name({username:5,name:'',displayName:'Alice Smith',display_name:'other'}),'other');
  assert.equal(name({displayName:' ',display_name:'D'}),'D');
  assert.equal(name({name:'<img onerror=alert(1)>'}),'<img onerror=alert(1)>');
  assert.equal(name({name:'a\nb',display_name:'safe'}),'safe');assert.equal(name({name:'x'.repeat(1000)})?.length,128);
  for(const v of [null,[],{},'text',{name:'  '}])assert.equal(name(v),undefined);assert.equal(profileName(note('{')),undefined);
});
test('URLs classify pathname case-insensitively, hide queries/fragments and preserve originals without network',()=>{
  assert.deepEqual(shortenedUrl('https://aaa.com/images/photo.JPG?x=1#xx'),{url:'https://aaa.com/images/photo.JPG?x=1#xx',category:'image',text:'🖼️ aaa.com/...jpg'});
  for(const ext of ['jpg','jpeg','png','gif','webp','avif','bmp','svg'])assert.match(shortenedUrl(`https://aaa.com/${ext}.${ext}`)!.text,/^🖼️/);
  for(const ext of ['mp4','webm','mov','m4v','ogv'])assert.match(shortenedUrl(`http://bbb.net:8080/path/f.${ext}?photo.jpg`)!.text,/^🎥 bbb.net:8080/);
  assert.equal(shortenedUrl('https://example.org/article/12345?x=y#z')?.text,'🔗 example.org/...12345');
  assert.equal(shortenedUrl('http://example.org')?.text,'🔗 example.org');
  assert.match(shortenedUrl('https://youtube.com/watch?v=1')!.text,/^🔗/);
  assert.ok(shortenedUrl('https://example.org/'+ 'long'.repeat(300))!.text.length<70);
  for(const value of ['javascript:alert(1)','data:image/png,x','https://','https://user:pass@example.org/a','https://exa mple.com/a','https://example.org\\evil'])assert.equal(shortenedUrl(value),undefined);
});
test('punctuation, balanced parentheses, multiple URLs and URL shortcode boundaries preserve surrounding text',()=>{
  const source=note('前 (https://example.org/a.jpg).\nhttps://e.org/a_(b)！後 https://e.org/a.mp4、次 https://e.org/:cat:?x=:cat:',[['emoji','cat','https://emoji.example/cat.png']]);
  const tokens=bodyTokens(source),urls=tokens.filter(t=>t.type==='url');
  assert.equal(urls.length,4);assert.equal(urls[0].url,'https://example.org/a.jpg');assert.equal(urls[1].url,'https://e.org/a_(b)');
  assert.equal(tokens.filter(t=>t.type==='emoji').length,0);
  assert.equal(visibleText(tokens),'前 (🖼️ example.org/...jpg).\n🔗 e.org/...a_(b)！後 🎥 e.org/...mp4、次 🔗 e.org/...:cat:');
});
test('NIP30 codes are case sensitive, match own tags, ignore unsafe/conflicting URLs, preserve unmatched text',()=>{
  const tags=[['emoji','cat','https://emoji.example/cat.gif'],['emoji','Wave','https://emoji.example/wave.webp'],['emoji','cat','https://emoji.example/cat.gif']];
  const original=note(':cat: :cat: :Wave: :wave: :missing:',tags),tokens=bodyTokens(original);
  assert.equal(tokens.filter(t=>t.type==='emoji').length,3);assert.equal(visibleText(tokens),original.content);
  for(const url of ['http://emoji.example/a','javascript:alert(1)','data:image/png,x','https://127.0.0.1/a','https://localhost/a','https://a.local/a','https://user:pass@emoji.example/a'])assert.equal(safeEmojiUrl(url),undefined);
  assert.equal(bodyTokens(note(':cat:',[...tags,['emoji','cat','https://other.example/a.png']]))[0].type,'text');
  assert.equal(bodyTokens(note(':cat:',[['emoji','cat','javascript:x']]))[0].type,'text');
  const parent=note(':cat:',tags),child=note(':cat: :child:',[['emoji','child','https://emoji.example/child.png']]);
  assert.equal(bodyTokens(parent).filter(t=>t.type==='emoji').length,1);assert.equal(bodyTokens(child).filter(t=>t.type==='emoji').length,1);
});
test('quote removal precedes tokenization; mixed HTML-like body is escaped, no links/clicks, offscreen emoji has no src',()=>{
  const eventUri='nostr:'+bech32.encode('note',bech32.toWords(bytes));
  const event=note(`  <script>x</script>\n${profile}\nhttps://e.org/photo.png\n:cat:\n${eventUri}\n`,[['q',key],['emoji','cat','https://emoji.example/cat.png']]);
  const content=quoteDisplayContent(event);assert.ok(!content.includes(eventUri));
  let lookups=0;const html=renderToStaticMarkup(createElement(ProfileContext.Provider,{value:async()=>{lookups++;return '<img>'; }},createElement(PostBody,{note:event,content})));
  assert.match(html,/&lt;script&gt;/);assert.match(html,/@npub/);assert.match(html,/🖼️ e.org\/\.\.\.png/);assert.match(html,/loading="lazy"/);assert.match(html,/alt=":cat:"/);
  assert.doesNotMatch(html,/<a |onclick|src=|<script/);assert.equal(lookups,0);assert.equal(event.content.includes(eventUri),true);
});
test('token/emoji/profile budgets bound DOM without dropping remaining content; same event/text parses only once',()=>{
  const event=note((':cat: '+profile+' https://e.org/a ').repeat(300),[['emoji','cat','https://emoji.example/cat.png']]);
  const tokens=bodyTokens(event);assert.equal(bodyTokens(event),tokens);
  assert.ok(tokens.length<=MAX_BODY_TOKENS);assert.ok(tokens.filter(t=>t.type==='emoji').length<=MAX_BODY_EMOJI);assert.ok(tokens.filter(t=>t.type==='profile').length<=MAX_BODY_PROFILES);
  assert.ok(tokens.at(-1)?.type==='text');assert.match((tokens.at(-1) as {text:string}).text,/:cat:/);
});

test('many unmatched closing brackets remain text without expanding the token budget',()=>{
  const tail=')'.repeat(12000),tokens=bodyTokens(note('https://e.org/a'+tail));
  assert.equal(tokens.length,2);assert.equal(visibleText(tokens),'🔗 e.org/...a'+tail);
});

test('all three reported npubs become shared profile references without relay hints',()=>{
  const keys=[
    '21ac29561b5de90cdc21995fc0707525cd78c8a52d87721ab681d3d609d1e2df',
    'a19caaa8404721584746fb0e174cf971a94e0f51baaf4c4e8c6e54fa88985eaf',
    '26bb2ebed6c552d670c804b0d655267b3c662b21e026d6e48ac93a6070530958',
  ];
  for(const pubkey of keys){
    const data=Uint8Array.from(pubkey.match(/../g)!.map(v=>parseInt(v,16)));
    const raw='nostr:'+bech32.encode('npub',bech32.toWords(data));
    const original=note(`前  ${raw}\n後`),before=JSON.stringify(original);
    const tokens=bodyTokens(original),profiles=tokens.filter(t=>t.type==='profile');
    assert.equal(profiles.length,1);assert.deepEqual(profiles[0].reference,{pubkey});assert.equal(profiles[0].fallback,shortNpub(pubkey));
    assert.deepEqual(decodeProfile(uri([0,32,...data])),decodeProfile(raw));
    assert.equal(visibleText(tokens),`前  ${shortNpub(pubkey)}\n後`);assert.equal(JSON.stringify(original),before);
    const html=renderToStaticMarkup(createElement(PostBody,{note:original}));assert.match(html,/@npub/);assert.doesNotMatch(html,/<a |nostr:npub/);
  }
});
test('invalid npub checksum, mixed case or wrong byte length stays unchanged; unrelated identifiers stay text',()=>{
  const valid='nostr:'+bech32.encode('npub',bech32.toWords(bytes));
  const wrongChecksum=valid.slice(0,-1)+(valid.endsWith('q')?'p':'q');
  const invalid=[wrongChecksum,valid.replace('npub','Npub'),'nostr:npub1invalid',
    'nostr:'+bech32.encode('npub',bech32.toWords(bytes.slice(1))),
    'nostr:'+bech32.encode('npub',bech32.toWords(Uint8Array.from([...bytes,0]))),
    'nostr:'+bech32.encode('note',bech32.toWords(bytes)),
    'nostr:'+bech32.encode('nsec',bech32.toWords(bytes)),
  ];
  for(const content of invalid){assert.equal(decodeProfile(content),undefined);assert.equal(visibleText(bodyTokens(note(content))),content);}
});


test('only classified web URLs link to complete originals with safe new-tab attributes, media/profiles/invalid schemes remain spans or text',()=>{
  const web='https://example.org/article/12345?secret=1&x=2#section',http='http://example.org/plain?q=yes';
  const original=note(`${web} ${http} https://e.org/photo.JPG?x=1 https://e.org/movie.mp4 ${profile} ${'nostr:'+bech32.encode('npub',bech32.toWords(bytes))} javascript:alert(1) data:text/html,x ftp://e.org/file https://user:pass@e.org/ https://`);
  const before=JSON.stringify(original),html=renderToStaticMarkup(createElement(PostBody,{note:original,truncate:false}));
  const anchors=html.match(/<a .*?<\/a>/g)??[];assert.equal(anchors.length,2);
  assert.match(anchors[0],/href="https:\/\/example.org\/article\/12345\?secret=1&amp;x=2#section"/);
  assert.match(anchors[0],/>🔗 example.org\/\.\.\.12345<\/a>/);assert.match(anchors[1],/>🔗 example.org\/\.\.\.plain<\/a>/);
  for(const anchor of anchors){assert.match(anchor,/target="_blank"/);assert.match(anchor,/rel="noopener noreferrer"/);assert.doesNotMatch(anchor,/onclick|nostr:|🖼️|🎥/);}
  assert.match(html,/<span class="post-url">🖼️ e.org\/\.\.\.jpg<\/span>/);assert.match(html,/<span class="post-url">🎥 e.org\/\.\.\.mp4<\/span>/);
  assert.equal(shortenedUrl(web)?.category,'web');assert.equal(shortenedUrl(http)?.category,'web');assert.equal(shortenedUrl('https://e.org/video.mp4')?.category,'video');
  assert.equal(JSON.stringify(original),before);
});
test('NIP30 trims surrounding URL whitespace before shared validation and conflict resolution',()=>{
 const url='https://emoji.example/souji_site2.png';
 for(const raw of [url,url+' ',' '+url,' '+url+' ']){
  assert.equal(safeEmojiUrl(raw),url);
  assert.deepEqual(bodyTokens(note(':souji_site2:',[['emoji','souji_site2',raw]])),[{type:'emoji',shortcode:'souji_site2',url}]);
 }
 for(const raw of [' http://emoji.example/a.png ',' javascript:alert(1) ',' https://user:pass@emoji.example/a.png ',' https://127.0.0.1/a.png ',' https://emoji.example/a b.png ',' https://emoji.example/a\nb.png ',' https:// ',' https://emoji.example/\\evil '])assert.equal(safeEmojiUrl(raw),undefined,raw);
 const duplicates=[['emoji','souji_site2',url],['emoji','souji_site2',' '+url+' ']];
 assert.equal(bodyTokens(note(':souji_site2:',duplicates))[0].type,'emoji');
 assert.deepEqual(bodyTokens(note(':souji_site2:',[...duplicates,['emoji','souji_site2',' https://emoji.example/other.png ']])),[{type:'text',text:':souji_site2:'}]);
});
