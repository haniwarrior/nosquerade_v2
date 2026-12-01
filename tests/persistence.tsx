import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {seckeySigner} from '@rx-nostr/crypto';
import {App} from '../src/App';
import {TimelineStore,type Note} from '../src/timeline/store';
import {TimelineDatabase} from '../src/persistence/database';
import {TimelinePersistence} from '../src/persistence/controller';
import {packCache,type ScrollPosition} from '../src/persistence/data';
import {captureTimelinePosition} from '../src/persistence/scroll';
import {AccountController} from '../src/account/controller';
import {watchFollowTimeline} from '../src/timeline/follow';
import {Preferences} from '../src/account/preferences';
import {ComposerController} from '../src/compose/controller';
import {recordEventSource} from '../src/nostr/eventSource';
import '../src/styles/tokens.css';import '../src/styles/base.css';import '../src/styles/layout.css';import '../src/styles/post-card.css';
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms)),check=(v:unknown,message:string)=>{if(!v)throw Error(message);};
async function wait(fn:()=>unknown){for(let i=0;i<150;i++){if(fn())return;await sleep(20);}throw Error('待機超過');}
async function setup(){
 const signer=seckeySigner('1'.repeat(64)),other=seckeySigner('2'.repeat(64)),owner=await signer.getPublicKey(),author=await other.getPublicKey(),map=new Map<string,Note>();
 const parent=await signer.signEvent({kind:1,created_at:1,content:'返信・引用元（模擬）',tags:[]});map.set(parent.id,parent);
 const notes:Note[]=[];for(let i=0;i<45;i++){const n=await other.signEvent({kind:1,created_at:10+i,content:`永続化された投稿 ${i}\n本文はリレーから再取得せず復元。`,tags:i===30?[['e',parent.id,'wss://fixture.example','reply',owner]]:[]});recordEventSource(n,'wss://fixture.example');notes.push(n);map.set(n.id,n);}
 const follow=await signer.signEvent({kind:3,created_at:1,content:'',tags:[['p',author]]}),target=notes[30];
 const database=new TimelineDatabase(()=>indexedDB,500,'nosquerade-persistence-ui-test'),persistence=new TimelinePersistence(database),prefsMemory=new Map<string,string>(),prefs=new Preferences({getItem:k=>prefsMemory.get(k)??null,setItem:(k,v)=>{prefsMemory.set(k,v);},removeItem:k=>{prefsMemory.delete(k);}});
 if(!await database.read(owner,new AbortController().signal))await database.write(packCache(owner,follow,Date.now(),notes)!);
 const store=new TimelineStore(Math.floor(Date.now()/1000),[]);let release:((v:any)=>void)|undefined,lookups=0,posts:Note[]=[];
 const extension={getPublicKey:async()=>owner,signEvent:(base:any)=>signer.signEvent(base)};
 const account=new AccountController({preferences:prefs,provider:()=>extension,setRelays:()=>{},restoreTimeline:persistence.load,applyTimeline:c=>store.restore(c.notes,c.position),query:async()=>new Promise(r=>{release=r;})});
 let previous:string|undefined,authors='';const binding=watchFollowTimeline(account,(key,values)=>{if(previous!==key){previous=key;store.reset(false,key);}const next=JSON.stringify(values);if(next!==authors){authors=next;store.retainAuthors(values);}},key=>store.setReactionOwner(key));
 let position:ScrollPosition|undefined;persistence.bind(account,store,()=>position=captureTimelinePosition(position));window.addEventListener('scroll',persistence.schedule,{passive:true});
 const lookup=async(ref:{id?:string})=>{lookups++;const n=store.findEvent(ref.id!)??map.get(ref.id!);if(!n)throw Error('not found');return n;};
 const composer=new ComposerController(account,()=>extension,async event=>{posts.push(event);return {accepted:true,relays:[]};},{preferences:prefs,knownEvent:id=>map.get(id)});
 async function run(){const out=document.getElementById('result')!;try{
 await wait(()=>store.getSnapshot().notes.length===45&&!store.isRestoring()&&!!release);check(account.getSnapshot().follow.status==='loading','kind3応答を待たず表示');check(document.querySelectorAll('[aria-label="タイムライン"] .post-card').length===45,'復元カード描画');
 const n=store.getSnapshot().notes.find(n=>n.id===target.id)!;check(n,'対象キャッシュ');const before=JSON.stringify(n),opener=document.querySelector<HTMLButtonElement>(`[data-event-id="${n.id}"] [data-post-action="reply"]`)!;opener.click();await wait(()=>composer.getSnapshot().target?.mode==='reply');composer.setDraft('模擬返信');await composer.send();check(posts.at(-1)?.kind===1,'復元中Reply送信（模擬）');
 composer.setTarget({mode:'quote',event:n});composer.setDraft('模擬引用');await composer.send();await composer.repost(n,lookup);await composer.react(n,'❤️',lookup);composer.setDraft('模擬通常投稿');await composer.send();check(posts.map(n=>n.kind).join(',')==='1,1,6,7,1','kind3未応答でも全操作');check(posts.filter(n=>n.kind===1).every(n=>n.tags.some(t=>t[0]==='client')),'clientタグ維持');
 for(const mode of [false,true]){composer.setKotatsu(mode);await sleep(2200);const card=document.querySelector<HTMLElement>(`[data-event-id="${n.id}"]`)!;window.scrollTo({top:card.getBoundingClientRect().top+scrollY-80,behavior:'instant'});await sleep(80);const top=card.getBoundingClientRect().top,y=scrollY;card.querySelector<HTMLButtonElement>('.reply-badge')!.click();await wait(()=>document.querySelector('.post-modal[open] .post-card'));document.querySelector<HTMLButtonElement>('.post-modal__close')!.click();await wait(()=>!document.querySelector('.post-modal[open]'));check(Math.abs(scrollY-y)<1&&Math.abs(card.getBoundingClientRect().top-top)<1,'モーダル座標復元');check(document.documentElement.scrollWidth<=innerWidth,'横はみ出しなし');}
 await persistence.flush();check((await database.read(owner,new AbortController().signal) as any)?.position?.id,'スクロール保存');release?.({event:follow,complete:true,total:1,responded:1});await wait(()=>account.getSnapshot().follow.status==='ready');check(store.getSnapshot().notes.some(v=>v.id===n.id)&&JSON.stringify(n)===before,'バックグラウンド確定でも不変');out.textContent=`${innerWidth}px 成功：実IndexedDB・kind3待機中の45件表示/模擬操作・ON/OFF・モーダル座標・保存。リロードすると前回投稿付近へ復元（公開通信/署名なし、参照${lookups}回）`;
 }catch(e){out.textContent='失敗 '+String(e);}}
 createRoot(document.getElementById('root')!).render(<StrictMode><App store={store} account={account} composer={composer} getEvent={lookup} getQuote={lookup} getKnownEvent={id=>map.get(id)} getProfile={async()=>undefined} getProfileInfo={async()=>({name:'模擬プロフィール'})}/><aside style={{position:'fixed',bottom:0,left:0,zIndex:50,background:'white',fontSize:11,maxWidth:'100%'}}><button onClick={()=>void run()}>永続復元UI検証（模擬送信のみ）</button><button onClick={()=>{release?.({complete:false,total:1,responded:0});}}>kind3失敗を返す</button><output id="result">本番とは別のIndexedDB／実拡張・公開リレー不使用</output></aside></StrictMode>);
 await account.login();if(new URLSearchParams(location.search).get('run')==='1')void run();
 window.addEventListener('pagehide',()=>{persistence.suspend();composer.suspend();account.suspend();binding.unsubscribe();});
}void setup();
