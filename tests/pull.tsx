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
 const render=(enabled:boolean)=>root.render(<main className="home-with-tabs"><div>
  {enabled&&<PullRefresh scope="home" refresh={refresh}/>}
  <div style={{background:"var(--color-card)",padding:12}}><p id="target">タイムライン</p>
  <label><input type="checkbox" defaultChecked/>自分宛ての返信をすべて表示</label><br/>
  <label><input type="checkbox"/>自分宛てのメンションをすべて表示</label><br/>
  <input type="checkbox" disabled defaultChecked/><input type="checkbox" disabled/>
  <button>操作</button><output/></div>
 </div></main>);
 render(true);await frame();
 const box=document.querySelector('input')!;
 box.focus();
 const normal=getComputedStyle(box).backgroundColor;
 document.documentElement.dataset.kotatsu='on';await frame();
 const warm=getComputedStyle(box).backgroundColor;
 check(normal!==warm&&getComputedStyle(box).appearance==='none','theme');
 check(getComputedStyle(box,'::after').content!=='none','check');
 check(getComputedStyle(document.querySelector('input:disabled')!).opacity==='0.5','disabled');
 check(document.activeElement===box&&getComputedStyle(box).outlineStyle!=='none','focus');
 box.click();check(getComputedStyle(box).backgroundColor!==warm,'unchecked');box.click();
 if(!location.search.includes('warm'))delete document.documentElement.dataset.kotatsu;
 const send=(type:string,y:number,x=0,count=1,target='#target')=>{
  const event=new Event('touch'+type,{bubbles:true,cancelable:true});
  Object.assign(event,{touches:Array.from({length:count},(_,identifier)=>({identifier,clientX:x,clientY:y}))});
  document.querySelector(target)!.dispatchEvent(event);
 };
 function pull(y:number,x=0){send('start',0);send('move',y,x);send('end',y,x,0);}
 pull(50);pull(120,160);
 send('start',0);send('move',95);send('move',20);send('end',20,0,0);
 send('start',0);send('move',105);send('cancel',105);
 send('start',0);send('move',100,0,2);send('end',100,0,0);
 send('start',0,0,1,'button');send('move',100);send('end',100,0,0);
 check(!calls,'ignored gestures');
 pull(105);pull(105);await frame();
 check(calls===1&&document.querySelector('[data-busy=true]'),'single refresh');
 finish();await frame();
 render(false);await frame();pull(110);
 check(calls===1&&!document.documentElement.classList.contains('pull-enabled'),'inactive');
 render(true);await frame();send('start',0);send('move',95);await frame();
 document.querySelector('output')!.textContent='PASS '+normal+' / '+warm;
}
void run().catch(e=>{document.body.textContent='FAIL '+e.message;});
