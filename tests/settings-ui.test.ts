import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {AccountArea,AccountHeader,AccountHomeLogin} from '../src/components/AccountPanel';
import type {AccountController,AccountState} from '../src/account/controller';
import {TimelineStore,type Note} from '../src/timeline/store';
const key='a'.repeat(64);
const state=(logged=true):AccountState=>({pubkey:logged?key:undefined,busy:false,relays:[],source:'manual',follow:{status:'ready',keys:[]},server:{status:'idle'}});
function controller(snapshot:AccountState){return {subscribe:()=>()=>{},getSnapshot:()=>snapshot} as unknown as AccountController;}
const render=(panel:'home'|'settings'|'follows'|'mutes'|undefined,logged=true)=>renderToStaticMarkup(createElement(AccountArea,{controller:controller(state(logged)),panel,openPanel:()=>{},close:()=>{},connections:[]}));
test('header exposes only the accessible settings icon; timeline has no account npub',()=>{
  const html=renderToStaticMarkup(createElement(AccountHeader,{controller:controller(state()),openPanel:()=>{}}));
  assert.match(html,/aria-label="設定"[^>]*>⚙️<\/button>/);assert.doesNotMatch(html,/ログイン|ログアウト/);assert.doesNotMatch(html,/フォロー|リレー設定|npub/);
  assert.doesNotMatch(render(undefined),/npub1|ログイン中/);
});
test('settings home shows account and whole-row menu; guest menus disabled',()=>{
  const html=render('home');assert.match(html,/account-profile/);assert.doesNotMatch(html,/現在のアカウント/);assert.match(html,/npub1/);assert.match(html,/aria-label="設定メニュー"/);assert.match(html,/← 戻る/);
  const guest=render('home',false);assert.match(guest,/ログインすると/);assert.equal((guest.match(/disabled=""/g)??[]).length,4);assert.doesNotMatch(guest,/npub1/);
  assert.match(html,/>リレー設定<\/span>.*>フォローリスト<\/span>.*>ミュートリスト<\/span>.*>ブックマークリスト<\/span>/);  assert.match(html,/>リレー設定<\/span>/);assert.match(html,/<section hidden="" class="account-panel" aria-label="リレー設定">/);
  assert.match(render('settings'),/<section class="account-panel" aria-label="リレー設定">/);
  assert.match(render('mutes'),/<section class="account-panel" aria-label="ミュートリスト">/);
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
 const composer={getSnapshot:()=>({replyFilter:{scope:'all',includeOwn:true},mentionFilter:{scope:'all',includeOwn:true},images:{server:'https://cdn.nostrcheck.me',quality:2},owner:key}),subscribe:()=>()=>{}} as unknown as import('../src/compose/controller').ComposerController;
 const home=renderToStaticMarkup(createElement(AccountArea,{controller:controller(state()),composer,panel:'home',openPanel:()=>{},close:()=>{},connections:[]}));
 assert.match(home,/aria-label="アップロード先"/);assert.match(home,/aria-label="画像縮小"/);assert.equal((home.match(/<option /g)??[]).length,11);
 const relay=renderToStaticMarkup(createElement(AccountArea,{controller:controller(state()),composer,panel:'settings',openPanel:()=>{},close:()=>{},connections:[]}));assert.doesNotMatch(relay,/aria-label="画像縮小"/);assert.match(relay,/← 設定へ戻る/);assert.match(relay,/>保存<\/button>/);
});

for(const logged of [false,true])test(`auth entry placement ${logged?'logged in':'guest'}`,()=>{
 const snapshot=state(logged),c=controller(snapshot),header=renderToStaticMarkup(createElement(AccountHeader,{controller:c,openPanel:()=>{}})),login=renderToStaticMarkup(createElement(AccountHomeLogin,{controller:c}));
 assert.match(header,/aria-label="設定"/);assert.equal((header.match(/<button/g)??[]).length,1);
 if(logged){assert.equal(login,'');const home=render('home');assert.match(home,/>ログアウト<\/button><\/div><\/section>/);assert.doesNotMatch(render('settings'),/ログアウト/);assert.doesNotMatch(render('follows'),/ログアウト/);}
 else {assert.match(login,/>NIP-07でログイン<\/button>/);assert.match(login,/>NossKeyでログイン<\/button>/);assert.equal((login.match(/<button/g)??[]).length,2);assert.doesNotMatch(login,/disabled/);assert.doesNotMatch(render('home',false),/ログアウト/);}
});
test('home login retains busy disabling, exact label, status and existing cancel action',()=>{
 const snapshot=state(false);snapshot.busy=true;const html=renderToStaticMarkup(createElement(AccountHomeLogin,{controller:controller(snapshot)}));assert.match(html,/aria-busy="true"/);assert.match(html,/disabled=""[^>]*>NIP-07でログイン/);assert.match(html,/role="status">NIP-07で確認中…/);assert.match(html,/>中止<\/button>/);
});

test('NossKey busy method and NO_KEY link are exposed without changing settings header',()=>{const snapshot=state(false);snapshot.busy=true;snapshot.pendingMethod='nosskey';const html=renderToStaticMarkup(createElement(AccountHomeLogin,{controller:controller(snapshot)}));assert.equal((html.match(/disabled=""/g)??[]).length,2);assert.match(html,/NossKeyで確認中/);snapshot.busy=false;snapshot.error='No key';snapshot.showNosskeyLink=true;const area=renderToStaticMarkup(createElement(AccountArea,{controller:controller(snapshot),panel:undefined,openPanel:()=>{},close:()=>{},connections:[]}));assert.match(area,/href="https:\/\/nosskey.app" target="_blank" rel="noopener noreferrer"/);});

test('settings groups retain controls, place every item in order with exactly three separators',()=>{
 const composer={getSnapshot:()=>({replyFilter:{scope:'all',includeOwn:true},mentionFilter:{scope:'all',includeOwn:true},images:{server:'https://cdn.nostrcheck.me',quality:2},owner:key,emptyRepostContent:true,defaultReaction:'🌱'}),subscribe:()=>()=>{}} as unknown as import('../src/compose/controller').ComposerController;
 const html=renderToStaticMarkup(createElement(AccountArea,{controller:controller(state()),composer,panel:'home',openPanel:()=>{},close:()=>{},connections:[]})).split('</section>')[0];
 const labels=['account-profile','リレー設定','フォローリスト','こたつをつける','闇鍋にする','投稿にクライアント名を付ける','kind:6のcontentを空にする','リポストと同時にブロードキャストする','デフォルトのリアクション','返信の表示範囲','メンションの表示範囲','kind:1111で返信','メディアアップロード','ログアウト'];let position=-1;for(const label of labels){const next=html.indexOf(label);assert.ok(next>position,label);position=next;}
 assert.equal((html.match(/<hr/g)??[]).length,3);assert.equal((html.match(/role="switch"/g)??[]).length,6);assert.match(html,/role="switch" aria-labelledby="yaminabe-label" aria-checked="false"/);assert.match(html,/role="switch" aria-labelledby="empty-repost-content-label" aria-checked="true"/);assert.match(html,/自分宛ての返信をすべて表示/);assert.match(html,/🌱/);assert.match(html,/aria-label="画像縮小"/);
});
test('current profile shares avatar and two identity rows, custom emoji and fallbacks; NIP05 hidden',()=>{
 const info={displayName:'表示 :cat:',name:'name',nip05:'test@example.com',picture:'https://example.com/avatar.png',emojis:[['cat','https://example.com/cat.png']] as [string,string][]};
 const profileLookup=Object.assign(async()=>info,{peek:()=>info});
 const html=renderToStaticMarkup(createElement(AccountArea,{controller:controller(state()),panel:'home',openPanel:()=>{},close:()=>{},connections:[],profileLookup}));
 assert.match(html,/<div class="user-info__row account-profile"/);assert.match(html,/<a class="user-page__avatar-link"[^>]*><span class="user-info__avatar"/);assert.doesNotMatch(html,/<a[^>]*>[^<]*<div class="user-info__names"|user-info__names[^>]*><a/);assert.match(html,/avatar.png/);assert.match(html,/user-info__displayname/);assert.match(html,/@name/);assert.match(html,/cat.png/);assert.doesNotMatch(html,/test@example.com|user-info__nip05/);assert.match(render('home'),/デフォルトユーザーアイコン/);
});
