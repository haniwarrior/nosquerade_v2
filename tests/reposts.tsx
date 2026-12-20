import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {seckeySigner} from '@rx-nostr/crypto';
import {bech32} from '@scure/base';
import {quotePresentation} from '../src/post/quote';
import {App} from '../src/App';
import {EventRepository,LookupError} from '../src/nostr/repository';
import {TimelineStore,type Note} from '../src/timeline/store';
import '../src/styles/tokens.css';import '../src/styles/base.css';import '../src/styles/layout.css';import '../src/styles/post-card.css';
const signer=seckeySigner('1'.repeat(64)),store=new TimelineStore(0,[]),targets=new Map<string,Note>();
const fetched:string[]=[];
const repository=new EventRepository(store.findEvent,async(reference,signal)=>{
  fetched.push(reference.id!);await new Promise<void>((resolve,reject)=>{const timer=setTimeout(resolve,80);signal.addEventListener('abort',()=>{clearTimeout(timer);reject(new DOMException('Aborted','AbortError'));},{once:true});});
  const note=targets.get(reference.id!);if(!note)throw new LookupError('not-found');return note;
});
const sleep=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
async function run(){
  const root=await signer.signEvent({kind:1,created_at:1,content:'返信ルート',tags:[]});targets.set(root.id,root);
  const original=await signer.signEvent({kind:1,created_at:2,content:'てすてす',tags:[['e',root.id,'','reply']]});
  const uri='nostr:'+bech32.encode('note',bech32.toWords(Uint8Array.from(original.id.match(/../g)!.map(v=>parseInt(v,16)))));
  const quoted=await signer.signEvent({kind:1,created_at:3,content:`1行目\n\n2行目\n${uri}\n\n`,tags:[['q',original.id]]});
  targets.set(original.id,original);targets.set(quoted.id,quoted);
  const repost=await signer.signEvent({kind:6,created_at:100,content:JSON.stringify(original),tags:[['e',original.id,'']]});
  const outerQuote=await signer.signEvent({kind:1,created_at:99,content:'従来のQuote',tags:[['q',quoted.id]]});
  const nested=await signer.signEvent({kind:6,created_at:98,content:JSON.stringify(quoted),tags:[['e',quoted.id,'']]});
  const missing=await signer.signEvent({kind:6,created_at:97,content:'broken JSON',tags:[['e','f'.repeat(64),'']]});
  const long=await signer.signEvent({kind:1,created_at:4,content:'長文の引用元。'.repeat(100)+'\n最後の行',tags:[]});
  const longRepost=await signer.signEvent({kind:6,created_at:96,content:JSON.stringify(long),tags:[['e',long.id,'']]});
  [repost,outerQuote,nested,missing,longRepost].forEach(store.receive);
  const check=(value:unknown,message:string)=>{if(!value)throw Error(message);};
  const wait=async(fn:()=>unknown)=>{for(let i=0;i<200;i++){if(fn())return;await sleep(20);}throw Error('UI wait timed out');};
  async function test(){
    const status=document.getElementById('result')!;
    try{
      window.scrollTo(0,0);
      const article=document.querySelector(`[data-event-id="${repost.id}"]`)!;
      await wait(()=>article.querySelector('.quote-card .post-body'));
      const inner=article.querySelector<HTMLElement>('.quote-card')!;
      check(inner.tagName==='DIV'&&!inner.hasAttribute('tabindex')&&!inner.hasAttribute('role')&&!inner.onclick,'inner must be non-interactive');
      inner.click();check(!document.querySelector('dialog[open]'),'inner must not open modal');
      const selection=window.getSelection()!,range=document.createRange();range.selectNodeContents(inner.querySelector('.post-body')!);selection.removeAllRanges();selection.addRange(range);check(selection.toString()==='てすてす','inner text must be selectable');selection.removeAllRanges();
      check(inner.getBoundingClientRect().height<110,'short inner card must not have fixed minimum height');
      check(!fetched.includes(original.id),'valid embedded original must not fetch');
      article.querySelector<HTMLButtonElement>('.repost-badge')!.click();
      await wait(()=>document.querySelector('dialog[open] .post-body')?.textContent==='てすてす');
      check(document.querySelector('#post-modal-title')?.textContent==='リポスト元の投稿','modal must show repost original');
      document.querySelector<HTMLButtonElement>('dialog .reply-badge')!.click();
      await wait(()=>document.querySelector('dialog .post-body')?.textContent==='返信ルート');
      document.querySelector<HTMLButtonElement>('.post-modal__back')!.click();await wait(()=>document.querySelector('dialog .post-body')?.textContent==='てすてす');
      document.querySelector<HTMLButtonElement>('.post-modal__close')!.click();await wait(()=>!document.querySelector('dialog[open]'));
      const q=document.querySelector(`[data-event-id="${outerQuote.id}"]`)!;q.scrollIntoView();
      await wait(()=>q.querySelector('.quote-card .post-body'));
      check(q.querySelector('.quote-card .post-body')!.textContent==='1行目\n\n2行目\n参照イベントを表示\n\n','inner quote formatting with nested link');
      q.querySelector<HTMLElement>('.quote-card')!.click();check(!document.querySelector('dialog[open]'),'quote inner must not open modal');
      // Let the previous modal's deferred feed restoration finish before recording the new anchor.
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      q.scrollIntoView({block:'center',behavior:'instant'});
      const saved=window.scrollY;q.querySelector<HTMLButtonElement>('.quote-badge')!.click();await wait(()=>document.querySelector('dialog .post-body')?.textContent===quotePresentation(quoted).content);
      document.querySelector<HTMLButtonElement>('.post-modal__close')!.click();await wait(()=>!document.querySelector('dialog[open]'));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));check(Math.abs(window.scrollY-saved)<2,'scroll restored '+saved+' to '+window.scrollY);
      const n=document.querySelector(`[data-event-id="${nested.id}"]`)!;n.scrollIntoView();await wait(()=>n.querySelector('.quote-card .post-body'));check(n.querySelectorAll('.quote-card').length===1,'no recursive preview');
      const fail=document.querySelector(`[data-event-id="${missing.id}"]`)!;fail.scrollIntoView();await wait(()=>fail.textContent?.includes('元投稿の投稿が見つかりませんでした。'));
      const l=document.querySelector(`[data-event-id="${longRepost.id}"]`)!;l.scrollIntoView();await wait(()=>l.querySelector('.quote-card .post-body'));const longBody=l.querySelector<HTMLElement>('.post-body')!;if(longBody.dataset.bodyMode==='collapsed'){longBody.querySelector<HTMLButtonElement>('button')!.click();await wait(()=>longBody.dataset.bodyMode==='expanded');}check([...longBody.querySelectorAll('[data-body-token]')].map(n=>n.textContent).join('')===long.content,'long body intact');
      status.textContent='UI検証成功：バッジ・表示専用カード・文字選択・埋め込みREQなし・Reply/戻る・Quote整形・1段表示・失敗状態・長文・スクロール復元';
      window.scrollTo(0,0);
    }catch(e){status.textContent='UI検証失敗：'+String(e);}
  }
  const ui=createRoot(document.getElementById('root')!);
  ui.render(<StrictMode><App store={store} getEvent={repository.get} getQuote={repository.getPreview}/><aside style={{position:'fixed',bottom:0,background:'white',zIndex:30,fontSize:11}}><button onClick={()=>void test()}>UI自動検証</button><span id="result">通信しないRepost検証</span></aside></StrictMode>);
  if(new URLSearchParams(location.search).has('run'))setTimeout(()=>void test(),500);
  if(import.meta.hot)import.meta.hot.dispose(()=>{ui.unmount();repository.dispose();});
}
void run();
