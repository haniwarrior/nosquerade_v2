import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../src/App';
import { TimelineStore, type Note } from '../src/timeline/store';
import '../src/styles/tokens.css';
import '../src/styles/base.css';
import '../src/styles/layout.css';
import '../src/styles/post-card.css';
const store = new TimelineStore(1000, []);
const make = (n:number):Note => ({id:n.toString(16).padStart(64,'0'),kind:1,pubkey:'a'.repeat(64),sig:'b'.repeat(128),created_at:n,content:`表示検証 ${n}\n日本語の本文と改行。 https://example.com/${'long'.repeat(40)}\n<script>alert('実行されない文字列')</script>`,tags:[]});
for(let i=1;i<=50;i++) store.receive(make(i));
let generation=1000;
let expected=1002;
const frame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
function Fixture(){
  const [report,setReport]=useState('検証待ち（通信なし）');
  async function check(){
    const first=++generation, second=++generation; expected=second;
    window.scrollTo(0,0); store.setAtTop(true);
    store.receive(make(first)); await frame(); await frame();
    const auto=document.querySelector('article')?.getAttribute('data-event-id')===make(first).id;
    window.scrollTo(0,600); await frame();
    // Real scroll event must set reading state, not a test-only direct call.
    const beforeY=window.scrollY;
    const anchor=document.querySelectorAll('article')[4];
    const before=anchor.getBoundingClientRect().top;
    const ids=Array.from(document.querySelectorAll('article')).map(el=>el.getAttribute('data-event-id'));
    store.receive(make(second));store.receive(make(second));await frame();await frame();
    const after=anchor.getBoundingClientRect().top;
    const frozen=beforeY===window.scrollY && before===after;
    const pending=store.getSnapshot().pendingCount===1;
    const same=JSON.stringify(ids)===JSON.stringify(Array.from(document.querySelectorAll('article')).map(el=>el.getAttribute('data-event-id')));
    const overflow=document.documentElement.scrollWidth>window.innerWidth;
    setReport(`自動追加:${auto?'PASS':'FAIL'} 位置保持:${frozen&&same?'PASS':'FAIL'} 新着重複排除:${pending?'PASS':'FAIL'} 横溢れ:${overflow?'FAIL':'PASS'} / scrollY=${beforeY}→${window.scrollY}, anchor=${before}→${after}`);
  }
  function accepted(){
    const good=window.scrollY===0 && store.getSnapshot().pendingCount===0 && document.querySelector('article')?.getAttribute('data-event-id')===make(expected).id;
    setReport(`新着ボタン反映:${good?'PASS':'FAIL'} / scrollY=${window.scrollY}`);
  }
  return <><App store={store}/><aside style={{position:'fixed',bottom:0,left:0,right:0,zIndex:30,background:'#fff',border:'1px solid #888',padding:8,fontSize:12}}><button onClick={check}>位置保持を検証</button> <button onClick={accepted}>反映結果を検証</button><output style={{display:'block'}}>{report}</output></aside></>;
}
const root=createRoot(document.getElementById('root')!);
root.render(<StrictMode><Fixture/></StrictMode>);
if(import.meta.hot) import.meta.hot.dispose(()=>root.unmount());
