import {StrictMode,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {App} from '../src/App';
import {TimelineStore,type Note} from '../src/timeline/store';
import {EventRepository,LookupError} from '../src/nostr/repository';
import '../src/styles/tokens.css';import '../src/styles/base.css';import '../src/styles/layout.css';import '../src/styles/post-card.css';
const id=(n:number)=>n.toString(16).padStart(64,'0');
const note=(n:number,content:string,parent?:number):Note=>({id:id(n),kind:1,pubkey:'a'.repeat(64),sig:'b'.repeat(128),created_at:1792591905+n,content,tags:parent?[['e',id(parent),'','reply']]:[]});
const a=note(1,'投稿A：会話のルート\n<script>alert("実行しない")</script>\nhttps://example.com/'+ 'long'.repeat(30));
const b=note(2,'投稿B：Aへの返信',1);
const c=note(3,'投稿C：Bへの返信',2);c.created_at+=1000;
const store=new TimelineStore(2000000000,['wss://fixture.example']);store.connection('wss://fixture.example','connected');
for(let n=4;n<40;n++)store.receive(note(n,`通常の投稿 ${n}\nスクロール位置の検証用です。\n本文を表示します。`));
store.receive(c);store.receive(note(100,'存在しない返信先の例',999));store.receive(note(101,'通信失敗の例',998));
const repo=new EventRepository(store.findEvent,(ref,signal)=>new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>{if(ref.id===a.id)resolve(a);else if(ref.id===b.id)resolve(b);else reject(new LookupError(ref.id===id(999)?'not-found':'network'));},300);
  signal.addEventListener('abort',()=>{clearTimeout(timeout);reject(new DOMException('Aborted','AbortError'));},{once:true});
}));
const frame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
function Fixture(){
  const [result,setResult]=useState('通信しない検証画面');
  async function scrollTest(){
    window.scrollTo(0,600);await frame();
    const badge=document.querySelector<HTMLButtonElement>('article[data-event-id="'+c.id+'"] .reply-badge')!;
    const anchor=document.querySelector('article[data-event-id="'+id(30)+'"]')!;
    const y=window.scrollY,top=anchor.getBoundingClientRect().top;
    badge.click();await frame();await frame();store.receive(note(200,'モーダル中の新着'));
    const close=document.querySelector<HTMLButtonElement>('dialog[open] button[aria-label="閉じる"]')!;
    const single=document.querySelectorAll('dialog[open]').length===1;close.click();await frame();await frame();
    setResult(`位置保持:${window.scrollY===y&&anchor.getBoundingClientRect().top===top?'PASS':'FAIL'} 単一モーダル:${single?'PASS':'FAIL'} / scrollY=${y}→${window.scrollY}, anchor=${top}→${anchor.getBoundingClientRect().top}`);
  }
  return <><App store={store} getEvent={repo.get}/><aside style={{position:'fixed',bottom:0,left:0,right:0,zIndex:30,padding:8,background:'white',fontSize:12}}><button onClick={scrollTest}>モーダル前後の位置を検証</button><output style={{display:'block'}}>{result}</output></aside></>;
}
const root=createRoot(document.getElementById('root')!);root.render(<StrictMode><Fixture/></StrictMode>);
if(import.meta.hot)import.meta.hot.dispose(()=>{root.unmount();repo.dispose();});
