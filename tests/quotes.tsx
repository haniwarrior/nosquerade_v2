import {StrictMode,useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {bech32} from '@scure/base';
import {App} from '../src/App';
import {TimelineStore,type Note} from '../src/timeline/store';
import {EventRepository,LookupError} from '../src/nostr/repository';
import '../src/styles/tokens.css';import '../src/styles/base.css';import '../src/styles/layout.css';import '../src/styles/post-card.css';
const id=(n:number)=>n.toString(16).padStart(64,'0');
const note=(n:number,content:string,tags:string[][]=[]):Note=>({id:id(n),pubkey:'a'.repeat(64),sig:'b'.repeat(128),kind:1,created_at:1792569763,content,tags});
const uri='nostr:'+bech32.encode('note',bech32.toWords(Uint8Array.from(id(2).match(/../g)!.map(v=>parseInt(v,16)))));
const targets=new Map<string,Note>([[id(1),note(1,'返信のルート投稿')],[id(2),note(2,'テステスト',[['e',id(1),'','reply']])],[id(4),note(4,'引用元もQuoteですが、内側には再帰表示しません。\n'+uri,[['q',id(2)]])]]);
const store=new TimelineStore(2000000000,['wss://working.example','wss://offline.example']);store.connection('wss://working.example','connected');store.connection('wss://offline.example','error');
store.setTimelineReports([{url:'wss://offline.example',totalAuthors:2,parts:1,sent:0,confirmed:0,failedAuthors:2,waitingAuthors:0,error:'この通信警告はタイムラインに出しません。'}]);
const entries=[note(99,'Primal互換引用\n'+uri,[['e',id(2),'','mention']]),note(100,'おっ？！ '+uri,[['q',id(2)]]),note(101,'取得失敗でも、この外側の投稿は読み続けられます。',[['q',id(3)]]),note(102,'ReplyとQuoteを別々に操作できます。',[['q',id(2)],['e',id(1),'','reply']]),note(103,'内側の引用は1段です。',[['q',id(4)]])];
for(let n=0;n<20;n++){targets.set(id(300+n),note(300+n,`画面内に入った時だけ取得する引用元 ${n+1}`));entries.push(note(110+n,`遅延取得の検証 ${n+1}`,[['q',id(300+n)]]));}
entries.forEach((event,index)=>store.receive({...event,created_at:1792569763-index}));
let started=0,active=0,peak=0;
const repository=new EventRepository(store.findEvent,(reference,signal)=>new Promise((resolve,reject)=>{
  started++;active++;peak=Math.max(peak,active);let done=false;
  const finish=(fn:()=>void)=>{if(done)return;done=true;active--;clearTimeout(timer);signal.removeEventListener('abort',cancel);fn();};
  const cancel=()=>finish(()=>reject(new DOMException('Aborted','AbortError')));
  const timer=setTimeout(()=>finish(()=>{const event=targets.get(reference.id!);if(event)resolve(event);else reject(new LookupError('not-found'));}),250);
  signal.addEventListener('abort',cancel,{once:true});
}));
function Fixture(){
  const [position,setPosition]=useState(0),[saved,setSaved]=useState<number>(),[result,setResult]=useState('');
  useEffect(()=>{const update=()=>setPosition(window.scrollY);window.addEventListener('scroll',update);return ()=>window.removeEventListener('scroll',update);},[]);
  return <><App store={store} getEvent={repository.get} getQuote={repository.getPreview}/><aside style={{position:'fixed',bottom:0,left:0,right:0,zIndex:20,padding:4,background:'#fff',fontSize:11}}>
    通信しない検証：取得開始{started}・現在{active}・最大{peak} / scrollY={position} <button onClick={()=>setSaved(window.scrollY)}>位置を記録</button><button onClick={()=>setResult(saved===window.scrollY?'位置保持OK':`差分 ${window.scrollY-(saved??0)}`)}>位置保持を検証</button> {result}
  </aside></>;
}
const root=createRoot(document.getElementById('root')!);root.render(<StrictMode><Fixture/></StrictMode>);
if(import.meta.hot)import.meta.hot.dispose(()=>{root.unmount();repository.dispose();});
