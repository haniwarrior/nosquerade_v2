import {StrictMode} from 'react';import {createRoot} from 'react-dom/client';
import {seckeySigner} from '@rx-nostr/crypto';import {App} from '../src/App';import {ComposerController} from '../src/compose/controller';import {TimelineStore} from '../src/timeline/store';import type {AccountState} from '../src/account/controller';
import '../src/styles/tokens.css';import '../src/styles/base.css';import '../src/styles/layout.css';import '../src/styles/post-card.css';
const wait=async(fn:()=>unknown,label='wait')=>{for(let i=0;i<300;i++){if(fn())return;await new Promise(r=>setTimeout(r,20));}throw Error(label);};const check=(v:unknown,s:string)=>{if(!v)throw Error(s);};const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
async function setup(){
 const signer=seckeySigner('8'.repeat(64)),key=await signer.getPublicKey(),store=new TimelineStore(0,[]);let sends=0,accepted=true;
 const state:AccountState={pubkey:key,busy:false,relays:[{url:'wss://test.invalid',read:true,write:true}],source:'manual',follow:{status:'ready',keys:[]},server:{status:'idle'}};
 const extension={getPublicKey:async()=>key,signEvent:signer.signEvent};const composer=new ComposerController({getSnapshot:()=>state,subscribe:()=>()=>{}},()=>extension,async()=>{sends++;await new Promise(r=>setTimeout(r,60));return {accepted,relays:[]};});
 for(let i=0;i<30;i++)store.receive(await signer.signEvent({kind:1,content:'投稿UIのスクロール確認 '+i,tags:[],created_at:100+i}));
 const overlay=()=>document.querySelector<HTMLDialogElement>('.compose-modal[open]'),floating=()=>document.querySelector<HTMLButtonElement>('.compose-floating')!,top=()=>document.querySelector<HTMLTextAreaElement>('main .composer__input')!;
 const pointerClick=(e:HTMLElement)=>{e.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));e.click();};
 async function test(){const result=document.getElementById('result')!;try{
 window.scrollTo(0,0);await frame();check(getComputedStyle(floating()).opacity==='0'&&floating().disabled&&floating().tabIndex===-1,'top invisible/inert');
 const rect=top().closest('.composer')!.parentElement!.getBoundingClientRect(),edge=document.querySelector('header')!.getBoundingClientRect().bottom;
 window.scrollTo(0,rect.top-edge+rect.height/2);await frame();check(Math.abs(Number(getComputedStyle(floating()).opacity)-.5)<.06,'half progress');
 composer.setDraft('共有下書き\n2行');window.scrollTo(0,500);await frame();check(Number(getComputedStyle(floating()).opacity)===1&&!floating().disabled,'full progress');const y=scrollY;
 pointerClick(floating());await wait(()=>overlay());check(overlay()!.querySelector<HTMLTextAreaElement>('textarea')!.value==='共有下書き\n2行','shared draft');check(getComputedStyle(overlay()!.querySelector('button')!).outlineStyle==='none','pointer initial focus no ring');
 check(overlay()!.querySelector('input[type=file]')?.hasAttribute('multiple'),'multiple image input');const r=overlay()!.getBoundingClientRect();check(r.left>=15&&r.right<=innerWidth-15&&r.top>=0&&r.bottom<=innerHeight,'overlay fits');
 const close=overlay()!.querySelector<HTMLButtonElement>('.compose-modal__header button')!;pointerClick(close);await wait(()=>!overlay());await frame();check(Math.abs(scrollY-y)<2&&document.activeElement===floating(),'close restores focus/scroll');check(composer.getSnapshot().draft==='共有下書き\n2行','close keeps draft');
 pointerClick(floating());await wait(()=>overlay());accepted=false;pointerClick(overlay()!.querySelector<HTMLButtonElement>('[type=submit]')!);await wait(()=>!composer.getSnapshot().busy&&composer.getSnapshot().error);check(!!overlay()&&composer.getSnapshot().draft!=='','failure preserves overlay/draft');
 accepted=true;pointerClick(overlay()!.querySelector<HTMLButtonElement>('[type=submit]')!);await wait(()=>!overlay());await frame();check(composer.getSnapshot().draft===''&&sends===2&&!composer.getSnapshot().error,'success silent/closes/clears');
 pointerClick(floating());await wait(()=>overlay());overlay()!.dispatchEvent(new Event('cancel',{cancelable:true}));await wait(()=>!overlay());await frame();check(Math.abs(scrollY-y)<2,'Escape restores scroll');
 pointerClick(floating());await wait(()=>overlay());overlay()!.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:0,clientY:0}));await wait(()=>!overlay());await frame();check(Math.abs(scrollY-y)<2,'backdrop restores scroll');
 window.scrollTo(0,0);await frame();check(floating().disabled&&Number(getComputedStyle(floating()).opacity)===0,'reverse fades');check(document.documentElement.scrollWidth<=innerWidth,'no page overflow');check(top().scrollWidth<=top().clientWidth,'textarea fits');
 result.textContent=`${innerWidth}×${innerHeight} 投稿UI検証成功：連続opacity・透明時非操作・共有下書き・失敗保持/成功終了・×/Escape/背景・フォーカス/スクロール復元・横はみ出しなし（外部送信なし）`;
 }catch(e){result.textContent='投稿UI検証失敗：'+String(e);}}
 const root=createRoot(document.getElementById('root')!);root.render(<StrictMode><App store={store} composer={composer}/><aside style={{position:'fixed',bottom:0,left:0,right:60,zIndex:30,background:'white',fontSize:11}}><button onClick={()=>void test()}>投稿UI自動検証</button><span id="result">外部通信・実投稿なし</span></aside></StrictMode>);if(location.search.includes('run'))setTimeout(()=>void test(),500);if(import.meta.hot)import.meta.hot.dispose(()=>{root.unmount();composer.dispose();});
}
void setup();
