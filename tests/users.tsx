import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {bech32} from '@scure/base';
import {seckeySigner} from '@rx-nostr/crypto';
import {App} from '../src/App';
import {TimelineStore,type Note} from '../src/timeline/store';
import {EventRepository} from '../src/nostr/repository';
import {ProfileRepository} from '../src/profile/repository';
import {profileInfo} from '../src/profile/data';
import '../src/styles/tokens.css';import '../src/styles/base.css';import '../src/styles/layout.css';import '../src/styles/post-card.css';
const key=(n:number)=>n.toString(16).padStart(64,'0'),npub=(key:string)=>'nostr:'+bech32.encode('npub',bech32.toWords(Uint8Array.from(key.match(/../g)!.map(v=>parseInt(v,16)))));
const bytes=(key:string)=>Uint8Array.from(key.match(/../g)!.map(v=>parseInt(v,16)));
const signer=seckeySigner('4'.repeat(64)),store=new TimelineStore(0,[]),targets=new Map<string,Note>();
const check=(v:unknown,label:string)=>{if(!v)throw Error(label);},wait=async(fn:()=>unknown,label='wait')=>{for(let i=0;i<500;i++){if(fn())return;await new Promise(r=>setTimeout(r,20));}throw Error(label);},frame=()=>new Promise(r=>requestAnimationFrame(r));
let requests=0,active=0,peak=0,cancelKey='';const calls=new Map<string,number>(),signals=new Map<string,AbortSignal>();
const longName='非常に長いusername🙂'.repeat(25),longDisplay='表示名が長くても1行のままです'.repeat(25);
const profiles=new ProfileRepository(async(ref,signal)=>{
 calls.set(ref.pubkey,(calls.get(ref.pubkey)??0)+1);signals.set(ref.pubkey,signal);active++;peak=Math.max(peak,active);
 try{
  await new Promise<void>((resolve,reject)=>{const timer=setTimeout(resolve,ref.pubkey===cancelKey?60000:80);signal.addEventListener('abort',()=>{clearTimeout(timer);reject(new DOMException('Aborted','AbortError'));},{once:true});});
  if(ref.pubkey===key(3))throw Error('offline');
  const data=ref.pubkey===key(1)?{username:'body-priority',name:longName,display_name:longDisplay,picture:location.origin+'/tests/assets/media-portrait.svg'}:ref.pubkey===key(2)?{name:'name two',displayName:'display alias two'}:ref.pubkey===key(5)?{name:'<b>名前</b>',display_name:'**plain text**',picture:location.origin+'/tests/assets/missing.png'}:{name:'user '+ref.pubkey.slice(-3)};
  return profileInfo({kind:0,content:JSON.stringify(data)}as Note);
 }finally{active--;}
});
const events=new EventRepository(store.findEvent,async ref=>{requests++;return targets.get(ref.id!)!;});
const user=()=>document.querySelector<HTMLDialogElement>('.user-info[open]')!,detail=()=>document.querySelector<HTMLDialogElement>('.post-modal[open]')!;
const close=async()=>{user().querySelector<HTMLButtonElement>('.user-info__close')!.click();await wait(()=>!user());};
async function setup(){
 const pubkey=await signer.getPublicKey(),sign=(content:string,tags:string[][]=[],kind=1,time=100)=>signer.signEvent({kind,content,tags,created_at:time});
 const root=await seckeySigner('1'.repeat(64)).signEvent({kind:1,content:'履歴の元投稿',tags:[],created_at:1});targets.set(root.id,root);
 const parent=await sign(npub(key(1))+'\n'+'詳細の本文をスクロール\n'.repeat(150)+location.origin+'/tests/assets/media-landscape.svg',[['e',root.id,'','reply']],1,2);targets.set(parent.id,parent);
 const p5='nostr:'+bech32.encode('nprofile',bech32.toWords(Uint8Array.from([0,32,...bytes(key(5))])));
 const mixed=await sign('#[1] '+npub(key(1))+' '+p5+' '+npub(key(3))+' '+npub(key(2)),[['p',key(4)],['p',key(2)]],1,120);
 const quote=await sign('Quoteの外側',[['q',root.id]],1,119),repost=await sign(JSON.stringify(root),[['e',root.id]],6,118);
 const reply=await sign('詳細からユーザー表示',[['e',parent.id,'','reply']],1,117);
 const many=await sign(Array.from({length:100},(_,i)=>npub(key(20+i))).join('\n'),[],1,116);
 const cancelSigner=seckeySigner('9'.repeat(64));cancelKey=await cancelSigner.getPublicKey();const cancelNote=await cancelSigner.signEvent({kind:1,content:'作者のみの未取得プロフィール',tags:[],created_at:115});
 [mixed,quote,repost,reply,many,cancelNote].forEach(store.receive);
 const article=(n:Note)=>document.querySelector<HTMLElement>(`section [data-event-id="${n.id}"]`)!;
 async function open(button:HTMLButtonElement){button.scrollIntoView({block:'center'});await frame();const y=window.scrollY;button.click();await wait(()=>user());check(user().contains(document.activeElement),'focus in dialog');return y;}
 async function test(){const result=document.getElementById('result')!;result.textContent='検証中';try{
  const trigger=article(mixed).querySelector<HTMLButtonElement>('.mention-badge')!,y=await open(trigger);
  check(user().querySelector('h2')?.textContent==='宛先','explicit mention title');const title=user().querySelector('h2')!.getBoundingClientRect(),titleClose=user().querySelector('button')!.getBoundingClientRect(),modal=user().getBoundingClientRect();check(Math.abs((title.left+title.right)-(modal.left+modal.right))<2&&Math.abs((title.top+title.bottom)-(titleClose.top+titleClose.bottom))<2,'centered title and close row');const rows=[...user().querySelectorAll<HTMLElement>('.user-info__row')];check(rows.map(r=>r.dataset.pubkey).join(',')===[key(2),key(1),key(5),key(3)].join(','),'mixed mention order/dedup/no notification');
  await wait(()=>rows[1].querySelector('.user-info__username')?.textContent===longName&&rows[0].querySelector('.user-info__username')?.textContent==='name two'&&rows[2].querySelector('.user-info__username')?.textContent==='<b>名前</b>','canonical names');check(rows[1].querySelector('.user-info__displayname')?.textContent===longDisplay,'separate full display name');check(rows[0].querySelector('.user-info__username')?.textContent==='name two','name field');
  for(const name of rows[1].querySelectorAll<HTMLElement>('.user-info__name')){const s=getComputedStyle(name);check(s.whiteSpace==='nowrap'&&s.textOverflow==='ellipsis'&&name.scrollWidth>name.clientWidth,'single-line ellipsis');check(name.getBoundingClientRect().height<30,'one name line');}
  const avatar=rows[1].querySelector<HTMLElement>('.user-info__avatar')!;check(avatar.getBoundingClientRect().width===52&&avatar.getBoundingClientRect().height===52,'fixed avatar');check(getComputedStyle(avatar).borderRadius==='50%','round avatar');
  await wait(()=>rows[2].querySelector('svg'),'failed picture fallback');check(rows[0].querySelector('svg'),'missing picture fallback');check(!rows[2].querySelector('b'),'name remains text');await wait(()=>calls.has(key(3)));check(rows[3].textContent?.includes('npub')&&!rows[3].querySelector('.user-info__displayname'),'failure fallback');
  rows[0].click();check(!!user(),'inside does not close');check(user().scrollWidth<=user().clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1,'no horizontal overflow');const before=calls.get(key(1));await close();check(Math.abs(window.scrollY-y)<2&&document.activeElement===trigger,'timeline focus/position restored');
  await open(trigger);await wait(()=>user().querySelectorAll('.user-info__username')[1].textContent===longName);check(calls.get(key(1))===before,'same cached metadata');await close();
  for(const n of [mixed,quote,repost]){const controls=[...article(n).querySelectorAll<HTMLElement>('[data-post-action]')];check(controls.slice(0,4).every(c=>c.tagName==='SPAN')&&controls[4].tagName==='BUTTON','only author button');for(const c of controls.slice(0,4))c.click();check(!user()&&!detail(),'other four inert');await open(controls[4]as HTMLButtonElement);check(user().querySelector('h2')?.textContent==='投稿者','explicit author title');check(user().querySelectorAll('.user-info__row').length===1&&user().querySelector<HTMLElement>('.user-info__row')?.dataset.pubkey===pubkey,'outer author only');await close();check(!article(n).querySelector('.quote-card .post-card__footer'),'no inner footer');}
  await open(article(many).querySelector<HTMLButtonElement>('.mention-badge')!);check(user().querySelector('h2')?.textContent==='宛先','explicit multiple mention title');check(user().querySelectorAll('.user-info__row').length===100,'all mentions retained beyond body budget');await frame();check((calls.get(key(119))??0)===0,'offscreen profiles not requested');const list=user().querySelector<HTMLElement>('.user-info__list')!,header=user().querySelector<HTMLElement>('.user-info__header')!,h=header.getBoundingClientRect().top;list.scrollTop=list.scrollHeight;await wait(()=>calls.has(key(119)),'scroll resolves last visible users');check(header.getBoundingClientRect().top===h&&list.scrollTop>0&&user().scrollTop===0,'only list scrolls');check(peak===1,'shared serial query');await close();
  await open(article(cancelNote).querySelector<HTMLButtonElement>('[data-post-action="reaction"]')!);await wait(()=>signals.has(cancelKey),'author lookup starts');await close();await wait(()=>signals.get(cancelKey)?.aborted,'closing cancels last consumer');
  article(reply).scrollIntoView();const ty=window.scrollY;article(reply).querySelector<HTMLButtonElement>('.reply-badge')!.click();await wait(()=>detail()?.querySelector('.mention-badge'));const body=detail().querySelector<HTMLElement>('.post-card__content')!;body.scrollTop=body.scrollHeight;await frame();const sy=body.scrollTop,top=detail().querySelector<HTMLElement>('.post-top')!.getBoundingClientRect().top;
  detail().querySelector<HTMLButtonElement>('.mention-badge')!.click();await wait(()=>user());check(document.querySelectorAll('dialog[open]').length===2&&user().matches(':modal')&&detail().matches(':modal'),'native dialog stacking');user().dispatchEvent(new Event('cancel',{cancelable:true}));await wait(()=>!user());check(!!detail()&&Math.abs(body.scrollTop-sy)<1&&detail().querySelector<HTMLElement>('.post-top')!.getBoundingClientRect().top===top,'detail preserved');
  detail().querySelector<HTMLButtonElement>('[data-post-action="reaction"]')!.click();await wait(()=>user());check(user().querySelector<HTMLElement>('.user-info__row')?.dataset.pubkey===pubkey,'detail author');const r=user().getBoundingClientRect();user().dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.left-1,clientY:r.top-1}));await wait(()=>!user());check(!!detail(),'background closes user only');
  detail().querySelector<HTMLButtonElement>('button.post-url--media')!.click();await wait(()=>document.querySelector('.media-modal[open] img'));const media=document.querySelector<HTMLDialogElement>('.media-modal[open]')!;media.dispatchEvent(new Event('cancel',{cancelable:true}));await wait(()=>!document.querySelector('.media-modal[open]'));check(!!detail()&&Math.abs(body.scrollTop-sy)<1,'media and users coexist');
  detail().querySelector<HTMLButtonElement>('.reply-badge')!.click();await wait(()=>detail().querySelector(`[data-event-id="${root.id}"]`));detail().querySelector<HTMLButtonElement>('.post-modal__back')!.click();await wait(()=>detail().querySelector(`[data-event-id="${parent.id}"]`));await frame();check(Math.abs(detail().querySelector<HTMLElement>('.post-card__content')!.scrollTop-sy)<1,'history retains scroll');detail().querySelector<HTMLButtonElement>('.post-modal__close')!.click();await wait(()=>!detail());check(Math.abs(window.scrollY-ty)<2,'detail timeline restored');
  result.textContent=`${innerWidth}×${Math.round(visualViewport?.height??innerHeight)} UI検証成功：Mention順序/重複/通知除外・独立名/長文ellipsis・丸型固定アイコン/失敗代替・取得失敗/キャッシュ/単一取得/表示行のみ/中止・作者/他4非操作・一覧のみスクロール・詳細重なり/位置/フォーカス/履歴・メディア共存`;
  if(new URLSearchParams(location.search).has('inspect')){article(reply).querySelector<HTMLButtonElement>('.reply-badge')!.click();await wait(()=>detail()?.querySelector('.mention-badge'));detail().querySelector<HTMLButtonElement>('.mention-badge')!.click();}
 }catch(error){result.textContent='UI検証失敗：'+String(error);}}
 const ui=createRoot(document.getElementById('root')!);ui.render(<StrictMode><App store={store} getEvent={events.get} getQuote={events.getPreview} getProfile={profiles.get} getProfileInfo={profiles.getInfo}/><aside style={{position:'fixed',bottom:0,left:0,right:0,zIndex:30,background:'white',fontSize:11}}><button onClick={()=>void test()}>ユーザーUI自動検証</button><span id="result">模擬kind:0・Nostr通信なし・ローカルアイコン</span></aside></StrictMode>);
 if(new URLSearchParams(location.search).has('run'))setTimeout(()=>void test(),500);
 if(import.meta.hot)import.meta.hot.dispose(()=>{ui.unmount();events.dispose();profiles.dispose();});
}
void setup();
