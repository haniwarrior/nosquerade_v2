import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {AccountArea,AccountHeader} from '../src/components/AccountPanel';
import type {AccountController,AccountState} from '../src/account/controller';
import {TimelineStore,type Note} from '../src/timeline/store';
const key='a'.repeat(64);
const state=(logged=true):AccountState=>({pubkey:logged?key:undefined,busy:false,relays:[],source:'manual',follow:{status:'ready',keys:[]},server:{status:'idle'}});
function controller(snapshot:AccountState){return {subscribe:()=>()=>{},getSnapshot:()=>snapshot} as unknown as AccountController;}
const render=(panel:'home'|'settings'|'follows'|undefined,logged=true)=>renderToStaticMarkup(createElement(AccountArea,{controller:controller(state(logged)),panel,openPanel:()=>{},close:()=>{},connections:[]}));
test('header exposes settings and authentication only; timeline has no account npub',()=>{
  const html=renderToStaticMarkup(createElement(AccountHeader,{controller:controller(state()),openPanel:()=>{}}));
  assert.match(html,/>設定<\/button>/);assert.match(html,/>ログアウト<\/button>/);assert.doesNotMatch(html,/フォロー|リレー設定|npub/);
  assert.doesNotMatch(render(undefined),/npub1|ログイン中/);
});
test('settings home shows account and whole-row menu; guest menus disabled',()=>{
  const html=render('home');assert.match(html,/現在のアカウント/);assert.match(html,/npub1/);assert.match(html,/aria-label="設定メニュー"/);assert.match(html,/← 戻る/);
  const guest=render('home',false);assert.match(guest,/ログインすると/);assert.equal((guest.match(/disabled=""/g)??[]).length,2);assert.doesNotMatch(guest,/npub1/);
  assert.match(html,/>リレー設定<\/span>/);assert.match(html,/<section hidden="" class="account-panel" aria-label="リレー設定">/);
  assert.match(render('settings'),/<section class="account-panel" aria-label="リレー設定">/);
  assert.match(render('follows'),/<section class="account-panel" aria-label="フォローリスト">/);
});
test('settings pause buffers new events without changing visible timeline; resume preserves reading',()=>{
  const store=new TimelineStore(0,[]);
  const note=(id:string):Note=>({id:id.repeat(64),pubkey:key,kind:1,created_at:1,content:'text',tags:[],sig:'0'.repeat(128)});
  store.receive(note('1'));const visible=store.getSnapshot().notes;
  store.setAtTop(false);store.pause(true);store.receive(note('2'));
  assert.equal(store.getSnapshot().notes,visible);assert.equal(store.getSnapshot().pendingCount,1);
  store.pause(false);store.setAtTop(false);assert.equal(store.getSnapshot().notes,visible);
  store.setAtTop(true);assert.equal(store.getSnapshot().notes.length,2);
});
test('large relay editor paginates without truncation and keeps collapsed history inside settings',()=>{
  const snapshot=state();snapshot.relays=Array.from({length:40},(_,i)=>({url:`wss://r${i}.example`,read:true,write:false}));
  const html=renderToStaticMarkup(createElement(AccountArea,{controller:controller(snapshot),panel:'settings',openPanel:()=>{},close:()=>{},connections:[],reports:[{url:'wss://r0.example/',totalAuthors:10,parts:1,sent:0,confirmed:0,failedAuthors:10,waitingAuthors:0,error:'rate-limited: retained diagnostic'}]}));
  assert.match(html,/通信エラー履歴/);assert.match(html,/使用中の接続先（0件）/);assert.match(html,/次のリレー/);assert.doesNotMatch(html,/rate-limited: retained diagnostic/);assert.doesNotMatch(html,/最大8件|8件以下/);
  assert.equal((html.match(/type="url"/g)??[]).length,21);
});

test('image preferences stay on home while relay editor has its own return navigation',()=>{
 const composer={getSnapshot:()=>({replyFilter:{scope:'all',includeOwn:true},images:{server:'https://cdn.nostrcheck.me',quality:2},owner:key}),subscribe:()=>()=>{}} as unknown as import('../src/compose/controller').ComposerController;
 const home=renderToStaticMarkup(createElement(AccountArea,{controller:controller(state()),composer,panel:'home',openPanel:()=>{},close:()=>{},connections:[]}));
 assert.match(home,/aria-label="アップロード先"/);assert.match(home,/aria-label="画像縮小"/);assert.equal((home.match(/<option /g)??[]).length,7);
 const relay=renderToStaticMarkup(createElement(AccountArea,{controller:controller(state()),composer,panel:'settings',openPanel:()=>{},close:()=>{},connections:[]}));assert.doesNotMatch(relay,/aria-label="画像縮小"/);assert.match(relay,/← 設定へ戻る/);assert.match(relay,/>保存<\/button>/);
});
