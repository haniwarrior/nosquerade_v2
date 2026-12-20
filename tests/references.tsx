import ranking from './fixtures/hotpostrank.json';
import {KotatsuContext} from '../src/post/kotatsu';
import {createRoot} from 'react-dom/client';
import {bech32} from '@scure/base';
import {seckeySigner} from '@rx-nostr/crypto';
import {PostCard} from '../src/components/PostCard';
import {PostDetailModal} from '../src/components/PostDetailModal';
import {ProfileContext} from '../src/components/PostBody';
import {ReferenceContext} from '../src/reference/context';
import {UserInfoContext} from '../src/user/context';
import {DetailController} from '../src/detail/controller';
import {TimelineStore,type Note} from '../src/timeline/store';
import '../src/styles/tokens.css';import '../src/styles/base.css';import '../src/styles/layout.css';import '../src/styles/post-card.css';import '../src/styles/kotatsu.css';
const signer=seckeySigner('1'.repeat(64)),notes=new Map<string,Note>(),store=new TimelineStore(0,[]);
const uri=(id:string,prefix='note')=>'nostr:'+bech32.encode(prefix,bech32.toWords(Uint8Array.from(id.match(/../g)!.map(v=>parseInt(v,16)))));
const wait=async(fn:()=>unknown)=>{for(let i=0;i<300;i++){if(fn())return;await new Promise(r=>setTimeout(r,20));}throw Error('timeout');};
const check=(v:unknown,m:string)=>{if(!v)throw Error(m);};
async function setup(){
 if(location.search.includes('kotatsu'))document.documentElement.dataset.kotatsu='on';
 const targets:Note[]=[];for(let i=0;i<12;i++){const n=await signer.signEvent({kind:1,created_at:10+i,content:i===0?'短い本文':i===1?'先頭行\n次の行 #秋田':('長い本文'.repeat(500)),tags:i===3&&location.search.includes('preview')?[['content-warning','ネタバレ注意'.repeat(12)]]:[]});targets.push(n);notes.set(n.id,n);}
 const boundary=location.search.includes('boundary'),atEnd=location.search.includes('end');
 const mixed='冒頭\n'+'長い親本文\n'.repeat(65)+'カード直前\n'+uri(targets[2].id)+(atEnd?'':'\nカード直後');
 const rank=location.search.includes('rank');
 const root=rank?ranking as Note:await signer.signEvent({kind:1,created_at:99,content:boundary?mixed:uri(targets[0].pubkey,'npub')+'\n'+targets.map(n=>uri(n.id)).join('\n'),tags:[]});
 const reads=new Map<string,number>();
 const lookup=async(ref:{id?:string})=>{reads.set(ref.id!,(reads.get(ref.id!)??0)+1);const n=notes.get(ref.id!);if(!n)throw Error('not found');return n;},controller=new DetailController(lookup);
 let mentioned='';const info={label:'表示名',displayName:'表示名',name:'handle'};const profiles=Object.assign(async()=> '表示名',{peekInfo:()=>info});
 createRoot(document.getElementById('root')!).render(<ProfileContext.Provider value={profiles}><UserInfoContext.Provider value={refs=>{mentioned=refs[0].pubkey;}}><ReferenceContext.Provider value={{lookup,open:(refs,origin)=>controller.openReferences(refs,origin)}}><main><output id="result">RUNNING</output><KotatsuContext.Provider value={document.documentElement.dataset.kotatsu==="on"}><PostCard note={root} truncate={boundary||rank}/></KotatsuContext.Provider><PostDetailModal controller={controller} store={store} getQuote={lookup}/></main></ReferenceContext.Provider></UserInfoContext.Provider></ProfileContext.Provider>);
 try{
 if(rank){
  await wait(()=>document.querySelector('.post-card > .post-body'));
  const body=document.querySelector<HTMLElement>('.post-card > .post-body')!;
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const height=body.getBoundingClientRect().height;
  check(body.dataset.bodyMode==='collapsed','not folded '+height+'px / '+innerHeight);
  check(height<=innerHeight/3+1&&body.textContent?.includes('最近のホット'),'height or head '+height);
  check(reads.size<10,'no hidden batch');
  const calls=Array.from(reads.values()).join(',');
  for(let n=0;n<3;n++){
   window.dispatchEvent(new Event('resize'));
   await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  }
  check(Array.from(reads.values()).join(',')===calls&&body.offsetHeight===height,'stable remeasurement');
  check(body.textContent?.includes('No10:')||body.querySelector('.post-reference-block'),'last lines or complete final card');
  const open=body.querySelector<HTMLButtonElement>('.post-body__toggle')!;
  if(location.search.includes('preview')){
   document.getElementById('result')!.textContent='PASS ranking preview '+height;return;
  }
  open.click();await wait(()=>body.dataset.bodyMode==='expanded');
  const cards=[...body.querySelectorAll('.post-reference-block')];
  check(cards.length===10,'all ten references');
  const text=body.textContent!;
  let previous=-1;
  for(const [i,card] of cards.entries()){
   const pos=text.indexOf('No'+(i+1)+':');
   const label=Array.from(body.querySelectorAll(':scope > [data-body-token]')).find(e=>e.textContent?.includes('No'+(i+1)+':'));
   check(pos>previous&&label&&!!(label.compareDocumentPosition(card)&Node.DOCUMENT_POSITION_FOLLOWING)&&(!i||!!(cards[i-1].compareDocumentPosition(label)&Node.DOCUMENT_POSITION_FOLLOWING))&&!!card.querySelector('.quote-card'),'order '+i);
   previous=pos;
  }
  document.getElementById('result')!.textContent='PASS ranking '+height+'px / '+innerHeight;
  return;
 }
 if(boundary){
  await wait(()=>document.querySelector('.post-card > .post-body[data-body-mode="collapsed"]'));
  const parent=document.querySelector<HTMLElement>('.post-card > .post-body')!;
  await wait(()=>!parent.querySelector('.post-reference-block'));
  const outer=parent.querySelector<HTMLButtonElement>(':scope > .post-body__toggle')!;
  check(parent.offsetHeight<=innerHeight/3+1,'outer height '+parent.offsetHeight);
  check(parent.textContent?.includes('冒頭')&&parent.textContent.includes(atEnd?'カード直前':'カード直後'),'head and tail');
  outer.click();await wait(()=>parent.dataset.bodyMode==='expanded');
  const block=parent.querySelector<HTMLElement>('.post-reference-block')!;
  block.scrollIntoView({block:'center'});
  await wait(()=>block.querySelector('[data-body-mode="collapsed"]'));
  const card=block.querySelector<HTMLElement>('.quote-card--reference')!;
  const checkBounds=()=>{
   const bounds=card.getBoundingClientRect();
   for(let parent=card.parentElement;parent;parent=parent.parentElement){
    if(['clip','hidden'].includes(getComputedStyle(parent).overflowY)){
     const r=parent.getBoundingClientRect();
     check(r.bottom>=bounds.bottom-1&&r.top<=bounds.top+1,'embedded card clipped by '+parent.className);
    }
   }
   check(document.documentElement.scrollWidth<=innerWidth,'horizontal overflow');
  };
  checkBounds();
  const count=reads.get(targets[2].id);
  if(location.search.includes('preview')){
   document.getElementById('result')!.textContent='PASS boundary preview';return;
  }
  card.querySelector<HTMLButtonElement>('.post-body__toggle')!.click();
  await wait(()=>card.querySelector('[data-body-mode="expanded"]'));
  checkBounds();
  check(parent.textContent?.includes('カード直前')&&(atEnd||parent.textContent.includes('カード直後')),'surrounding text');
  checkBounds();check(reads.get(targets[2].id)===count,'no lookup on either expand');
  document.getElementById('result')!.textContent='PASS parent and child folding '+innerWidth;
  return;
 }
 await wait(()=>document.querySelector('.quote-card--reference .post-body'));
 document.querySelector<HTMLButtonElement>('.post-profile button')!.click();check(mentioned===targets[0].pubkey,'mention decoded key');
 if(location.search.includes('preview')){
  await wait(()=>document.querySelector('.content-warning button')&&document.querySelector('.quote-card--reference [aria-label="全文を表示"]'));
  document.getElementById('result')!.textContent='PASS preview';return;
 }
 const line=document.querySelector<HTMLElement>('.quote-card--reference .post-body')!;check(getComputedStyle(line).whiteSpace==='pre-wrap','multiline');check(line.textContent==='短い本文','short no ellipsis');
 const previews=document.querySelectorAll('.quote-card--reference');await wait(()=>previews[1].textContent?.includes('次の行'));check(previews[1].querySelector('.post-body')?.textContent===targets[1].content,'full multiline');
 previews[2].scrollIntoView({block:'center'});
 await wait(()=>previews[2].querySelector('.post-body__toggle'));
 const toggle=previews[2].querySelector<HTMLButtonElement>('.post-body__toggle')!;
 check(toggle.getAttribute('aria-label')==='全文を表示'&&getComputedStyle(toggle).boxShadow!=='none','shared fold control');
 const count=reads.get(targets[2].id);toggle.click();await wait(()=>previews[2].querySelector('[data-body-mode="expanded"]'));
 check(previews[2].querySelector('.post-body')?.textContent===targets[2].content,'expanded reference');
 check(count===reads.get(targets[2].id),'expand without another event lookup');
 previews[0].scrollIntoView({block:'center'});
 const y=window.scrollY;document.querySelector<HTMLButtonElement>('.reference-badge')!.click();await wait(()=>document.querySelectorAll('dialog [data-reference-index] .post-card').length===5);
 const d=document.querySelector<HTMLDialogElement>('dialog')!,view=d.querySelector<HTMLElement>('.post-modal__content--references')!,toolbar=d.querySelector<HTMLElement>('.post-modal__toolbar')!;
 check(d.open&&d.querySelector('h2')?.textContent==='Reference','one native dialog');check(d.querySelectorAll('.post-card__footer').length===5,'shared footers');check(d.querySelectorAll('[data-body-mode="full"]').length>=5,'full text');
 view.scrollTop=view.scrollHeight;const top=toolbar.getBoundingClientRect().top;check(view.scrollTop>0,'list scroll');check(toolbar.getBoundingClientRect().top===top,'toolbar fixed');
 d.querySelector<HTMLButtonElement>('.user-page__more button')!.click();await wait(()=>d.querySelectorAll('[data-reference-index] .post-card').length===10);check(view.scrollTop>0,'more retains scroll');
 d.querySelector<HTMLButtonElement>('.user-page__more button')!.click();await wait(()=>d.querySelectorAll('[data-reference-index] .post-card').length===12);check(!d.querySelector('.user-page__more'),'all loaded');
 check(document.documentElement.scrollWidth<=innerWidth,'no horizontal overflow');d.querySelector<HTMLButtonElement>('.post-modal__close')!.click();await wait(()=>!d.open);check(Math.abs(window.scrollY-y)<2,'scroll restored');
 document.getElementById('result')!.textContent='PASS Reference / Mention / 5件追加 / 固定toolbar / scroll '+innerWidth+'px';
 }catch(e){document.getElementById('result')!.textContent='FAIL '+String(e);console.error(e);}
}
void setup().catch(e=>{document.body.textContent='SETUP FAIL '+String(e);});
