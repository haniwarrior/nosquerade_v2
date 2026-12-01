import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {seckeySigner} from '@rx-nostr/crypto';
import {App} from '../src/App';
import {TimelineStore,type Note} from '../src/timeline/store';
import {EventRepository,LookupError} from '../src/nostr/repository';
import '../src/styles/tokens.css';import '../src/styles/base.css';import '../src/styles/layout.css';import '../src/styles/post-card.css';
const signer=seckeySigner('1'.repeat(64)),store=new TimelineStore(0,[]),targets=new Map<string,Note>();let requests=0;
const events=new EventRepository(store.findEvent,async ref=>{requests++;const note=targets.get(ref.id!);if(!note)throw new LookupError('not-found');return note;});
const image=location.origin+'/tests/assets/media-portrait.svg?original=1#portrait',landscape=location.origin+'/tests/assets/media-landscape.svg',video=location.origin+'/tests/assets/media-video.mp4?original=1';
const portraitVideo=location.origin+'/tests/assets/media-video-portrait.mp4';
const missingImage=location.origin+'/tests/assets/missing.png',missingVideo=location.origin+'/tests/assets/missing.mp4';
const wait=async(fn:()=>unknown,label='wait')=>{for(let i=0;i<500;i++){if(fn())return;await new Promise(r=>setTimeout(r,20));}throw Error(label);};
const check=(v:unknown,label:string)=>{if(!v)throw Error(label);};
const frame=()=>new Promise(r=>requestAnimationFrame(r));
const modal=()=>document.querySelector<HTMLDialogElement>('.media-modal[open]')!;
const detail=()=>document.querySelector<HTMLDialogElement>('.post-modal[open]')!;
const close=async()=>{modal().dispatchEvent(new MouseEvent('click',{bubbles:true}));await wait(()=>!modal(),'media closed');};
const cancel=async()=>{modal().dispatchEvent(new Event('cancel',{cancelable:true}));await wait(()=>!modal(),'media cancel closed');};
const buttons=(element:Element)=>[...element.querySelectorAll<HTMLButtonElement>('button.post-url--media')];
const fit=(element:Element)=>{const r=element.getBoundingClientRect();check(r.left>=23&&r.top>=23&&r.right<=innerWidth-23&&r.bottom<=(visualViewport?.height??innerHeight)-23,'media margins and bounds');check(modal().scrollHeight<=modal().clientHeight+1&&modal().scrollWidth<=modal().clientWidth+1,'no modal scroll');};
async function setup(){
 const sign=(content:string,tags:string[][]=[],kind=1,time=100)=>signer.signEvent({kind,created_at:time,content,tags});
 const root=await sign('戻る履歴の元投稿\n'+landscape,[],1,1);targets.set(root.id,root);
 const parent=await sign('詳細の長文\n'+'行をスクロールします。\n'.repeat(150)+image+'\n'+video,[['e',root.id,'','reply']],1,2);targets.set(parent.id,parent);
 const source=await sign(image+'\n'+video,[],1,3);targets.set(source.id,source);
 const plain=await sign('画像と動画\n'+image+'\n'+landscape+'\n'+video+'\n'+portraitVideo+'\nhttps://example.org/article?full=1',[],1,120);
 const quote=await sign('Quote外側\n'+landscape,[['q',source.id]],1,119);
 const repost=await sign(JSON.stringify(source),[['e',source.id]],6,118);
 const reply=await sign('詳細を開く',[['e',parent.id,'','reply']],1,117);
 const folded=await sign('先頭\n'+landscape+'\n'+'長い本文\n'.repeat(100)+image+'\n'+'後半の本文\n'.repeat(100)+'末尾\n'+video,[],1,116);
 const failures=await sign(missingImage+'\n'+missingVideo,[],1,115);
 [plain,quote,repost,reply,folded,failures].forEach(store.receive);
 const article=(n:Note)=>document.querySelector<HTMLElement>(`section [data-event-id="${n.id}"]`)!;
 const ready=async(n:Note)=>{article(n).scrollIntoView();await wait(()=>article(n).querySelector('.post-body:not([data-body-mode="measuring"])'));const toggle=article(n).querySelector<HTMLButtonElement>('.post-body__toggle');if(toggle){toggle.click();await frame();}};
 async function open(button:HTMLButtonElement){button.scrollIntoView({block:'center'});await frame();const y=window.scrollY;button.click();await wait(()=>modal(),'media opens');check(document.querySelectorAll('.media-modal[open]').length===1,'single media modal');check(!modal().querySelector('button'),'no close button');check(modal().contains(document.activeElement),'focus enters modal');return y;}
 async function test(){
  const result=document.getElementById('result')!;result.textContent='検証中';
  try{
   check(!document.querySelector('img,video,source,.media-modal'),'no media elements before click');
   check(!performance.getEntriesByType('resource').some(e=>/media-(portrait|landscape|video)/.test(e.name)),'no media prefetch');
   await ready(plain);check(article(plain).querySelector<HTMLAnchorElement>('a.post-url')?.target==='_blank','web link retained');
   const first=buttons(article(plain))[0];const y=await open(first);await wait(()=>modal().querySelector<HTMLImageElement>('img')?.complete&&modal().querySelector<HTMLImageElement>('img')!.naturalWidth>0,'image loaded');
   const img=modal().querySelector<HTMLImageElement>('img')!,photo=modal().querySelector<HTMLElement>('figure')!;check(img.getAttribute('src')===image,'full image URL');fit(photo);
   const style=getComputedStyle(photo);check(style.backgroundColor==='rgb(255, 255, 255)'&&parseFloat(style.paddingBottom)>parseFloat(style.paddingTop),'polaroid lower border');check(img.width<=img.naturalWidth&&img.height<=img.naturalHeight,'no upscaling');
   img.click();photo.click();check(!!modal(),'image/frame clicks stay open');document.querySelector<HTMLButtonElement>('.post-modal__close')?.focus();check(modal().contains(document.activeElement),'background focus blocked');
   await close();check(Math.abs(window.scrollY-y)<2,'timeline restored '+y+' → '+window.scrollY);check(document.activeElement===first,'focus restored');
   await open(buttons(article(plain))[1]);await wait(()=>modal().querySelector<HTMLImageElement>('img')?.naturalWidth);fit(modal().querySelector('figure')!);await cancel();
   const videoButton=buttons(article(plain))[2];await open(videoButton);await wait(()=>modal().querySelector<HTMLVideoElement>('video')?.readyState!>=1,'video metadata');
   const player=modal().querySelector<HTMLVideoElement>('video')!;fit(player);check(player.controls&&player.playsInline&&!player.autoplay&&!player.loop&&player.paused,'standard paused inline video');check(player.getAttribute('src')===video&&!modal().querySelector('figure'),'full video URL no frame');
   await new Promise(r=>setTimeout(r,150));check(player.paused&&player.currentTime===0,'no autoplay');player.click();check(!!modal(),'video click stays open');player.muted=true;await player.play();await wait(()=>player.currentTime>0,'video plays on request');player.pause();player.currentTime=.5;await wait(()=>Math.abs(player.currentTime-.5)<.1,'native seek');await player.play();await close();check(player.paused&&!player.hasAttribute('src'),'close stops and unloads video');
   await open(buttons(article(plain))[3]);await wait(()=>modal().querySelector<HTMLVideoElement>('video')?.readyState!>=1,'portrait video metadata');const pv=modal().querySelector<HTMLVideoElement>('video')!;check(pv.videoHeight>pv.videoWidth,'portrait video fixture');fit(pv);const vr=pv.getBoundingClientRect();check(Math.abs(vr.width/vr.height-pv.videoWidth/pv.videoHeight)<.02,'portrait video ratio');await close();
   article(folded).scrollIntoView();await wait(()=>article(folded).querySelector('.post-body[data-body-mode="collapsed"]'),'media body collapsed');
   check(buttons(article(folded)).length===2,'omitted media is not interactive');
   const before=requests;article(folded).querySelector<HTMLButtonElement>('.post-body__toggle')!.click();await wait(()=>article(folded).querySelector('.post-body[data-body-mode="expanded"]'));check(buttons(article(folded)).length===3,'expanded media appears');check(requests===before,'expansion no Nostr fetch');
   for(const n of [quote,repost]){article(n).scrollIntoView();await wait(()=>article(n).querySelector('.quote-card button.post-url--media'),'inner media links');const inner=article(n).querySelector<HTMLElement>('.quote-card')!;inner.click();check(!modal()&&!detail(),'inner card stays display-only');await open(buttons(inner)[0]);await wait(()=>modal().querySelector<HTMLImageElement>('img')?.naturalWidth);await cancel();check(!detail(),'inner URL does not open post detail');}
   for(const [i,text]of ['画像を読み込めませんでした','動画を再生できませんでした'].entries()){await ready(failures);await open(buttons(article(failures))[i]);await wait(()=>modal().textContent?.includes(text),'media failure message');if(i===0)await close();else await cancel();}
   article(reply).scrollIntoView();const timelineY=window.scrollY;article(reply).querySelector<HTMLButtonElement>('.reply-badge')!.click();await wait(()=>detail()?.querySelector(`[data-event-id="${parent.id}"]`),'detail ready');
   const scroll=detail().querySelector<HTMLElement>('.post-card__content')!;scroll.scrollTop=scroll.scrollHeight;await frame();const sy=scroll.scrollTop,top=detail().querySelector<HTMLElement>('.post-top')!.getBoundingClientRect().top,footer=detail().querySelector<HTMLElement>('.post-card__footer')!.getBoundingClientRect().top;
   const nested=buttons(detail())[0];nested.click();await wait(()=>modal()?.querySelector<HTMLImageElement>('img')?.naturalWidth,'nested media ready');check(document.querySelectorAll('dialog[open]').length===2&&modal().matches(':modal')&&detail().matches(':modal'),'native stacked dialogs');await cancel();check(!!detail()&&Math.abs(scroll.scrollTop-sy)<1,'detail survives media cancel with scroll');check(document.activeElement===nested,'detail focus restored');
   check(detail().querySelector<HTMLElement>('.post-top')!.getBoundingClientRect().top===top&&detail().querySelector<HTMLElement>('.post-card__footer')!.getBoundingClientRect().top===footer,'fixed header/footer unchanged');
   detail().querySelector<HTMLButtonElement>('.reply-badge')!.click();await wait(()=>detail().querySelector(`[data-event-id="${root.id}"]`));detail().querySelector<HTMLButtonElement>('.post-modal__back')!.click();await wait(()=>detail().querySelector(`[data-event-id="${parent.id}"]`));await frame();check(Math.abs(detail().querySelector<HTMLElement>('.post-card__content')!.scrollTop-sy)<1,'history and body position retained');
   detail().querySelector<HTMLButtonElement>('.post-modal__close')!.click();await wait(()=>!detail());check(Math.abs(window.scrollY-timelineY)<2,'detail timeline restored');
   result.textContent=`${innerWidth}×${Math.round(visualViewport?.height??innerHeight)} UI検証成功：クリック時のみ読込・画像白枠/縦横/比率/収まり・動画停止/標準操作/停止解放・背景/Cancel・フォーカス/位置復元・Quote/Repost内側・失敗・詳細二重dialog/本文位置/固定領域/履歴・Web維持`;
   if(new URLSearchParams(location.search).has('inspect')){article(reply).querySelector<HTMLButtonElement>('.reply-badge')!.click();await wait(()=>detail()?.querySelector('.post-card__content'));const b=detail().querySelector<HTMLElement>('.post-card__content')!;b.scrollTop=b.scrollHeight;await frame();buttons(detail())[0].click();}
  }catch(error){result.textContent='UI検証失敗：'+String(error);}
 }
 const ui=createRoot(document.getElementById('root')!);ui.render(<StrictMode><App store={store} getEvent={events.get} getQuote={events.getPreview}/><aside style={{position:'fixed',bottom:0,left:0,right:0,zIndex:30,background:'white',fontSize:11}}><button onClick={()=>void test()}>メディアUI自動検証</button><span id="result">ローカルメディア・Nostr通信なし</span></aside></StrictMode>);
 if(new URLSearchParams(location.search).has('run'))setTimeout(()=>void test(),500);
 if(import.meta.hot)import.meta.hot.dispose(()=>{ui.unmount();events.dispose();});
}
void setup();
