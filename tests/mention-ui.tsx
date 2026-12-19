import {createRoot} from 'react-dom/client';
import {ComposerSurface} from '../src/components/Composer';
import {ComposerController} from '../src/compose/controller';
import {npub} from '../src/account/nip07';
import type {AccountState} from '../src/account/controller';
import '../src/styles/tokens.css';
import '../src/styles/base.css';
import '../src/styles/layout.css';
import '../src/styles/post-card.css';
import '../src/styles/account.css';
import '../src/styles/user-info.css';
import '../src/styles/kotatsu.css';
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
 const keys=Array.from({length:18},(_,i)=>(i+1).toString(16).padStart(64,'0'));
 const state:AccountState={pubkey:'a'.repeat(64),busy:false,source:'manual',relays:[{url:'wss://test.invalid',read:true,write:true}],follow:{keys,status:'ready'},server:{status:'idle'}};
 const c=new ComposerController({getSnapshot:()=>state,subscribe:()=>()=>{}},()=>undefined,async()=>{throw Error('no publishing');});
 const active=new Set<string>();
 const profile={displayName:'花',name:'alice'};
 const peek=(key:string)=>key===keys[0]?profile:undefined;
 const lookup=Object.assign(async({pubkey}:{pubkey:string},signal:AbortSignal)=>{
  active.add(pubkey);signal.addEventListener('abort',()=>active.delete(pubkey));return peek(pubkey);
 },{peek});
 const root=createRoot(document.querySelector('#root')!),noop=()=>{},header={current:null};
 const render=(overlay=false)=>root.render(<ComposerSurface followKeys={keys} profileLookup={lookup} controller={c} header={header} blocked={false} onAcquire={noop} onRelease={noop} request={overlay?{placement:'overlay',sequence:1,opener:output}:undefined}/>);
 const get=(selector:string)=>document.querySelector<HTMLElement>(selector)!;
 const modal=()=>get('.mention-picker[open]');
 const rows=()=>[...document.querySelectorAll<HTMLButtonElement>('.mention-picker li button')];
 const change=async(el:HTMLInputElement|HTMLTextAreaElement,value:string,inputType='insertText')=>{
  el.dispatchEvent(new InputEvent('beforeinput',{bubbles:true,inputType}));
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value')!.set!.call(el,value);
  el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType}));await frame();
 };
 const colors:string[]=[];
 document.documentElement.style.setProperty('--kotatsu-color-duration','0s');
 render();await wait(()=>get('textarea'),'form');
 for(const warm of [false,true]){
  document.documentElement.dataset.kotatsu=warm?'on':'off';
  c.setDraft('a選b');await frame();
  const el=get('textarea') as HTMLTextAreaElement;
  el.focus();el.setSelectionRange(1,2);
  async function open(form:HTMLElement){
   form.querySelector<HTMLButtonElement>('.composer-tools>button')!.click();await frame();
   const menu=[...form.querySelectorAll<HTMLButtonElement>('.composer-menu button')].find(b=>b.textContent==='@メンション')!;
   const color=getComputedStyle(menu).backgroundColor;
   for(const b of form.querySelectorAll('.composer-menu button,.composer__btn')){
    const style=getComputedStyle(b);
    check(style.boxShadow!=='none'&&!style.boxShadow.includes('inset')&&(!warm||style.backgroundColor===color),'composer buttons');
   }
   menu.click();await frame();check(modal()?.textContent?.includes('メンション先を選択'),'open');
   return color;
  }
  const menuColor=await open(el.form!);
  check(rows().length===15&&active.size===15,'only current page');
  const field=()=>modal().querySelector('input')!;
  check(parseFloat(getComputedStyle(field()).fontSize)>=16&&getComputedStyle(field()).boxShadow.includes('inset'),'search');
  const color=getComputedStyle(rows()[0]).backgroundColor;
  colors.push(color);
  check(warm?menuColor===color:menuColor===getComputedStyle(el.form!.querySelector('.composer-menu button')!).backgroundColor,'menu '+menuColor+' vs row '+color);
  const bounds=modal().getBoundingClientRect();
  for(const button of modal().querySelectorAll('button')){
   const css=getComputedStyle(button),r=button.getBoundingClientRect();
   check(css.boxShadow!=='none'&&!css.boxShadow.includes('inset'),'button shadow '+button.className);
   check(r.left-bounds.left>=6&&bounds.right-r.right>=6&&button.scrollWidth<=button.clientWidth+1,'spacing '+button.className);
   if(warm)check(css.backgroundColor===color,'warm '+button.className+' '+css.backgroundColor);
  }
  if(params.has('manual')&&warm===params.has('warm'))return;
  modal().querySelectorAll('nav button')[1].dispatchEvent(new MouseEvent('click',{bubbles:true}));await frame();
  check(rows().length===3&&active.size===3,'page cleanup');
  await change(field(),'ALICE');check(rows().length===1&&!!modal().querySelector('[role=status]'),'partial search');
  await change(field(),'花');check(rows().length===1,'label');
  modal().querySelector('button')!.click();await frame();
  check(!modal()&&!active.size&&el.value==='a選b','cancel');
  await open(el.form!);rows()[0].click();await frame();await frame();
  check(el.value==='a @花 b'&&el.selectionStart===5&&document.activeElement===el,'insert '+el.value+' '+el.selectionStart+' '+document.activeElement?.className);
  const remove=get('.composer-target button');
  check(getComputedStyle(remove).boxShadow!=='none'&&(!warm||getComputedStyle(remove).backgroundColor===color)&&remove===remove.parentElement?.firstElementChild,'remove theme');
  render(true);await frame();
  const other=get('dialog textarea') as HTMLTextAreaElement;
  check(other.value===el.value&&get('dialog .composer-target'),'shared');
  other.setSelectionRange(6,6);await open(other.form!);
  await change(field(),npub(keys[16]));check(rows().length===1,'npub search');
  rows()[0].click();await frame();check(c.getSnapshot().mentions[1]?.pubkey===keys[16],'fallback');
  get('dialog .composer-target button').click();await frame();
  check(!other.value.includes('@花')&&c.getSnapshot().mentions.length===1,'remove');
  get('dialog .compose-modal__header button').click();await frame();
  el.setSelectionRange(0,0);await change(el,'あ'+el.value,'insertCompositionText');
  const m=c.getSnapshot().mentions[0];check(!!m,'IME');
  el.setSelectionRange(m.start,m.end);await change(el,el.value,'insertFromPaste');
  check(!c.getSnapshot().mentions.length,'same text paste');
  await change(el,'','historyUndo');await change(el,m.text,'historyRedo');
  check(!c.getSnapshot().mentions.length,'history');
 }
 check(colors[0]!==colors[1],'theme');
 output.textContent='PASS '+innerWidth+' '+colors.join(' / ');
 root.unmount();c.dispose();
}
run().catch(error=>output.textContent='FAIL '+error);
