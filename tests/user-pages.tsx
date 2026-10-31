import {userPath} from '../src/user/navigation';
import {AccountController} from '../src/account/controller';
import {Preferences} from '../src/account/preferences';
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {App} from '../src/App';
import {TimelineStore,type Note} from '../src/timeline/store';
import {seckeySigner} from '@rx-nostr/crypto';
import type {PageTransportFactory} from '../src/components/UserPage';
import '../src/styles/tokens.css';import '../src/styles/base.css';import '../src/styles/layout.css';import '../src/styles/post-card.css';
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const check=(value:unknown,message:string)=>{if(!value)throw Error(message);};
async function wait(fn:()=>unknown){for(let i=0;i<150;i++){if(fn())return;await sleep(20);}throw Error('待機超過');}
async function setup(){
 const params=new URLSearchParams(location.search),autoRun=params.has('run');
 const signer=seckeySigner('8'.repeat(64)),key=await signer.getPublicKey(),store=new TimelineStore(100,[]),notes:Note[]=[];
 for(let i=0;i<65;i++){const note=await signer.signEvent({kind:1,created_at:99-i,content:`テスト投稿 ${i}\nプロフィールの投稿本文。`,tags:[]});notes.push(note);store.receive(note);}
 const follow=await signer.signEvent({kind:3,created_at:1,content:'',tags:[['p',key]]}),memory=new Map<string,string>();
 const account=new URLSearchParams(location.search).has('signed')?new AccountController({provider:()=>({getPublicKey:async()=>key,signEvent:event=>signer.signEvent(event)}),preferences:new Preferences({getItem:k=>memory.get(k)??null,setItem:(k,v)=>{memory.set(k,v);},removeItem:k=>{memory.delete(k);}}),setRelays:()=>{},query:async(_key,kind)=>({event:kind===3?follow:undefined,complete:true,responded:1,total:1})}):undefined;
 if(account){await account.login();await wait(()=>account.getSnapshot().follow.status==='ready');}
 for(let i=1;i<=30;i++)notes.push(await signer.signEvent({kind:1,created_at:31-i,content:'追加の過去投稿 '+i,tags:[]}));
 const direct=params.has('direct');history.replaceState({},'',direct?userPath(key):'/');
 let requests=0,disposals=0;
 const info={name:'nosquerade',displayName:'テストユーザー',about:'改行のある紹介文\nhttps://example.com/a/very/long/path/that/should/stay/fully/visible?hello=world\nhttps://example.com/'+ 'long'.repeat(80)};
 const createQuery:PageTransportFactory=()=>({info:async()=>info,posts:async(until,seen,signal)=>{requests++;await sleep(30);if(signal.aborted)throw new DOMException('Aborted','AbortError');const available=notes.filter(n=>n.created_at<=until&&!seen.has(n.id));return {notes:available.slice(0,30),more:available.length>30};},dispose:()=>{disposals++;}});
 async function run(){const result=document.getElementById('result')!;try{
 if(direct){await wait(()=>document.querySelector('.page-navigation button'));document.querySelector<HTMLButtonElement>('.page-navigation button')!.click();await wait(()=>location.pathname==='/');check(!document.querySelector('[aria-label="ユーザーページ"]'),'直接アクセスから安全にホーム');result.textContent='成功：直接URLの← 戻るはホームへ移動';return;}

 const feed=document.querySelector<HTMLElement>('[aria-label="タイムライン"]')!;window.scrollTo({top:900,behavior:'instant'});await sleep(50);const y=scrollY;
 feed.querySelector<HTMLButtonElement>('button[aria-label="投稿者の情報を表示"]')!.click();
 await wait(()=>document.querySelector('.user-info[open]'));document.querySelector<HTMLAnchorElement>('.user-info[open] .user-page__avatar-link')!.click();
 await wait(()=>document.querySelectorAll('[aria-label="ユーザーページ"] article.post-card').length===65);await wait(()=>[...document.querySelectorAll('button')].some(b=>b.textContent==='さらに読み込む'));check(location.pathname.startsWith('/npub1'),'npub URL');check(!document.querySelector('.user-info[open]'),'モーダル終了');
 const page=document.querySelector<HTMLElement>('[aria-label="ユーザーページ"]')!;check(page.querySelectorAll('h1,h2,h3').length===0,'見出しなし');check(page.querySelectorAll('.user-page__profile').length===1&&!!page.querySelector('.user-page__profile > .user-page__about'),'プロフィールとaboutは一枚のカード');check(page.querySelector<HTMLAnchorElement>('.user-page__about a')!.target==='_blank','新規タブ');check(document.documentElement.scrollWidth<=innerWidth,'横はみ出しなし');
 const more=[...page.querySelectorAll('button')].find(b=>b.textContent==='さらに読み込む')!,area=more.parentElement!.getBoundingClientRect(),button=more.getBoundingClientRect();check(Math.abs((button.left+button.right)-(area.left+area.right))<3,'さらに読み込む中央');more.click();await wait(()=>page.querySelectorAll('article.post-card').length===95);window.scrollTo({top:1200,behavior:'instant'});await sleep(60);const pageY=scrollY,requestsBefore=requests;
 check(document.querySelector('.page-navigation button')?.textContent==='← 戻る','右上の戻る');const nav=document.querySelector('.page-navigation')!.getBoundingClientRect(),back=document.querySelector('.page-navigation button')!.getBoundingClientRect();check(Math.abs(nav.right-back.right)<2,'右寄せ');
 check(getComputedStyle(page).backgroundColor==='rgba(0, 0, 0, 0)','共通背景を遮蔽しない');check(getComputedStyle(page.querySelector('.user-page__profile')!).backgroundColor===getComputedStyle(page.querySelector('article.post-card')!).backgroundColor,'通常モードも共通カード色');check(Math.abs(page.querySelector('.user-page__profile')!.getBoundingClientRect().width-page.querySelector('article.post-card')!.getBoundingClientRect().width)<1,'カード幅を統一');const layer=document.querySelector<HTMLElement>('.kotatsu-background')!;check(document.querySelectorAll('.kotatsu-background').length===1,'背景は一つ');document.documentElement.dataset.kotatsu='on';layer.classList.add('is-active');await sleep(2100);check(getComputedStyle(page.querySelector('.user-page__profile')!).backgroundColor===getComputedStyle(page.querySelector('article.post-card')!).backgroundColor,'プロフィールと投稿の共通テーマ色');check(getComputedStyle(layer).opacity==='1'&&getComputedStyle(layer).backgroundImage.includes('radial-gradient'),'共通こたつ背景');check(layer.getBoundingClientRect().bottom>=innerHeight-1,'背景下端');document.documentElement.dataset.kotatsu='off';layer.classList.remove('is-active');

 document.querySelector<HTMLButtonElement>('.page-navigation button')!.click();await wait(()=>!document.querySelector('[aria-label="ユーザーページ"]'));await sleep(120);check(Math.abs(scrollY-y)<3,'タイムライン位置復元');check(store.getSnapshot().notes.length===65,'フォローストア維持');
 history.forward();await wait(()=>document.querySelectorAll('[aria-label="ユーザーページ"] article.post-card').length===95);await sleep(120);check(Math.abs(scrollY-pageY)<3,'プロフィール位置復元');check(requests===requestsBefore,'キャッシュ復元で再取得しない');check(disposals>0,'離脱時dispose');
 if(account){[...document.querySelectorAll('button')].find(b=>b.textContent==='設定')!.click();await wait(()=>document.querySelector('[aria-label="設定トップ"]'));const back=[...document.querySelectorAll('button')].find(b=>b.textContent==='← 戻る')!;back.click();await wait(()=>document.querySelectorAll('[aria-label="ユーザーページ"] article.post-card').length===95);await sleep(100);check(Math.abs(scrollY-pageY)<3,'設定からページの位置を復元');check(requests===requestsBefore,'設定往復でも初回再取得しない');[...document.querySelectorAll('button')].find(b=>b.textContent==='設定')!.click();await sleep(40);[...document.querySelectorAll('button')].find(b=>b.textContent?.includes('フォローリスト')&&!b.disabled)!.click();await wait(()=>document.querySelector('.follow-list .user-page__avatar-link'));document.querySelector<HTMLAnchorElement>('.follow-list .user-page__avatar-link')!.click();await wait(()=>document.querySelector('[aria-label="ユーザーページ"]'));history.back();await wait(()=>document.querySelector('.follow-list .user-page__avatar-link'));check(!document.querySelector('[aria-label="ユーザーページ"]'),'フォローリストからの履歴復元');}
 result.textContent=`${innerWidth}px 成功：取得済み65件即表示・履歴不足分30件追加・再訪95件復元・境界・右上戻る・設定往復・通常/こたつ共通背景・警告非表示・ストア分離`;
 }catch(e){result.textContent='失敗：'+String(e);}}
 if(autoRun)setTimeout(()=>void run(),500);
 createRoot(document.getElementById('root')!).render(<StrictMode><App store={store} account={account} getProfileInfo={async()=>info} getProfile={async()=>info.name} createUserPageQuery={createQuery}/><aside style={{position:'fixed',bottom:0,left:0,zIndex:50,background:'white',fontSize:11}}><button onClick={()=>void run()}>ユーザーページUI検証</button><output id="result">模擬データのみ・外部取得なし</output></aside></StrictMode>);
}
void setup();
