import test from 'node:test';import assert from 'node:assert/strict';import {createElement} from 'react';import {renderToStaticMarkup} from 'react-dom/server';
import {npub} from '../src/account/nip07';
import {KOTATSU_VARIANTS,kotatsuLines,kotatsuVariant,KotatsuContext} from '../src/post/kotatsu';import {bodyTokens} from '../src/post/body';import {PostBody} from '../src/components/PostBody';import {PostCard} from '../src/components/PostCard';import {RepostSettings} from '../src/components/RepostSettings';import {Preferences} from '../src/account/preferences';import {ComposerController} from '../src/compose/controller';import type {AccountState} from '../src/account/controller';import type {Note} from '../src/timeline/store';
const note=(content:string,kind=1):Note=>({id:'a'.repeat(64),pubkey:'b'.repeat(64),kind,created_at:1,content,tags:[],sig:'0'.repeat(128)});
const render=(n:Note,on=true)=>renderToStaticMarkup(createElement(KotatsuContext.Provider,{value:on},createElement(PostBody,{note:n,truncate:false})));
test('legacy constants preserved exactly; deterministic distribution uses event and original line',()=>{
 const expected=[
  '/￣￣\\*-ω-) <',
  '/￣￣\\*-ω-)ﾉ <',
  '/￣￣\\ε:) <',
  '/￣￣\\•ω•) <',
  '/￣￣\\•ω•)و <',
  '/￣￣\\_˙³˙)_ <',
  '/￣￣\\ε¦) .｡o(',
  '/￣￣\\੭ ˙ᗜ˙)੭ <',
  '/￣￣\\ᐛ) <',
  '/￣￣\\´ω`) <',
  '/￣￣\\³ω³) .｡o('
];assert.deepEqual(KOTATSU_VARIANTS,expected);assert.equal(KOTATSU_VARIANTS.length,11);
 assert.equal(kotatsuVariant('id',3),kotatsuVariant('id',3));assert.ok(new Set(Array.from({length:60},(_,i)=>kotatsuVariant('id',i))).size>7);assert.notDeepEqual(Array.from({length:20},(_,i)=>kotatsuVariant('one',i)),Array.from({length:20},(_,i)=>kotatsuVariant('two',i)));
});
test('only original nonblank lines decorated, including URL/profile/emoji; CRLF, spaces, tabs and trailing lines intact',()=>{
 const content='文\r\n\r\n \n\t\n　\nhttps://example.com/page\nhttps://example.com/x 文\n最後\n';const n=note(content),before=JSON.stringify(n),source=bodyTokens(n),lines=kotatsuLines(source);
 assert.deepEqual([...lines.prefixes.values()],[0,5,6,7]);assert.equal(lines.tokens.map(t=>t.type==='text'?t.text:t.type==='url'?t.url:'').join(''),content);assert.equal(JSON.stringify(n),before);
 const html=render(n);assert.equal((html.match(/class="kotatsu-aa"/g)??[]).length,4);assert.match(html,/href="https:\/\/example.com\/page"/);assert.doesNotMatch(render(n,false),/kotatsu-aa/);
});
test('atomic user/emoji/URL rendering survives decorations; reaction/form data never modified',()=>{
 const n=note('先頭\nhttps://example.com/a.jpg\n:cat:\n末尾');n.tags=[['emoji','cat','https://example.com/cat.png']];const before=JSON.stringify(n),html=render(n);assert.match(html,/post-emoji/);assert.match(html,/post-url/);assert.equal((html.match(/class="kotatsu-aa"/g)??[]).length,4);assert.equal(JSON.stringify(n),before);assert.doesNotMatch(render(note('❤️',7)),/kotatsu-aa/);
 const reaction=renderToStaticMarkup(createElement(KotatsuContext.Provider,{value:true},createElement(PostCard,{note:note('❤️',7),onReply:()=>{}})));assert.doesNotMatch(reaction,/kotatsu-aa/);
});
test('account setting defaults, persistence, switching, save failure, switch semantics and no protocol calls',async()=>{
 const memory=new Map<string,string>(),prefs=new Preferences({getItem:k=>memory.get(k)??null,setItem:(k,v)=>{memory.set(k,v);},removeItem:k=>{memory.delete(k);}});let state:AccountState={pubkey:'a'.repeat(64),busy:false,source:'manual',relays:[],follow:{status:'ready',keys:[]},server:{status:'idle'}},queries=0,publishes=0;const listeners=new Set<()=>void>();const account={getSnapshot:()=>state,subscribe:(f:()=>void)=>{listeners.add(f);return ()=>listeners.delete(f);}};
 const c=new ComposerController(account,()=>undefined,async()=>{publishes++;return {accepted:true,relays:[]};},{preferences:prefs,queryReactions:async()=>{queries++;return {events:[],complete:true};}});assert.equal(c.getSnapshot().kotatsu,false);c.setDraft('unchanged');c.setKotatsu(true);assert.equal(c.getSnapshot().kotatsu,true);assert.equal(prefs.kotatsu(state.pubkey!),true);assert.equal(c.getSnapshot().draft,'unchanged');
 const markup=renderToStaticMarkup(createElement(RepostSettings,{controller:c}));assert.match(markup,/id="kotatsu-label">こたつをつける/);assert.match(markup,/role="switch" aria-labelledby="kotatsu-label" aria-checked="true"/);
 const change=(key:string|undefined)=>{state={...state,pubkey:key};listeners.forEach(f=>f());};change('b'.repeat(64));assert.equal(c.getSnapshot().kotatsu,false);change(undefined);assert.equal(c.getSnapshot().kotatsu,false);c.setKotatsu(true);assert.equal(c.getSnapshot().kotatsu,false);change('a'.repeat(64));assert.equal(c.getSnapshot().kotatsu,true);
 prefs.saveKotatsu=()=>{throw Error('quota');};c.setKotatsu(false);assert.equal(c.getSnapshot().kotatsu,true);assert.match(c.getSnapshot().kotatsuError!,/保存できません/);assert.match(renderToStaticMarkup(createElement(RepostSettings,{controller:c})),/role="alert"/);assert.equal(queries,0);assert.equal(publishes,0);c.dispose();
 const restored=new ComposerController(account,()=>undefined,async()=>({accepted:true,relays:[]}),{preferences:prefs});assert.equal(restored.getSnapshot().kotatsu,true);restored.dispose();
});

test('profile tokens stay atomic, and long text has one prefix per original line rather than visual wrapping',()=>{
 const n=note('nostr:'+npub('b'.repeat(64))+'\n'+('長い文章'.repeat(100))+'\n　\n');const original=bodyTokens(n),lines=kotatsuLines(original);assert.equal(lines.tokens.filter(t=>t.type==='profile').length,1);assert.deepEqual([...lines.prefixes.values()],[0,1]);assert.equal((render(n).match(/class="kotatsu-aa"/g)??[]).length,2);assert.match(render(n),/post-profile/);assert.doesNotMatch(render(n,false),/kotatsu-aa/);
});

import {UserPage} from '../src/components/UserPage';
for(const kind of [1,1111])test(`kind ${kind} shares line AA on/off across body, timeline, user page and full detail without mutating event`,()=>{
 const n=note('先頭\n\n \n\t\n　\nhttps://example.com/page\n:cat:\n最後\n',kind);
 n.tags=[['emoji','cat','https://example.com/cat.png'],...(kind===1111?[['E','c'.repeat(64),'','d'.repeat(64)],['K','1'],['P','d'.repeat(64)],['e','c'.repeat(64),'','d'.repeat(64)],['k','1'],['p','d'.repeat(64)]]:[])];const before=JSON.stringify(n);
 const count=(html:string)=>(html.match(/class="kotatsu-aa"/g)??[]).length;
 const wrap=(on:boolean,child:ReturnType<typeof createElement>)=>renderToStaticMarkup(createElement(KotatsuContext.Provider,{value:on},child));
 for(const on of [false,true,false,true]){
  const body=render(n,on);assert.equal(count(body),on?4:0);assert.match(body,/href="https:\/\/example.com\/page"/);assert.match(body,/post-emoji/);
  const timeline=wrap(on,createElement(PostCard,{note:n,truncate:false}));assert.equal(count(timeline),on?4:0);
  const cache=new Map([[n.pubkey,{notes:[n],until:1,more:false,loaded:true,cachedAt:Date.now()}]]);
  const page=wrap(on,createElement(UserPage,{pubkey:n.pubkey,cache,card:{truncate:false}}));assert.equal(count(page),on?4:0);
  const modal=wrap(on,createElement(PostCard,{note:n,detail:true,truncate:false}));assert.equal(count(modal),on?4:0);assert.match(modal,/data-body-mode="full"/);assert.doesNotMatch(modal,/post-body__toggle/);
  assert.equal(JSON.stringify(n),before);
 }
});
test('kind6 wrapper remains undecorated; a kind1 preview body retains its existing AA rule',()=>{
 assert.doesNotMatch(render(note('wrapper\nhttps://example.com/page',6)),/kotatsu-aa/);
 assert.equal((render(note('元投稿\nhttps://example.com/page',1)).match(/class="kotatsu-aa"/g)??[]).length,2);
});
