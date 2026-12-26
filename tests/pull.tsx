import {createRoot} from 'react-dom/client';
import {PullRefresh} from '../src/timeline/PullRefresh';
import '../src/styles/tokens.css';
import '../src/styles/base.css';
import '../src/styles/layout.css';
import '../src/styles/kotatsu.css';

const frame=()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())));
const check=(v:unknown,label:string)=>{if(!v)throw Error(label);};
async function run(){
 let calls=0,finish=()=>{};
 const refresh=()=>new Promise<void>(done=>{calls++;finish=done;});
 const root=createRoot(document.getElementById('root')!);
 const render=(enabled:boolean)=>root.render(<main className="home-with-tabs">
  {enabled&&<PullRefresh scope="home" refresh={refresh}/>}
  <div data-compose-inline>投稿フォーム</div>
  <div data-home-stream><div style={{background:"var(--color-card)",padding:12}}><p id="target">タイムライン</p>
  <label><input type="checkbox" defaultChecked/>自分宛ての返信をすべて表示</label><br/>
  <label><input type="checkbox"/>自分宛てのメンションをすべて表示</label><br/>
  <input type="checkbox" disabled defaultChecked/><input type="checkbox" disabled/>
  <button>操作</button><output/></div>
 </div></main>);
 render(true);await frame();
 const box=document.querySelector('input')!;
 document.documentElement.dataset.inputModality='keyboard';
 box.focus();
 for(let i=0;i<60&&!box.matches(':focus');i++)await frame();
 const normal=getComputedStyle(box).backgroundColor;
 document.documentElement.dataset.kotatsu='on';await frame();
 const warm=getComputedStyle(box).backgroundColor;
 check(normal!==warm&&getComputedStyle(box).appearance==='none','theme');
 check(getComputedStyle(box,'::after').content!=='none','check');
 check(getComputedStyle(document.querySelector('input:disabled')!).opacity==='0.5','disabled');
 check(document.activeElement===box&&getComputedStyle(box).outlineStyle!=='none','focus '+[document.hasFocus(),document.activeElement?.tagName,box.matches(':focus'),getComputedStyle(box).outline].join(' '));
 delete document.documentElement.dataset.inputModality;
 box.click();check(getComputedStyle(box).backgroundColor!==warm,'unchecked');box.click();
 if(!location.search.includes('warm'))delete document.documentElement.dataset.kotatsu;
 const send=(type:string,y:number,x=0,count=1,target='#target')=>{
  const event=new Event('touch'+type,{bubbles:true,cancelable:true});
  Object.assign(event,{touches:Array.from({length:count},(_,identifier)=>({identifier,clientX:x,clientY:y}))});
  document.querySelector(target)!.dispatchEvent(event);
 };
 function pull(y:number,x=0){send('start',0);send('move',y,x);send('end',y,x,0);}
 const spinner=document.querySelector<HTMLElement>('.pull-refresh')!;
 const bars=[...spinner.children];
 const visible=()=>bars.filter(bar=>getComputedStyle(bar).opacity==='1').length;
 const form=document.querySelector('[data-compose-inline]')!,stream=document.querySelector('[data-home-stream]')!;
 const top=(node:Element)=>node.getBoundingClientRect().top;
 const initial=top(form),first=top(stream);
 const settle=async()=>{await frame();await Promise.all(form.getAnimations().map(a=>a.finished));await frame();};
 send('start',0);send('move',40);await frame();
 const half=top(form)-initial;
 check(visible()===4&&half>0&&Math.abs(top(stream)-first-half)<1,'partial pull');
 send('move',80);await frame();
 const full=top(form)-initial,rect=spinner.getBoundingClientRect();
 check(visible()===8&&rect.width===28&&rect.bottom<=top(form)&&rect.top>=0,'ready in gap');
 check(full>half&&full<2*half,'rubber band');
 send('move',900);await frame();check(top(form)-initial<=112,'bounded');
 send('move',30);await frame();send('end',30,0,0);await settle();
 check(top(form)===initial&&getComputedStyle(spinner).opacity==='0','cancel settles');
 pull(50);pull(120,160);
 send('start',0);send('move',95);send('move',20);send('end',20,0,0);
 send('start',0);send('move',105);send('cancel',105);
 send('start',0);send('move',100,0,2);send('end',100,0,0);
 send('start',0,0,1,'button');send('move',100);send('end',100,0,0);
 check(!calls,'ignored gestures');
 pull(105);pull(105);await frame();
 check(calls===1&&document.querySelector('[data-busy=true]'),'single refresh');
 await settle();
 check(Math.abs(top(form)-initial-56)<1&&top(stream)-first===56,'busy gap');
 if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
  check(new Set(bars.map(b=>getComputedStyle(b).animationDelay)).size===8&&getComputedStyle(bars[0]).animationName==='pull-fade','staggered spinner');
 }
 finish();await settle();
 check(top(form)===initial&&getComputedStyle(stream).transform==='none','finished');
 render(false);await frame();pull(110);
 check(calls===1&&!document.documentElement.classList.contains('pull-enabled'),'inactive');
 render(true);await frame();send('start',0);send('move',95);await frame();
 document.querySelector('output')!.textContent='PASS '+normal+' / '+warm;
}
void run().catch(e=>{document.body.textContent='FAIL '+e.message;});
