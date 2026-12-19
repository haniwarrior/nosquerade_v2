import {createRoot} from 'react-dom/client';
import {App} from '../src/App';
import {TimelineStore} from '../src/timeline/store';
import {fixture} from './preference-fixture';
import '../src/styles/tokens.css';
import '../src/styles/base.css';
import '../src/styles/layout.css';
import '../src/styles/post-card.css';

const output=document.querySelector('output')!;
const frame=()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())));
function check(value:unknown,message:string){if(!value)throw Error(message);}
async function wait(fn:()=>unknown,label:string){
 for(let i=0;i<150;i++){if(fn())return;await frame();}
 throw Error(label);
}
async function run(){
 const params=new URLSearchParams(location.search);
 if(!params.has('width')){
  const results=[];
  for(const width of [320,375,1280]){
   const iframe=document.createElement('iframe');iframe.style.border='0';iframe.width=String(width);iframe.height='760';
   iframe.src='?width='+width;document.body.append(iframe);
   const text=()=>iframe.contentDocument?.querySelector('output')?.textContent;
   await wait(()=>/PASS|FAIL/.test(text()??''),'frame '+width);
   results.push(text());output.textContent=results.join(' / ');iframe.remove();
  }
  return;
 }
 const f=await fixture(),root=createRoot(document.getElementById('root')!);
 root.render(<App store={new TimelineStore(0,[])} account={f.account} composer={f.composer} bookmarks={f.bookmarks} preferenceSync={f.sync} zapController={f.zap}/>);
 const button=(s:string)=>[...document.querySelectorAll('button')].find(b=>b.textContent===s)!;
 const open=()=>document.querySelector<HTMLDialogElement>('dialog[open]')!;
 const header=()=>document.querySelector<HTMLButtonElement>('.header-controls [aria-label="設定"]');
 await wait(header,'header');header()!.click();await wait(()=>button('リレーに保存する'),'settings');
 const heading=document.getElementById('preference-heading')!;
 const media=document.querySelector<HTMLElement>('.image-settings > h3')!;
 const separator=heading.parentElement!.previousElementSibling!;
 check(heading.textContent==='設定を同期する'&&separator.tagName==='HR'&&separator.previousElementSibling?.contains(media),'section order');
 const typography=(h:HTMLElement)=>{const css=getComputedStyle(h);return [css.fontSize,css.fontWeight,css.margin,css.lineHeight].join('/');};
 check(typography(media)===typography(heading),'heading style');
 if(params.has('manual')){
  f.composer.setKotatsu(params.has('kotatsu'));await frame();
  // Keep the last pressed color visible after the confirmation dialog closes.
  document.addEventListener('pointerdown',event=>{
   const action=event.target;
   if(!(action instanceof HTMLButtonElement)||!action.matches('dialog .button-primary'))return;
   const sample=()=>{
    if(!action.matches(':active'))return;
    output.textContent='active '+getComputedStyle(action).backgroundColor;
    requestAnimationFrame(sample);
   };
   requestAnimationFrame(sample);
  });
  heading.scrollIntoView({block:'center'});output.textContent='manual';return;
 }
 const colors:string[]=[];
 for(const kotatsu of [false,true]){
  f.composer.setKotatsu(kotatsu);await frame();
  check(document.documentElement.dataset.kotatsu===(kotatsu?'on':'off'),'theme');
  const reference=document.createElement('button');
  reference.className='relay-save';reference.hidden=true;heading.parentElement!.append(reference);
  const expected=getComputedStyle(reference).backgroundColor;reference.remove();
  colors.push(expected);
  for(const save of [true,false]){
   const trigger=button(save?'リレーに保存する':'リレーから読み込む');
   const pos=trigger.getBoundingClientRect();
   check(pos.left>=12&&innerWidth-pos.right>=12&&pos.top>=heading.getBoundingClientRect().bottom&&getComputedStyle(trigger).boxShadow!=='none','settings layout');
   const count=f.calls.length+f.flags.signs;
   trigger.focus();trigger.click();await frame();
   const dialog=open(),rect=dialog.getBoundingClientRect();
   check(document.activeElement===dialog.querySelector('button'),'focus');
   const primary=dialog.querySelector<HTMLButtonElement>('.button-primary')!;
   const css=getComputedStyle(primary);
   check(css.backgroundColor===expected&&css.borderTopColor===expected,'primary '+css.backgroundColor+' vs '+expected);
   if(kotatsu){
    primary.focus();check(getComputedStyle(primary).outlineColor===expected,'focus color');
    primary.disabled=true;check(getComputedStyle(primary).opacity==='0.5'&&css.backgroundColor===expected,'disabled');
    primary.disabled=false;dialog.querySelector('button')!.focus();
   }
   check(dialog.textContent?.includes(save?'暗号化されず':'上書き'),'prompt');

   for(const b of dialog.querySelectorAll('button')){
    const r=b.getBoundingClientRect();
    check(r.left-rect.left>=12&&rect.right-r.right>=12&&rect.bottom-r.bottom>=12&&getComputedStyle(b).boxShadow!=='none','shadow '+innerWidth);
   }
   if(save)dialog.querySelector('button')!.click();else dialog.dispatchEvent(new Event('cancel',{cancelable:true}));
   await frame();check(!open()&&document.activeElement===trigger&&count===f.calls.length+f.flags.signs,`cancel save=${save} open=${!!open()} focus=${document.activeElement?.tagName} count=${count}/${f.calls.length+f.flags.signs}`);
   trigger.click();await frame();
   if(!save)await f.remote({broadcast:true});
   const action=open().querySelector<HTMLButtonElement>('.button-primary')!;action.click();action.click();
   const notice=()=>document.querySelector<HTMLElement>('#root > .swipe-action-notice');
   await wait(()=>notice()?.textContent===(save?'設定を保存しました':'設定を復元しました'),'result '+notice()?.textContent);
   const el=notice()!,style=getComputedStyle(el),bounds=el.getBoundingClientRect();
   check(style.position==='fixed'&&Math.abs(bounds.left+bounds.width/2-document.documentElement.clientWidth/2)<1&&/[,/]\s*0?\.\d+\)$/.test(style.backgroundColor)&&style.backdropFilter.includes('blur'),'glass '+[style.backgroundColor,style.backdropFilter,bounds.left,bounds.width,document.documentElement.clientWidth,style.position]);
   check(f.calls.length+f.flags.signs===count+1,'duplicate');
  }
 }
 check(colors[0]!==colors[1],'theme colors differ');
 output.textContent='PASS '+innerWidth+' normal + kotatsu '+colors.join(' / ');
}
run().catch(e=>output.textContent='FAIL '+innerWidth+' '+String(e));
