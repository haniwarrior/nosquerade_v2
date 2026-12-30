import {createRoot} from 'react-dom/client';
import {fixture} from './preference-fixture';
import {PostDetailModal} from '../src/components/PostDetailModal';
import {DetailController} from '../src/detail/controller';
import {EventPage} from '../src/components/EventPage';
import {TimelineStore} from '../src/timeline/store';
import {EmojiPickerModal} from '../src/components/EmojiPickerModal';
import {EmojiSetContext} from '../src/components/EmojiSetBody';
import {QuotePreview} from '../src/components/QuotePreview';
import '../src/styles/tokens.css';
import '../src/styles/base.css';
import '../src/styles/layout.css';
import '../src/styles/post-card.css';
import '../src/styles/kotatsu.css';
import '../src/styles/custom-emoji.css';

const output=document.querySelector('output')!;
async function run(){
 const params=new URLSearchParams(location.search);
 if(params.has('kotatsu'))document.documentElement.dataset.kotatsu='on';
 const width=Number(params.get('width'))||800;
 const root=document.getElementById('root')!;
 root.style.cssText='max-width:100%;width:'+width+'px;margin:auto';
 const f=await fixture();
 // Keep the last rows offscreen even at the default desktop width.
 const count=160;
 const tags=[['d','iynut8h4'],['title','絵文字セット'],...Array.from({length:count},(_,i)=>['emoji','test'+i,'https://images.example/'+i+'.png'])];
 const note=await f.signer.signEvent({kind:30030,created_at:1,tags,content:'SECRET'});
 // Local image doubles. CSP also prevents remote image requests.
 const src=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src')!;
 Object.defineProperty(HTMLImageElement.prototype,'src',{...src,set(value:string){
  const i=Number(value.split('/').pop()?.split('.')[0]);
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+(i%2?20:60)+'" height="'+(i%2?60:20)+'"><rect width="100%" height="100%" fill="teal"/></svg>';
  src.set!.call(this,i===2?'data:,':'data:image/svg+xml,'+encodeURIComponent(svg));
 }});
 const lookup=async()=>note,controller=new DetailController(lookup),ui=createRoot(root);
 ui.render(<EmojiSetContext.Provider value={f.emoji}>
 <EventPage route={{token:note.id,reference:{id:note.id,relayHints:[]}}} lookup={lookup} card={{}} restorePosition={()=>0}/>
 <PostDetailModal store={new TimelineStore(0,[])} controller={controller}/><QuotePreview enabled known={note} reference={{id:note.id}}/></EmojiSetContext.Provider>);
 const wait=async(check:()=>unknown)=>{for(let i=0;i<160;i++){if(check())return;await new Promise(requestAnimationFrame);}throw Error('timeout '+check);};
 const check=(value:unknown,label:string)=>{if(!value)throw Error(label);};
 const cells=()=>root.querySelectorAll<HTMLButtonElement>('[data-emoji-key]');
 await wait(()=>cells().length===2*count&&root.querySelector('.emoji-set__code')&&root.querySelector<HTMLImageElement>('img')?.naturalWidth);
 check(!root.textContent?.includes('SECRET')&&!f.calls.includes(10030),'passive');
 check([cells()[count-1],cells()[2*count-1]].every(cell=>!cell.querySelector('img'))&&root.scrollWidth<=root.clientWidth,'bounds');
 const button=root.querySelector<HTMLButtonElement>('.emoji-set .post-body__toggle')!;
 const css=getComputedStyle(button),color=css.backgroundColor,rect=button.getBoundingClientRect(),outer=button.parentElement!.getBoundingClientRect();
 check(rect.left>outer.left+4&&rect.right<outer.right-4&&rect.bottom<=outer.bottom-4&&css.boxShadow!=='none','shadow');
 const images=[...cells()].slice(0,2).map(c=>c.querySelector('img')!);
 await wait(()=>images.every(i=>i.naturalWidth>0));
 check(images[0].width>images[0].height&&images[1].width<images[1].height,'aspect');
 let cell=cells()[0];
 const pointer=(type:string,pointerType:string)=>cell.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:1,isPrimary:true,pointerType}));
 const frame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
 const inspect=async(selector:string)=>{
  await wait(()=>root.querySelector(selector+' [data-emoji-key]'));
  const grid=root.querySelector(selector+' .custom-emoji-grid')!;
  grid.scrollIntoView({block:'start'});await frame();
  const row=[...grid.querySelectorAll<HTMLButtonElement>('button')].filter(c=>c.offsetTop===(grid.firstElementChild as HTMLElement).offsetTop);
  for(cell of [row[0],row.at(-1)!]){
   for(const touch of [false,true]){
    pointer(touch?'pointerdown':'pointerover',touch?'touch':'mouse');
    await wait(()=>grid.closest('.custom-emoji-list')?.querySelector('.custom-emoji-preview:popover-open'));
    const preview=root.querySelector('.custom-emoji-preview:popover-open')!,r=preview.getBoundingClientRect(),c=cell.getBoundingClientRect();
    check(r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth&&r.height>=100,selector+' preview bounds '+JSON.stringify(r));
    check(r.bottom<=c.top||r.top>=c.bottom,selector+' overlap');
    if(c.top<150)check(r.top>=c.bottom,selector+' below');
    pointer(touch?'pointerup':'pointerout',touch?'touch':'mouse');await frame();
   }
  }
 };
 await inspect('section');await inspect('.quote-card');
 controller.open({id:note.id},note.id,'reference');
 await inspect('.post-card--detail');
 controller.close();await frame();
 if(!params.has('manual')){
  button.click();await wait(()=>root.querySelectorAll('.emoji-set button.post-body__toggle:disabled').length===2);
  check([...root.querySelectorAll('.emoji-set .post-body__toggle')].every(b=>b.textContent==='追加済み'),'registered label');
  check(f.sent.length===1&&f.emoji.available().length===count,'shared addition');
  const noop=()=>{};
  ui.render(<EmojiPickerModal custom={f.emoji.available()} opener={root} onAcquire={noop} onRelease={noop} onClose={noop} onSelect={value=>f.composer.insertEmoji(value,0,0,'')}/>);
  await wait(()=>root.querySelector('.emoji-tabs'));
  root.querySelectorAll<HTMLButtonElement>('.emoji-tabs button')[1].click();
  await wait(()=>cells().length===count);cells()[0].click();
  check(f.composer.getSnapshot().draft===':test0:','picker insertion');
  ui.unmount();
 }
 output.textContent='PASS '+width+' '+color;
}
if(location.search.includes('start'))await new Promise<void>(ok=>{output.textContent='開始';output.onclick=()=>{output.textContent='RUNNING';ok();};});
run().catch(err=>output.textContent='FAIL '+err);
