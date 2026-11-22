import {createRoot} from 'react-dom/client';
import {PostBody} from '../src/components/PostBody';
import {QuotePreview} from '../src/components/QuotePreview';
import {KotatsuContext} from '../src/post/kotatsu';
import type {Note} from '../src/timeline/store';
import '../src/styles/tokens.css';
import '../src/styles/base.css';
import '../src/styles/post-card.css';
import '../src/styles/kotatsu.css';
const warm=new URLSearchParams(location.search).has('kotatsu');
document.documentElement.dataset.kotatsu=warm?'on':'off';
const note:Note={id:'1'.repeat(64),pubkey:'2'.repeat(64),sig:'0'.repeat(128),kind:1,created_at:1,tags:[],content:'先頭\n'+Array.from({length:100},(_,i)=>`${i} 長い本文 日本語 English words`).join('\n')+'\n末尾'};
createRoot(document.getElementById('root')!).render(<KotatsuContext.Provider value={warm}><main style={{maxWidth:720,margin:'auto'}}><output id="result">検証中</output><article className="post-card" data-case="通常"><PostBody note={note}/></article>{['Quote','Repost','Reference'].map(label=><article className="post-card" key={label} data-case={label}><QuotePreview reference={{id:note.id}} enabled known={note}/></article>)}</main></KotatsuContext.Provider>);
const wait=async(f:()=>boolean)=>{for(let i=0;i<200;i++){if(f())return;await new Promise(r=>setTimeout(r,25));}throw Error('timeout');};
const check=(value:boolean,message:string)=>{if(!value)throw Error(message);};
(async()=>{try{
 await wait(()=>document.querySelectorAll('.post-body__toggle').length===4);
 for(const card of document.querySelectorAll<HTMLElement>('[data-case]')){
  card.scrollIntoView();const button=card.querySelector<HTMLButtonElement>('.post-body__toggle')!,body=button.closest('.post-body')!,fold=button.parentElement!;
  const b=button.getBoundingClientRect(),p=body.getBoundingClientRect(),f=fold.getBoundingClientRect();
  check(button.textContent==='全文を表示'&&button.getAttribute('aria-label')==='全文を表示','label');
  check(Math.abs(b.width/p.width-2/3)<.002,'body-relative width '+card.dataset.case);
  check(Math.abs((b.left+b.right)-(p.left+p.right))<1,'center');
  check(getComputedStyle(fold).overflow==='hidden'&&getComputedStyle(button).boxShadow!=='none','retain clipping and shadow');
  check(b.left-4>=f.left&&b.right+4<=f.right&&b.top-2>=f.top&&b.bottom+4<=f.bottom,'shadow clearance');
  const y=scrollY,top=card.getBoundingClientRect().top;button.click();await wait(()=>!card.querySelector('.post-body__toggle'));
  check(card.textContent!.includes('先頭')&&card.textContent!.includes('末尾'),'expand head/tail');
  check(Math.abs(scrollY-y)<1&&Math.abs(card.getBoundingClientRect().top-top)<1,'scroll position');
 }
 check(document.documentElement.scrollWidth<=innerWidth,'no horizontal overflow');
 document.getElementById('result')!.textContent='PASS';
}catch(error){document.getElementById('result')!.textContent='FAIL '+String(error);}})();
