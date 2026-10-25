import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {bech32} from '@scure/base';
import {App} from '../src/App';
import {TimelineStore,type Note} from '../src/timeline/store';
import '../src/styles/tokens.css';import '../src/styles/base.css';import '../src/styles/layout.css';import '../src/styles/post-card.css';
const store=new TimelineStore(0,[]),pubkey='a'.repeat(64),npub='nostr:'+bech32.encode('npub',bech32.toWords(new Uint8Array(32).fill(170)));
store.receive({id:'b'.repeat(64),pubkey,kind:1,created_at:1,content:'フォーカス復元を検証\n'+npub,tags:[],sig:'c'.repeat(128)}as Note);
const root=createRoot(document.getElementById('root')!);root.render(<StrictMode><App store={store} getProfileInfo={async()=>({name:'sample',displayName:'表示名'})}/></StrictMode>);
function probe(){requestAnimationFrame(()=>{const el=document.activeElement as HTMLElement,s=getComputedStyle(el);document.getElementById('focus-probe')!.textContent=`focus=${el.getAttribute('aria-label')??el.textContent?.slice(0,20)} / focus-visible=${el.matches(':focus-visible')} / outline=${s.outlineStyle}:${s.outlineWidth} / suppressed=${el.dataset.userFocus??'none'} / user=${!!document.querySelector('.user-info[open]')}`;});}
for(const type of ['focusin','focusout','click','keydown','pointerdown'])document.addEventListener(type,probe,true);
if(import.meta.hot)import.meta.hot.dispose(()=>{root.unmount();for(const type of ['focusin','focusout','click','keydown','pointerdown'])document.removeEventListener(type,probe,true);});
const wait=async(fn:()=>unknown)=>{for(let i=0;i<250;i++){if(fn())return;await new Promise(r=>setTimeout(r,20));}throw Error('wait timeout');};
async function test(){
 const result=document.createElement('output');result.id='focus-result';result.style.cssText='position:fixed;bottom:24px;left:0;background:white;z-index:40;font-size:12px';document.body.append(result);
 const check=(v:unknown,label:string)=>{if(!v)throw Error(label);};
 try{
  await wait(()=>document.querySelector('.mention-badge'));
  for(const selector of ['[data-post-action="reaction"]','.mention-badge'])for(const background of [false,true]){
   const opener=document.querySelector<HTMLButtonElement>(selector)!;opener.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));opener.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));await wait(()=>document.querySelector('.user-info[open]'));
   const dialog=document.querySelector<HTMLDialogElement>('.user-info[open]')!;check(getComputedStyle(dialog.querySelector('button')!).outlineStyle==='none','initial pointer close ring suppressed');
   if(background){const rect=dialog.getBoundingClientRect();dialog.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));dialog.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:rect.left-1,clientY:rect.top-1}));}
   else{const close=dialog.querySelector<HTMLButtonElement>('.user-info__close')!;close.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));close.click();}
   await wait(()=>!document.querySelector('.user-info[open]'));check(document.activeElement===opener,'focus restored');check(getComputedStyle(opener).outlineStyle==='none','pointer ring suppressed');
   opener.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true}));check(!opener.dataset.userFocus,'keyboard clears suppression');
  }
  const opener=document.querySelector<HTMLButtonElement>('[data-post-action="reaction"]')!;opener.click();await wait(()=>document.querySelector('.user-info[open]'));const dialog=document.querySelector<HTMLDialogElement>('.user-info[open]')!;
  dialog.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));dialog.dispatchEvent(new Event('cancel',{cancelable:true}));await wait(()=>!document.querySelector('.user-info[open]'));check(document.activeElement===opener&&!opener.dataset.userFocus,'keyboard restore');check(getComputedStyle(opener).outlineStyle==='solid','keyboard ring retained');
  result.textContent=`${innerWidth}×${Math.round(visualViewport?.height??innerHeight)} UI検証成功：🎭/Mention ×/背景・フォーカス維持・pointer枠なし・Tabで解除・Escape復元と枠`;
 }catch(error){result.textContent='UI検証失敗：'+String(error);}
}
if(new URLSearchParams(location.search).has('run'))void test();
