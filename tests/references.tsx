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
 const targets:Note[]=[];for(let i=0;i<12;i++){const n=await signer.signEvent({kind:1,created_at:10+i,content:i===0?'短い本文':i===1?'先頭行\n次の行':('長い本文'.repeat(100)),tags:[]});targets.push(n);notes.set(n.id,n);}
 const root=await signer.signEvent({kind:1,created_at:99,content:uri(targets[0].pubkey,'npub')+'\n'+targets.map(n=>uri(n.id)).join('\n'),tags:[]});
 const lookup=async(ref:{id?:string})=>{const n=notes.get(ref.id!);if(!n)throw Error('not found');return n;},controller=new DetailController(lookup);
 let mentioned='';const info={label:'表示名',displayName:'表示名',name:'handle'};const profiles=Object.assign(async()=> '表示名',{peekInfo:()=>info});
 createRoot(document.getElementById('root')!).render(<ProfileContext.Provider value={profiles}><UserInfoContext.Provider value={refs=>{mentioned=refs[0].pubkey;}}><ReferenceContext.Provider value={{lookup,open:(refs,origin)=>controller.openReferences(refs,origin)}}><main><output id="result">RUNNING</output><PostCard note={root} truncate={false}/><PostDetailModal controller={controller} store={store} getQuote={lookup}/></main></ReferenceContext.Provider></UserInfoContext.Provider></ProfileContext.Provider>);
 try{
 await wait(()=>document.querySelector('.quote-card--reference .post-body'));
 document.querySelector<HTMLButtonElement>('.post-profile button')!.click();check(mentioned===targets[0].pubkey,'mention decoded key');
 const line=document.querySelector<HTMLElement>('.quote-card--reference .post-body')!;check(getComputedStyle(line).whiteSpace==='nowrap','single line');check(line.textContent==='短い本文','short no ellipsis');
 const previews=document.querySelectorAll('.quote-card--reference');await wait(()=>previews[1].textContent?.includes('先頭行…'));check(!previews[1].textContent?.includes('次の行'),'newline clipped');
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
