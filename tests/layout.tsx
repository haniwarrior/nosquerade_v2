import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {seckeySigner} from '@rx-nostr/crypto';
import {bech32} from '@scure/base';
import {App} from '../src/App';
import {TimelineStore,type Note} from '../src/timeline/store';
import {EventRepository,LookupError} from '../src/nostr/repository';
import {ProfileRepository} from '../src/profile/repository';
import '../src/styles/tokens.css';import '../src/styles/base.css';import '../src/styles/layout.css';import '../src/styles/post-card.css';
const signer=seckeySigner('1'.repeat(64)),store=new TimelineStore(0,[]),targets=new Map<string,Note>();
let eventRequests=0,profileRequests=0,released=false,releaseProfile:(()=>void)|undefined;
const events=new EventRepository(store.findEvent,async(ref)=>{eventRequests++;const note=targets.get(ref.id!);if(!note)throw new LookupError('not-found');return note;});
const profiles=new ProfileRepository(async(_ref,signal)=>{profileRequests++;if(!released)await new Promise<void>((resolve,reject)=>{releaseProfile=resolve;signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true});});return '表示名の解決後も折り返しを再計算します';});
const wait=async(fn:()=>unknown,label='wait')=>{for(let n=0;n<300;n++){if(fn())return;await new Promise(r=>setTimeout(r,20));}throw Error(label);};
const profile='nostr:'+bech32.encode('npub',bech32.toWords(new Uint8Array(32).fill(1)));
const long='BEGIN 先頭\n'+profile+' :cat:\n'+Array.from({length:100},(_,i)=>`${i}: 日本語と English words の本文🙂を折り返します。${i===50?' https://example.org/hidden-middle?full=1':''}`).join('\n')+'\nEND 最後の本文';
const emoji=[['emoji','cat','https://github.githubassets.com/favicons/favicon.png']];
async function setup(){
  const rootNote=await signer.signEvent({kind:1,created_at:1,content:'短い返信のルート',tags:[]});targets.set(rootNote.id,rootNote);
  const parent=await signer.signEvent({kind:1,created_at:2,content:long,tags:[...emoji,['e',rootNote.id,'','reply']]});targets.set(parent.id,parent);
  const noteUri='nostr:'+bech32.encode('note',bech32.toWords(Uint8Array.from(parent.id.match(/../g)!.map(v=>parseInt(v,16)))));
  const short=await signer.signEvent({kind:1,created_at:110,content:'短文は省略しません。',tags:[]});
  const ordinary=await signer.signEvent({kind:1,created_at:109,content:long,tags:emoji});
  const quote=await signer.signEvent({kind:1,created_at:108,content:long+'\n'+noteUri,tags:[...emoji,['q',parent.id],['e',rootNote.id,'','reply']]});
  const repost=await signer.signEvent({kind:6,created_at:107,content:JSON.stringify(parent),tags:[['e',parent.id,'']]});
  const urls=await signer.signEvent({kind:1,created_at:106,content:'行末に置く文章の続き https://image.nostr.build/photo.jpg https://example.com/v.mp4 https://example.com/article/12345\nhttps://'+('verylongdomain'.repeat(12))+'.com/a',tags:[]});
  [short,ordinary,quote,repost,urls].forEach(store.receive);
  const check=(v:unknown,label:string)=>{if(!v)throw Error(label);};
  const article=(id:string)=>document.querySelector<HTMLElement>(`section[aria-label="タイムライン"] [data-event-id="${id}"]`)!;
  const body=(id:string)=>article(id).querySelector<HTMLElement>('.post-body')!;
  const budget=()=> (window.visualViewport?.height??innerHeight)/3;
  const checkFooter=(card:HTMLElement)=>{
    const footer=card.querySelector<HTMLElement>(':scope > .post-card__footer')!;
    check(footer&&card.querySelectorAll('.post-card__footer').length===1,'one outer footer');
    const controls=[...footer.querySelectorAll<HTMLElement>('[data-post-action]')];
    check(controls.map(c=>c.dataset.postAction).join(',')==='reply,repost,quote,like,reaction','footer action order');
    check(controls.slice(0,4).every(c=>c.tagName==='SPAN'&&!c.hasAttribute('tabindex')&&getComputedStyle(c).cursor==='default'),'display-only footer');
    const rects=controls.map(c=>c.getBoundingClientRect()),bounds=footer.getBoundingClientRect();
    check(rects.every(r=>Math.abs(r.height-24)<1&&r.left>=bounds.left-.5&&r.right<=bounds.right+.5),'footer size and bounds');
    check(rects.every(r=>Math.abs(r.top-rects[0].top)<.5)&&Math.abs(rects[4].right-bounds.right)<1,'four left one right');
    const gaps=rects.slice(1,4).map((r,i)=>r.left-rects[i].right);check(Math.max(...gaps)-Math.min(...gaps)<1,'equal left gaps');
    check(getComputedStyle(controls[0]).backgroundColor==='rgb(255, 255, 255)'&&getComputedStyle(controls[0]).boxShadow!=='none','legacy footer surface');
    check(footer.querySelectorAll('button').length===1&&controls[4].tagName==='BUTTON','only author button');
    return controls.slice(0,4);
  };

  async function test(){
    const result=document.getElementById('result')!;
    result.textContent='検証中';
    try{
      window.scrollTo(0,0);await wait(()=>body(ordinary.id)?.dataset.bodyMode==='collapsed','ordinary collapsed');
      const mention=article(ordinary.id).querySelector<HTMLElement>('.mention-badge')!;check(mention?.tagName==='BUTTON'&&mention.textContent==='@ Mention'&&!mention.hasAttribute('tabindex'),'display only mention before profile resolution');check(getComputedStyle(mention).color==='rgb(5, 150, 105)'&&getComputedStyle(mention).backgroundColor==='rgb(236, 253, 245)'&&getComputedStyle(mention).cursor==='pointer','legacy mention appearance');
      const footerRequests=eventRequests,urlBefore=location.href;for(const card of [article(short.id),article(ordinary.id)])for(const control of checkFooter(card))control.click();check(eventRequests===footerRequests&&location.href===urlBefore&&!document.querySelector('dialog[open]'),'footer click has no effects');
      check(!body(short.id).querySelector('.post-body__toggle'),'short has no control');check(body(short.id).textContent==='短文は省略しません。','short text unchanged');
      const normal=body(ordinary.id);check(normal.getBoundingClientRect().height<=budget()+1,'collapsed fits 1/3');check(normal.textContent?.includes('BEGIN')&&normal.textContent?.includes('END'),'head and tail retained');
      check(!normal.textContent?.includes('50: 日本語'),'middle omitted');check(!normal.querySelector('a[href*="hidden-middle"]'),'omitted URL absent from DOM');check(normal.querySelector('.post-body__head')!.compareDocumentPosition(normal.querySelector('.post-body__toggle')!)&Node.DOCUMENT_POSITION_FOLLOWING,'button after head');
      normal.scrollIntoView();await wait(()=>profileRequests>0,'profile started');
      const beforeEvent=eventRequests,beforeProfile=profileRequests,top=normal.getBoundingClientRect().top;
      normal.querySelector<HTMLButtonElement>('.post-body__toggle')!.click();await wait(()=>normal.dataset.bodyMode==='expanded','expanded');check(normal.textContent?.includes('50: 日本語'),'all middle text restored');check(normal.querySelector<HTMLAnchorElement>('a[href*="hidden-middle"]')?.href==='https://example.org/hidden-middle?full=1','expanded URL links to original');check(Math.abs(normal.getBoundingClientRect().top-top)<2,'expand does not jump');
      check(!normal.querySelector('.post-body__toggle')&&!normal.textContent?.includes('中間部分を省略しました。')&&!normal.textContent?.includes('折りたたむ'),'expanded has no controls or message');
      check(profileRequests===beforeProfile,'pending profile not restarted');released=true;releaseProfile?.();await wait(()=>normal.textContent?.includes('@表示名'),'resolved name');
      check(normal.dataset.bodyMode==='expanded'&&!normal.querySelector('.post-body__toggle'),'resolution retains full body');
      check(eventRequests===beforeEvent&&profileRequests===beforeProfile,'no refetch during expansion');check(article(ordinary.id).querySelector('.mention-badge')===mention,'mention stable through expansion and profile result');mention.click();await wait(()=>document.querySelector('.user-info[open]'),'mention opens user info');document.querySelector<HTMLButtonElement>('.user-info__close')!.click();await wait(()=>!document.querySelector('.user-info[open]'));
      const q=article(quote.id);q.scrollIntoView();await wait(()=>q.querySelector('.quote-card .post-body[data-body-mode="collapsed"]'),'inner quote collapsed');
      check(body(quote.id).dataset.bodyMode==='collapsed','outer quote independently collapsed');check(q.querySelectorAll(':scope > .post-top .mention-badge').length===1&&q.querySelectorAll(':scope > .post-top .post-badges > *').length===3,'Reply Quote Mention coexist');check(!q.querySelector('.quote-card .mention-badge'),'no inner quote badge');checkFooter(q);check(!q.querySelector('.quote-card .post-card__footer'),'no inner quote footer');const qb=q.querySelector<HTMLElement>('.post-badges')!;check(qb.getBoundingClientRect().right<=q.getBoundingClientRect().right&&[...qb.children].every(b=>b.getBoundingClientRect().right<=q.getBoundingClientRect().right&&b.getBoundingClientRect().left>=q.getBoundingClientRect().left),'badges do not overflow');
      const inner=q.querySelector<HTMLElement>('.quote-card .post-body')!;check(inner.getBoundingClientRect().height<=budget()+1,'quote inner fits');inner.querySelector<HTMLButtonElement>('.post-body__toggle')!.click();await wait(()=>inner.dataset.bodyMode==='expanded');check(!inner.querySelector('.post-body__toggle')&&!inner.textContent?.includes('折りたたむ'),'inner has no collapse control');check(!document.querySelector('dialog[open]'),'inner expands without modal');check(body(quote.id).dataset.bodyMode==='collapsed','independent state');
      const r=article(repost.id);r.scrollIntoView();await wait(()=>r.querySelector('.quote-card .post-body[data-body-mode="collapsed"]'),'repost collapsed');check(!r.querySelector('.mention-badge'),'no repost or inner badge');checkFooter(r);check(!r.querySelector('.quote-card .post-card__footer'),'no inner repost footer');const repostBody=r.querySelector<HTMLElement>('.quote-card .post-body')!;repostBody.querySelector<HTMLButtonElement>('.post-body__toggle')!.click();await wait(()=>repostBody.dataset.bodyMode==='expanded');check(!repostBody.querySelector('.post-body__toggle'),'repost has no collapse control');check(!document.querySelector('dialog[open]'),'repost expands without modal');
      const u=article(urls.id);u.scrollIntoView();const linkNodes=[...u.querySelectorAll<HTMLElement>('.post-url')];check(linkNodes.length===4,'all URLs');for(const node of linkNodes){check(getComputedStyle(node).display==='inline-block'&&getComputedStyle(node).whiteSpace==='nowrap','URL atom');check(node.getBoundingClientRect().width<=body(urls.id).getBoundingClientRect().width+1,'URL width bounded');}check(u.querySelectorAll('a.post-url').length===2,'only web URLs link');
      q.scrollIntoView();const timelineY=window.scrollY;q.querySelector<HTMLButtonElement>('.quote-badge')!.click();await wait(()=>document.querySelector('dialog[open] .post-body[data-body-mode="full"]'),'detail full');
      const dialog=document.querySelector<HTMLDialogElement>('dialog[open]')!,scroll=dialog.querySelector<HTMLElement>('.post-card__content')!,header=dialog.querySelector<HTMLElement>('.post-modal__toolbar')!,footer=dialog.querySelector<HTMLElement>('.post-card__footer')!;
      check(!dialog.querySelector('.post-body__toggle'),'no modal truncation');check(!header.querySelector('time')&&dialog.querySelector('.post-top time'),'date stays in card');check(header.querySelector(':scope > h2'),'original header structure');check(getComputedStyle(header).borderBottomWidth==='0px','no new header rule');check(getComputedStyle(dialog.querySelector('.post-modal__content')!).paddingLeft==='16px'&&getComputedStyle(dialog.querySelector('.post-modal__content')!).paddingBottom==='16px','original padding');check(dialog.querySelectorAll('.post-modal__content > .post-card').length===1,'one card layer');check(q.querySelector('.quote-badge')?.textContent==='“ ” Quote','quote symbols');check(dialog.querySelector('.reply-badge')?.textContent==='↩\uFE0E Reply','reply text selector');check(dialog.querySelector('.post-top .mention-badge')?.textContent==='@ Mention','detail mention');
      const card=dialog.querySelector<HTMLElement>('.post-card--detail')!,postHeader=card.querySelector<HTMLElement>('.post-top')!,outer=dialog.querySelector<HTMLElement>('.post-modal__content')!;
      for(const control of checkFooter(card))control.click();check(dialog.open&&dialog.querySelector('.post-body')?.textContent?.includes('BEGIN'),'detail footer has no effect');
      const h=header.getBoundingClientRect().top,f=footer.getBoundingClientRect().top,ph=postHeader.getBoundingClientRect().top;
      const badgePositions=[...postHeader.querySelectorAll('.post-badges > *')].map(b=>b.getBoundingClientRect().top);scroll.scrollTop=scroll.scrollHeight;await new Promise(r=>requestAnimationFrame(r));const saved=scroll.scrollTop;
      check(saved>0&&Math.abs(scroll.scrollHeight-scroll.clientHeight-saved)<2,'body reaches end');check(scroll.querySelector('.post-body')?.textContent?.includes('END 最後の本文'),'end text present');const walker=document.createTreeWalker(scroll.querySelector('.post-body')!,NodeFilter.SHOW_TEXT);let last:Text|undefined;while(walker.nextNode())last=walker.currentNode as Text;const endRange=document.createRange();endRange.setStart(last!,Math.max(0,last!.length-10));endRange.setEnd(last!,last!.length);check(endRange.getBoundingClientRect().bottom<=scroll.getBoundingClientRect().bottom+1,'last line visible');endRange.detach();check(header.getBoundingClientRect().top===h&&postHeader.getBoundingClientRect().top===ph&&footer.getBoundingClientRect().top===f,'title/post header/footer fixed');check([...postHeader.querySelectorAll('.post-badges > *')].every((b,i)=>b.getBoundingClientRect().top===badgePositions[i]),'badges fixed');check(dialog.scrollTop===0&&outer.scrollTop===0&&card.scrollTop===0,'outer and card never scroll');check(outer.scrollHeight<=outer.clientHeight+1&&card.scrollHeight<=card.clientHeight+1,'only body has scroll range');check(dialog.getBoundingClientRect().height<=(window.visualViewport?.height??innerHeight)+1,'modal fits');
      dialog.querySelector<HTMLButtonElement>('.reply-badge')!.click();await wait(()=>dialog.querySelector('.post-body')?.textContent==='短い返信のルート');check(dialog.querySelector<HTMLElement>('.post-card__content')!.scrollTop===0,'new target starts at top');check(dialog.getBoundingClientRect().height<innerHeight/2,'short modal compact');
      dialog.querySelector<HTMLButtonElement>('.post-modal__back')!.click();await wait(()=>dialog.querySelector('.post-body')?.textContent?.includes('BEGIN'));await new Promise(r=>requestAnimationFrame(r));check(Math.abs(dialog.querySelector<HTMLElement>('.post-card__content')!.scrollTop-saved)<2,'back restores modal scroll');
      const close=dialog.querySelector<HTMLButtonElement>('.post-modal__close')!;check(getComputedStyle(close).color!=='rgb(0, 122, 255)','neutral color');close.click();await wait(()=>!document.querySelector('dialog[open]'));check(Math.abs(window.scrollY-timelineY)<2,'timeline restored');
      const colored=getComputedStyle(q.querySelector('.quote-badge')!);check(colored.color==='rgb(220, 38, 38)','quote stays red');
      window.scrollTo(0,0);result.textContent=`${innerWidth}×${Math.round(window.visualViewport?.height??innerHeight)} UI検証成功：半分超で中間省略・1/3以内・先頭末尾・独立展開・展開後ボタンなし・旧モーダル配置・バッジ表記・通信増加なし・5操作フッター・左右配置・非操作・内側なし・Mention独立・表示専用・内側非表示・折返し・投稿日時・バッジ・フッター固定・本文だけ末尾までスクロール・戻る復元・短文・URL一体化・色維持・取得中の展開で再取得なし`;
    }catch(e){result.textContent='UI検証失敗：'+String(e);}
  }
  const root=createRoot(document.getElementById('root')!);root.render(<StrictMode><App store={store} getEvent={events.get} getQuote={events.getPreview} getProfile={profiles.get}/><aside style={{position:'fixed',bottom:0,left:0,right:0,zIndex:30,background:'white',fontSize:11}}><button onClick={()=>void test()}>長文UI自動検証</button><span id="result">Nostr通信なし。幅・高さ変更後にも実行できます。</span></aside></StrictMode>);
  if(new URLSearchParams(location.search).has('run'))setTimeout(()=>void test(),500);
  if(import.meta.hot)import.meta.hot.dispose(()=>{root.unmount();events.dispose();profiles.dispose();});
}
void setup();
