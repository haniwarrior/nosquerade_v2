import {createRoot} from 'react-dom/client';
import {App} from '../src/App';
import {TimelineStore} from '../src/timeline/store';
import {seckeySigner} from '@rx-nostr/crypto';
import '../src/styles/tokens.css';import '../src/styles/base.css';import '../src/styles/layout.css';import '../src/styles/post-card.css';
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const check=(v:unknown,label:string)=>{if(!v)throw Error(label);};
const find=(s:string)=>document.querySelector<HTMLElement>(s);
async function wait(s:string){
 for(let i=0;i<150;i++){const el=find(s);if(el)return el;await sleep(20);}
 throw Error(s);
}
const out=document.createElement('output');document.body.prepend(out);
async function run(){
 const direct=location.search.includes('direct');
 const normal=location.search.includes('normal');
 document.documentElement.style.setProperty('--kotatsu-color-duration','0s');
 const signer=seckeySigner('7'.repeat(64)),store=new TimelineStore(100,[]);
 const note=await signer.signEvent({kind:1,created_at:100,content:'今日は雪。 #秋田 #Nostr',tags:[]});
 const article=await signer.signEvent({kind:30023,created_at:99,content:'#雪 `#code` [#link](https://example.org)',tags:[['d','a']]});
 const cw=await signer.signEvent({kind:1,created_at:98,content:'#hidden',tags:[['content-warning','注意']]});
 store.receive(note);
 for(let i=0;i<10;i++)store.receive(await signer.signEvent({kind:1,created_at:97-i,content:'ホーム '+i,tags:[]}));
 history.replaceState({},'',direct?'/#秋田':'/');
 const requests:string[]=[];let aborted=false;
 createRoot(document.getElementById('root')!).render(<App store={store} queryTag={async(tag,_until,seen,signal)=>{
  requests.push(tag);if(tag==='nostr'){signal.addEventListener('abort',()=>aborted=true);await sleep(350);}
  return {notes:seen.size?[article,cw]:[note],more:!seen.size};
 }}/>);
 if(direct){
  await wait('.user-page a.hashtag');check(requests.join()==='秋田','direct');
  out.textContent='PASS direct';return;
 }
 const link=await wait('#home-feed a.hashtag');check(!requests.length,'idle');
 window.scrollTo(0,120);await sleep(100);const y=scrollY;
 link.click();await wait('.user-page a.hashtag');check(decodeURIComponent(location.hash)==='#秋田','fragment');
 (await wait('.user-page__more button')).click();
 await wait('.article-body a.hashtag');check(document.querySelectorAll('.article-body a.hashtag').length===1,'markdown');
 const reveal=await wait('.content-warning button');
 check(!find('a[href="/#hidden"]'),'CW hidden');reveal.click();await wait('a[href="/#hidden"]');
 find('.user-page a[href="/#nostr"]')!.click();await wait('.user-page [role=status]');
 history.back();await wait('.article-body a.hashtag');await sleep(400);
 check(aborted&&requests.length===3&&find('.hashtag-title')?.textContent==='#秋田','cancel/cache');
 history.back();await sleep(150);check(!find('.user-page')&&Math.abs(scrollY-y)<2,'back scroll '+scrollY+' expected '+y);
 history.forward();await wait('.article-body a.hashtag');
 const colors=[];
 for(const theme of ['off','on']){
  document.documentElement.dataset.kotatsu=theme;
  find('.kotatsu-background')?.classList.toggle('is-active',theme==='on');
  await sleep(80);
  const btn=find('.page-navigation button')!,a=find('.user-page a.hashtag')!;
  const external=find('.article-body a[target]')!;
  if(theme==='on')check(getComputedStyle(external).color===getComputedStyle(a).color,'article theme');
  colors.push(getComputedStyle(a).color+' '+getComputedStyle(btn).backgroundColor);
  check(getComputedStyle(btn).boxShadow!=='none'&&btn.getBoundingClientRect().right<innerWidth,'button');
 }
 check(colors[0]!==colors[1],'themes');
 if(normal){document.documentElement.dataset.kotatsu='off';find('.kotatsu-background')?.classList.remove('is-active');}
 out.textContent='PASS '+colors.join(' / ');
}
run().catch(e=>out.textContent='FAIL '+e);
