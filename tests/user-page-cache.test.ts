import {test} from 'node:test';import assert from 'node:assert/strict';
import {seckeySigner} from '@rx-nostr/crypto';import {createElement} from 'react';import {renderToStaticMarkup} from 'react-dom/server';
import {UserPage} from '../src/components/UserPage';import {readUserPage,saveUserPage,verifiedUserPosts,mergeUserPosts,USER_CACHE_AGE,USER_CACHE_BYTES,type UserPageState} from '../src/user/pageCache';
import {ProfileRepository} from '../src/profile/repository';import {readFileSync} from 'node:fs';
const signer=seckeySigner('9'.repeat(64)),key=await signer.getPublicKey(),other=seckeySigner('a'.repeat(64));
const note=(created_at:number,content='post')=>signer.signEvent({kind:1,created_at,content,tags:[]});
const state=(notes:Awaited<ReturnType<typeof note>>[]):UserPageState=>({notes,until:123,more:true,loaded:true,warning:'一部のリレーの応答が未完了です。'});
test('memory page restores all loaded pages, retry boundary and loaded status; ID merge never mutates seed arrays',async()=>{
 const notes=await Promise.all(Array.from({length:65},(_,i)=>note(i+1))),cache=new Map<string,UserPageState>(),seed=[notes[10],notes[12]],copy=[...seed];
 saveUserPage(cache,key,{...state(notes),until:35});const restored=readUserPage(cache,key)!;assert.equal(restored.notes.length,65);assert.equal(restored.until,35);assert.equal(restored.more,true);assert.equal(restored.loaded,true);assert.match(restored.warning!,/未完了/);
 const merged=mergeUserPosts(key,restored.notes,seed,[notes[12]]);assert.equal(merged.length,65);assert.deepEqual(seed,copy);assert.equal(merged[0].created_at,65);
 const html=renderToStaticMarkup(createElement(UserPage,{pubkey:key,cache,card:{},profileLookup:Object.assign(async()=>undefined,{peek:()=>({name:'cached',about:'cached about'})})}));
 assert.match(html,/cached about/);assert.equal((html.match(/class="post-card"/g)??[]).length,65);assert.doesNotMatch(html,/一部のリレー|未完了|読み込み中/);assert.match(html,/user-page__more/);
});
test('seed and fetched events require matching author, kind, ID/signature and expiration; incomplete seed is not history completion',async()=>{
 const good=await note(1),foreign=await other.signEvent({kind:1,created_at:1,content:'other',tags:[]}),expired=await signer.signEvent({kind:1,created_at:1,content:'expired',tags:[['expiration','1']]});
 const accepted=await verifiedUserPosts(key,[good,foreign,expired,{...good,sig:'0'.repeat(128)},{...good,kind:7}],new AbortController().signal);assert.deepEqual(accepted,[good]);
 const seed={...state(accepted),loaded:false,until:1000},cache=new Map<string,UserPageState>();saveUserPage(cache,key,seed);assert.equal(readUserPage(cache,key)?.loaded,false);assert.equal(readUserPage(cache,key)?.until,1000);assert.deepEqual(mergeUserPosts(await other.getPublicKey(),accepted),[]);
 const abort=new AbortController();abort.abort();assert.deepEqual(await verifiedUserPosts(key,[good],abort.signal),[]);
});
test('cache has user, item, byte and idle TTL bounds; evicts whole snapshots without corrupting cursor',async()=>{
 const cache=new Map<string,UserPageState>(),good=await note(1);for(let i=0;i<9;i++)saveUserPage(cache,String(i),state([good]));assert.equal(cache.size,8);assert.equal(cache.has('0'),false);
 saveUserPage(cache,key,state(Array(301).fill(good)));assert.equal(cache.has(key),false);saveUserPage(cache,key,state([{...good,content:'x'.repeat(USER_CACHE_BYTES)}]));assert.equal(cache.has(key),false);
 saveUserPage(cache,key,state([good]));const saved=cache.get(key)!;assert.equal(readUserPage(cache,key,saved.cachedAt!+USER_CACHE_AGE+1),undefined);
});
test('shared profile source is used once for page and modal consumers, and failed revalidation retains cached identity',async()=>{
 let queries=0,now=Date.now(),next=await signer.signEvent({kind:0,created_at:1,content:'{"name":"cached"}',tags:[]});const original=Date.now;Date.now=()=>now;let fail=false;
 const repo=new ProfileRepository(async()=>{queries++;if(fail)throw Error('offline');return {event:next,complete:true};});try{
 await Promise.all([repo.getInfo({pubkey:key},new AbortController().signal,{refresh:true}),repo.getInfo({pubkey:key},new AbortController().signal,{refresh:true})]);assert.equal(queries,1);const info=repo.peek(key);
 now+=31000;fail=true;await repo.getInfo({pubkey:key},new AbortController().signal,{refresh:true});assert.equal(repo.peek(key),info);
 }finally{Date.now=original;repo.dispose();}
});
test('page controls share existing navigation and theme; background warnings are not rendered',()=>{
 const read=(name:string)=>readFileSync(new URL('../'+name,import.meta.url),'utf8'),app=read('src/App.tsx'),page=read('src/components/UserPage.tsx'),css=read('src/styles/account.css'),route=read('src/user/navigation.tsx');
 assert.match(app,/panel-title page-navigation/);assert.match(app,/onClick=\{route.back\}>← 戻る/);assert.match(route,/nosqueradePrevious/);assert.match(route,/history.replaceState/);assert.match(css,/\.page-navigation\s*\{[^}]*justify-content: flex-end/);assert.match(css,/\.user-page__more\s*\{[^}]*justify-content: center/);assert.match(css,/\.user-page\s*\{\s*background: transparent/);assert.doesNotMatch(page,/state.warning&&/);assert.match(page,/warning:page.warning/);assert.match(read('src/components/AccountPanel.tsx'),/>← 戻る/);
 const background=read('src/styles/kotatsu.css');assert.match(background,/opacity 2s/);assert.match(background,/prefers-reduced-motion/);assert.doesNotMatch(css,/user-page[^}]*radial-gradient/);
});
test('page-specific finite metadata fetch enters shared verified cache and suppresses duplicate modal requests',async()=>{
 let normal=0,page=0;const event=await signer.signEvent({kind:0,created_at:1,content:'{"name":"shared-page"}',tags:[]});
 const repo=new ProfileRepository(async()=>{normal++;return {complete:false};});try{
 const options={refresh:true,priority:0,fetch:async()=>{page++;return {event,complete:true};}};
 const [a,b]=await Promise.all([repo.getInfo({pubkey:key},new AbortController().signal,options),repo.getInfo({pubkey:key},new AbortController().signal,{refresh:true,priority:0})]);
 assert.equal(a?.name,'shared-page');assert.equal(a,b);assert.equal(repo.peek(key),a);assert.equal(page,1);assert.equal(normal,0);
 await repo.getInfo({pubkey:key},new AbortController().signal,options);assert.equal(page,1);
 }finally{repo.dispose();}
});

test('profile identity and about share exactly one existing post-card surface, without a nested card or heading',()=>{
 const cache=new Map<string,UserPageState>();saveUserPage(cache,key,state([]));
 const html=renderToStaticMarkup(createElement(UserPage,{pubkey:key,cache,card:{},profileLookup:Object.assign(async()=>undefined,{peek:()=>({name:'name',displayName:'display',nip05:'user@example.com',about:'hello\nhttps://example.com/about'})})}));
 assert.equal((html.match(/class="post-card user-page__profile"/g)??[]).length,1);
 assert.match(html,/user-page__profile"><div class="user-info__row"/);assert.match(html,/user-page__about">hello/);
 assert.ok(html.indexOf('user-page__about')<html.indexOf('user-page__more'));assert.doesNotMatch(html,/自己紹介|<h[1-6]/);
 assert.match(html,/href="https:\/\/example.com\/about" target="_blank" rel="noopener noreferrer"/);
 const css=readFileSync(new URL('../src/styles/post-card.css',import.meta.url),'utf8');assert.match(css,/\.post-card \{[^}]*border: 1px solid var\(--color-card-border\)[^}]*background: var\(--color-card\)/);
});
