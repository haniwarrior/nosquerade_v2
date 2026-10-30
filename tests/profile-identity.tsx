import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ProfileUser} from '../src/components/ProfileUser';
import {UserInfoModal} from '../src/components/UserInfoModal';
import type {ProfileInfoLookup} from '../src/profile/query';
import type {ProfileInfo} from '../src/profile/data';
import '../src/styles/tokens.css';
import '../src/styles/base.css';
import '../src/styles/user-info.css';
import '../src/styles/kotatsu.css';
const key='79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798';
const listeners=new Set<()=>void>();let phase=0;
const info=():ProfileInfo=>({displayName:'表示名 :rabbit: '+ '長い名前'.repeat(30),name:'@user :rabbit:',nip05:phase===2?'new@example.com':'_@example.com',emojis:[['rabbit','https://emoji.example/rabbit.png']]});let current=info();
const lookup:ProfileInfoLookup=Object.assign(async()=>current,{peek:()=>current,subscribe:(_key:string,fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn);};}});
const pending:{signal:AbortSignal;resolve:(r:Response)=>void;url:string}[]=[];
// All NIP05 responses are local in-memory mocks; CSP blocks remote emoji images.
const originalFetch=globalThis.fetch;
globalThis.fetch=(input,options)=>String(input).startsWith('https://example.com/.well-known/nostr.json?')?new Promise(resolve=>pending.push({signal:options!.signal!,resolve,url:String(input)})):originalFetch(input,options);
function Page(){const [modal,setModal]=useState(false),[page,setPage]=useState(0),[show,setShow]=useState(true);
 return <><input aria-label="下書き" defaultValue="保持する本文"/><button onClick={()=>setModal(true)}>モーダル</button><button onClick={()=>{current={...current,nip05:"escape@example.com"};listeners.forEach(fn=>fn());setModal(true);}}>未完了モーダル</button><button onClick={()=>setPage(p=>1-p)}>ページ移動</button><button onClick={()=>setShow(s=>!s)}>一覧開閉</button><button onClick={()=>{document.documentElement.dataset.kotatsu='on';}}>こたつ</button>
 <div style={{width:'min(100%, 288px)'}}>{show&&<ul className="follow-list">{Array.from({length:15},(_,i)=><li className="user-info__row" key={page*15+i}><ProfileUser reference={{pubkey:key}} lookup={lookup}/></li>)}</ul>}</div>
 {modal&&<UserInfoModal references={[{pubkey:key}]} lookup={lookup} opener={null} onClose={()=>setModal(false)} onAcquire={()=>{}} onRelease={()=>{}}/>}<output id="result">検証中</output></>;
}
const root=createRoot(document.getElementById('root')!);root.render(<Page/>);
if(import.meta.hot)import.meta.hot.dispose(()=>{root.unmount();globalThis.fetch=originalFetch;listeners.clear();});
const wait=async(fn:()=>unknown)=>{for(let i=0;i<150;i++){if(fn())return;await new Promise(r=>setTimeout(r,20));}throw Error('wait timeout');};
const check=(value:unknown,message:string)=>{if(!value)throw Error(message);};
const button=(text:string)=>[...document.querySelectorAll('button')].find(b=>b.textContent===text)!;
async function run(){let step='pending';try{
 await wait(()=>document.querySelector('[data-verification="pending"]'));check(pending.length===1,'duplicate shared');check(document.querySelector('.user-info__displayname')?.textContent?.startsWith('表示名'),'first line');check(document.querySelector('.user-info__username')?.textContent?.startsWith('@user'),'second line');check(document.querySelector('.user-info__nip05')?.textContent==='example.com','root nip05');
 step='success';pending[0].resolve(new Response(JSON.stringify({names:{_:key}})));await wait(()=>document.querySelector('[data-verification="success"] .user-info__verified'));button('モーダル').click();await wait(()=>document.querySelector('.user-info[open] [data-verification="success"]'));
 step='updated failure';phase=2;current=info();listeners.forEach(fn=>fn());await wait(()=>pending.length===2);check(document.querySelector('.user-info[open] .user-info__nip05')?.textContent==='new@example.com','no old result for new nip05');check(document.querySelector('.user-info[open] [data-verification="pending"]'),'modal pending');check(document.querySelector('.user-info[open] .user-info__displayname')?.textContent?.includes('表示名'),'profile during pending');
 pending[1].resolve(new Response('{}'));await wait(()=>document.querySelector('.user-info[open] .user-info__nip05--failed'));check(!document.querySelector('.user-info[open] .user-info__verified'),'failure no check');document.querySelector<HTMLButtonElement>('.user-info__close')!.click();await wait(()=>!document.querySelector('.user-info[open]'));
 step='page and close';button('一覧開閉').click();await wait(()=>!document.querySelector('.follow-list'));phase=0;current={...info(),nip05:'pending@example.com'};button('モーダル').click();await wait(()=>pending.length===3);document.querySelector<HTMLButtonElement>('.user-info__close')!.click();await wait(()=>pending[2].signal.aborted);check(document.querySelector<HTMLInputElement>('input')?.value==='保持する本文','draft preserved');
 button('一覧開閉').click();await wait(()=>pending.length===4);button('ページ移動').click();await wait(()=>pending.length===5);check(pending[3].signal.aborted,'old page canceled');button('こたつ').click();await wait(()=>document.documentElement.dataset.kotatsu==='on');
 check(document.querySelectorAll('.follow-list li').length===15,'15 rows');check([...document.querySelectorAll('.user-info__names')].every(el=>el.scrollWidth<=el.clientWidth),'narrow layout');await wait(()=>!document.querySelector('.profile-emoji'));check(document.querySelector('.user-info__displayname')?.textContent?.includes(':rabbit:'),'failed image shortcode fallback');
 step='local image success';current={...current,emojis:[['rabbit',location.origin+'/icons/icon-192.png']]};listeners.forEach(fn=>fn());await wait(()=>[...document.querySelectorAll<HTMLImageElement>('.profile-emoji')].some(img=>img.complete&&img.naturalWidth>0));
 check([...document.querySelectorAll('.user-info__avatar')].every(el=>el.getBoundingClientRect().width===52&&el.getBoundingClientRect().height===52),'52px round avatars');
 pending[4].resolve(new Response(JSON.stringify({names:{pending:key}})));await wait(()=>document.querySelector('.user-info__verified'));check(getComputedStyle(document.querySelector('.profile-emoji')!).height=== '18px','inline emoji height');
 document.getElementById('result')!.textContent='成功：3行・検証中/成功/失敗・更新時の状態切替・共有通信・モーダル終了/ページ移動時キャンセル・画像失敗・15行・288px幅・こたつ・下書き維持';
 }catch(e){document.getElementById('result')!.textContent=`失敗 ${step}: ${e}`;}}
if(location.search.includes('run'))void run();
