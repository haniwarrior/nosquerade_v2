import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {bech32} from '@scure/base';
import {seckeySigner} from '@rx-nostr/crypto';
import {App} from '../src/App';
import {TimelineStore,type Note} from '../src/timeline/store';
import {EventRepository,LookupError} from '../src/nostr/repository';
import {ProfileRepository} from '../src/profile/repository';
import {shortNpub} from '../src/post/body';
import '../src/styles/tokens.css';import '../src/styles/base.css';import '../src/styles/layout.css';import '../src/styles/post-card.css';
const key=(n:number)=>n.toString(16).padStart(64,'0');
const uri=(n:number)=>'nostr:'+bech32.encode('nprofile',bech32.toWords(Uint8Array.from([0,32,...key(n).match(/../g)!.map(v=>parseInt(v,16))])));
const signer=seckeySigner('1'.repeat(64)),store=new TimelineStore(0,[]),notes=new Map<string,Note>();
const counts=new Map<string,number>();let released=false,unblock:(()=>void)|undefined;
const profiles=new ProfileRepository(async(ref,signal)=>{
  counts.set(ref.pubkey,(counts.get(ref.pubkey)??0)+1);
  if(ref.pubkey===key(1)&&!released)await new Promise<void>((resolve,reject)=>{unblock=resolve;signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true});});
  if(signal.aborted)throw new DOMException('Aborted','AbortError');
  if(ref.pubkey===key(3))throw Error('offline');
  return ref.pubkey===key(2)?'<img src=x onerror=alert(1)>':'alice';
});
const events=new EventRepository(store.findEvent,async(ref)=>{const event=notes.get(ref.id);if(!event)throw new LookupError('not-found');return event;});
const wait=async(fn:()=>unknown)=>{for(let i=0;i<300;i++){if(fn())return;await new Promise(r=>setTimeout(r,20));}throw Error('timeout');};
async function setup(){
  const icon='https://github.githubassets.com/favicons/favicon.png';
  const original=await signer.signEvent({kind:1,created_at:1,content:`内側の本文\n${uri(1)} :cat: https://example.org/inner.WEBP?x=1 https://example.org/inner/article?full=1#section`,tags:[['emoji','cat',icon]]});notes.set(original.id,original);
  const root=await signer.signEvent({kind:1,created_at:2,content:`返信元 ${uri(2)} :root: https://example.org/video.mp4 https://example.org/detail/article?full=1`,tags:[['emoji','root',icon]]});notes.set(root.id,root);
  const mixed=await signer.signEvent({kind:1,created_at:1000,content:`先頭  <b>HTMLではない</b>\n${uri(1)} ${uri(1)}\nhttps://aaa.com/photo.JPG?secret=1\nhttp://bbb.net/movie.mp4#x\nhttps://example.org/article/12345\nhttps://${'sub'.repeat(20)}.example.org/${'long'.repeat(30)}\n:cat: :missing: :Fail:\n${uri(2)}\n${uri(3)}`,tags:[['emoji','cat',icon],['emoji','Fail',icon+'?failure=1']]});
  const noteURI='nostr:'+bech32.encode('note',bech32.toWords(Uint8Array.from(original.id.match(/../g)!.map(v=>parseInt(v,16)))));
  const quote=await signer.signEvent({kind:1,created_at:999,content:'引用元のタグを使う\n'+noteURI,tags:[['q',original.id],['emoji','cat','https://other.example/WRONG.png']]});
  const repost=await signer.signEvent({kind:6,created_at:998,content:JSON.stringify(original),tags:[['e',original.id,'']]});
  const reply=await signer.signEvent({kind:1,created_at:997,content:'Replyから同じ本文変換を確認',tags:[['e',root.id,'','reply']]});
  [mixed,quote,repost,reply].forEach(store.receive);
  for(let i=0;i<14;i++)store.receive(await signer.signEvent({kind:1,created_at:996-i,content:`スクロール保持の検証 ${i}\n`+'複数行\n'.repeat(5),tags:[]}));
  const far=await signer.signEvent({kind:1,created_at:900,content:'画面外は取得しない '+uri(9),tags:[]});store.receive(far);
  function check(v:unknown,label:string){if(!v)throw Error(label);}
  async function test(){
    const result=document.getElementById('result')!;
    try{
      window.scrollTo(0,0);
      const article=document.querySelector(`[data-event-id="${mixed.id}"]`)!;
      await wait(()=>article.querySelector('.post-body:not([data-body-mode="measuring"])'));
      const body=article.querySelector<HTMLElement>('.post-body')!;if(body.dataset.bodyMode==='collapsed'){body.querySelector<HTMLButtonElement>('button')!.click();await wait(()=>body.dataset.bodyMode==='expanded');}
      check(!counts.has(key(9)),'offscreen profile must not fetch');
      if(!released)check(article.textContent?.includes(shortNpub(key(1))),'loading fallback must remain readable');
      released=true;unblock?.();await wait(()=>article.textContent?.includes('@alice'));
      article.querySelectorAll('.post-profile')[2]?.scrollIntoView({block:'center'});
      await wait(()=>article.textContent?.includes('@<img src=x onerror=alert(1)>'));
      check(article.querySelectorAll('a.post-url').length===2&&!article.querySelector('.post-body button:not(.post-body__toggle)'),'only web URLs link');check(!article.querySelector('b,script,img[src="x"]'),'HTML must be plain text');
      check(article.textContent?.includes(shortNpub(key(3))),'failure must show short npub');check(article.querySelector('.mention-badge')?.textContent==='💬 Mention','Mention survives failed profile');
      check(article.textContent?.includes('🖼️ aaa.com/...jpg')&&article.textContent?.includes('🎥 bbb.net/...mp4')&&article.textContent?.includes('🔗 example.org/...12345'),'URL classes');
      const links=[...article.querySelectorAll<HTMLAnchorElement>('a.post-url')];for(const link of links){check(link.target==='_blank'&&link.rel==='noopener noreferrer','safe link attributes');check(link.textContent?.startsWith('🔗 '),'only web anchors');}
      const cancelledClick=(link:HTMLAnchorElement)=>{const stop=(event:MouseEvent)=>event.preventDefault();link.addEventListener('click',stop,{once:true});link.click();};
      check(links[0].href==='https://example.org/article/12345','full href');cancelledClick(links[0]);check(!document.querySelector('dialog[open]'),'web click does not open detail');
      check(!article.textContent?.includes('secret=1')&&article.textContent?.includes('先頭  <b>HTMLではない</b>\n'),'text and newlines');
      check(counts.get(key(1))===1,'same pubkey dedup');
      check(document.documentElement.scrollWidth<=document.documentElement.clientWidth+1,'no horizontal overflow');
      const emoji=article.querySelector<HTMLImageElement>('img[alt=":Fail:"]')!;check(emoji?.loading==='lazy','emoji lazy');emoji.dispatchEvent(new Event('error'));await wait(()=>!article.querySelector('img[alt=":Fail:"]'));check(article.textContent?.includes(':Fail:'),'failed image must return shortcode');
      const q=document.querySelector(`[data-event-id="${quote.id}"]`)!;q.scrollIntoView();await wait(()=>q.querySelector('.quote-card .post-body'));
      check(q.querySelector('.quote-card img')?.getAttribute('alt')===':cat:','inner own tags');
      const inner=q.querySelector<HTMLElement>('.quote-card')!;const innerLink=inner.querySelector<HTMLAnchorElement>('a.post-url')!;check(innerLink?.href==='https://example.org/inner/article?full=1#section','quote original href');cancelledClick(innerLink);check(!document.querySelector('dialog[open]'),'quote link no detail');check(inner.tagName==='DIV','display only');inner.click();check(!document.querySelector('dialog[open]'),'no click');
      const selection=window.getSelection()!,range=document.createRange();range.selectNodeContents(inner);selection.removeAllRanges();selection.addRange(range);check(selection.toString().includes('内側の本文'),'text selectable');selection.removeAllRanges();
      const r=document.querySelector(`[data-event-id="${repost.id}"]`)!;r.scrollIntoView();await wait(()=>r.querySelector('.quote-card .post-body'));check(r.querySelector('.quote-card .post-url')?.textContent==='🖼️ example.org/...webp','repost shared renderer');const repostLink=r.querySelector<HTMLAnchorElement>('.quote-card a.post-url')!;check(repostLink?.href===innerLink.href,'repost web link');cancelledClick(repostLink);check(!document.querySelector('dialog[open]'),'repost link no detail');
      const p=document.querySelector(`[data-event-id="${reply.id}"]`)!;p.scrollIntoView();const y=window.scrollY;p.querySelector<HTMLButtonElement>('.reply-badge')!.click();await wait(()=>document.querySelector('dialog .post-profile')?.textContent?.includes('@<img'));
      check(document.querySelector('dialog .post-url')?.textContent==='🎥 example.org/...mp4','reply detail renderer');check(document.querySelector<HTMLAnchorElement>('dialog a.post-url')?.href==='https://example.org/detail/article?full=1','detail web link');
      document.querySelector<HTMLButtonElement>('.post-modal__close')!.click();await wait(()=>!document.querySelector('dialog[open]'));check(Math.abs(window.scrollY-y)<2,'scroll restored');
      const off=document.querySelector(`[data-event-id="${far.id}"]`)!;off.scrollIntoView();await wait(()=>counts.get(key(9))===1);
      check(off.textContent?.includes('@alice'),'visible profile resolves');window.scrollTo(0,0);
      result.textContent='UI検証成功：名前・npub・失敗・HTML安全・Webリンク/安全属性/元URL/内側/詳細・URL分類・絵文字代替・元投稿タグ・表示専用・文字選択・Reply詳細・画面外抑制・スクロール保持';
    }catch(e){result.textContent='UI検証失敗：'+String(e);}
  }
  const rootUI=createRoot(document.getElementById('root')!);
  rootUI.render(<StrictMode><App store={store} getEvent={events.get} getQuote={events.getPreview} getProfile={profiles.get}/><aside style={{position:'fixed',bottom:0,background:'white',zIndex:30,fontSize:11}}><button onClick={()=>void test()}>本文UI自動検証</button><span id="result">Nostr通信なし・名前の取得は検証ボタンで完了</span></aside></StrictMode>);
  if(new URLSearchParams(location.search).has('run'))setTimeout(()=>void test(),500);
  if(import.meta.hot)import.meta.hot.dispose(()=>{rootUI.unmount();events.dispose();profiles.dispose();});
}
void setup();
