import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {seckeySigner} from '@rx-nostr/crypto';
import {bech32} from '@scure/base';
import {App} from '../src/App';
import {AccountController} from '../src/account/controller';
import {Preferences} from '../src/account/preferences';
import {TimelineStore,type Note} from '../src/timeline/store';
import {EventRepository,LookupError} from '../src/nostr/repository';
import '../src/styles/tokens.css';import '../src/styles/base.css';import '../src/styles/layout.css';import '../src/styles/post-card.css';
const signer=seckeySigner('1'.repeat(64)),other=seckeySigner('2'.repeat(64));
const store=new TimelineStore(0,[]),targets=new Map<string,Note>();let lookups=0;const lookupIds=new Map<string,number>(),signals=new Map<string,AbortSignal>();const timeouts=new Set<string>();
const events=new EventRepository(store.findEvent,async(ref,signal)=>{signals.set(ref.id!,signal);lookups++;lookupIds.set(ref.id!,(lookupIds.get(ref.id!)??0)+1);await new Promise(r=>setTimeout(r,100));if(timeouts.has(ref.id!))throw new LookupError('timeout');const note=targets.get(ref.id!);if(!note)throw new LookupError('not-found');return note;});
const known=(id:string)=>events.peek(id)??store.findEvent(id);
const memory=new Map<string,string>();
const wait=async(fn:()=>unknown,label='wait')=>{for(let i=0;i<300;i++){if(fn())return;await new Promise(r=>setTimeout(r,20));}throw Error(label);};
const check=(value:unknown,label:string)=>{if(!value)throw Error(label);};
async function setup(){
  const self=await signer.getPublicKey(),elsewhere=await other.getPublicKey();
  const npub=(key:string)=>'nostr:'+bech32.encode('npub',bech32.toWords(Uint8Array.from(key.match(/../g)!.map(v=>parseInt(v,16)))));
  const sign=(content:string,tags:string[][]=[],kind=1,time=100)=>other.signEvent({kind,content,tags,created_at:time});
  const own=await signer.signEvent({kind:1,created_at:1,content:'自分宛Mentionを含む長文\n'+npub(self)+'\n'+'長い本文🙂\n'.repeat(100)+'最後の行',tags:[]});targets.set(own.id,own);
  const own2=await signer.signEvent({kind:1,created_at:2,content:'Repostの元投稿',tags:[]});targets.set(own2.id,own2);
  const own3=await signer.signEvent({kind:1,created_at:3,content:'Primalの元投稿',tags:[]});targets.set(own3.id,own3);
  const plain=await sign('通常投稿',[],1,120),notify=await sign('通知pタグのみ',[['p',self]],1,119);
  const mention=await sign(npub(self),[],1,118),otherMention=await sign(npub(elsewhere),[['p',self]],1,117);
  const reply=await sign('自分を含む返信スレッド',[['e',own.id,'','reply'],['p',self]],1,116);
  const quote=await sign('取得後に強調される引用',[['q',own.id]],1,115);
  const repost=await sign(JSON.stringify(own2),[['e',own2.id]],6,114);
  const link='nostr:'+bech32.encode('note',bech32.toWords(Uint8Array.from(own3.id.match(/../g)!.map(v=>parseInt(v,16)))));
  const primal=await sign('Primal形式\n'+link,[['e',own3.id,'','mention']],1,113);
  const reactions:Note[]=[];
  for(const [i,value]of ['+','','-','🔥','😂',':cat:',':fail:'].entries())reactions.push(await sign(value,[['e',own.id],['p',self],['emoji','cat','https://github.githubassets.com/favicons/favicon.png'],['emoji','fail','https://github.githubassets.com/favicons/favicon.png?fail=1']],7,110-i));
  const follow=await signer.signEvent({kind:3,created_at:1,content:'',tags:[]});
  const account=new AccountController({provider:()=>({getPublicKey:async()=>self,getRelays:async()=>({})}),preferences:new Preferences({getItem:k=>memory.get(k)??null,setItem:(k,v)=>{memory.set(k,v);},removeItem:k=>{memory.delete(k);}}),setRelays:()=>{},query:async()=>({event:follow,complete:true,responded:1,total:1})});
  const accountChanged=account.subscribe(()=>store.setReactionOwner(account.getSnapshot().pubkey,known));
  await account.login();await wait(()=>account.getSnapshot().follow.status==='ready');
  [...[plain,notify,mention,otherMention,reply,quote,repost,primal],...reactions].forEach(store.receive);
  const article=(id:string)=>document.querySelector<HTMLElement>(`section[aria-label="タイムライン"] [data-event-id="${id}"]`)!;
  const header=(id:string)=>article(id).querySelector<HTMLElement>('.post-top')!;
  async function test(){
    const result=document.getElementById('result')!;result.textContent='検証中';
    try{
      check(header(plain.id).dataset.state==='standard'&&header(notify.id).dataset.state==='standard'&&header(otherMention.id).dataset.state==='standard','unrelated stays standard');
      check(header(mention.id).dataset.state==='directed'&&header(reply.id).dataset.state==='directed','explicit mention and reply directed');
      for(const event of [quote,repost,primal]){
        const card=article(event.id);card.scrollIntoView();await wait(()=>header(event.id).dataset.state==='directed','resolved original updates header');
        check(getComputedStyle(header(event.id)).backgroundColor==='rgb(255, 247, 237)','legacy orange');check(getComputedStyle(card).backgroundColor==='rgb(255, 255, 255)'&&getComputedStyle(card.querySelector('.post-action')!).backgroundColor==='rgb(255, 255, 255)','card/footer surfaces unchanged');
        const inner=card.querySelector<HTMLElement>('.quote-card__time')!;check(getComputedStyle(inner).backgroundColor!=='rgb(255, 247, 237)','inner strip unchanged');
      }
      check(!lookupIds.has(own2.id)&&[...lookupIds.keys()].every(id=>id===own.id||id===own3.id),'only normal quote lookups, embedded repost no request: '+JSON.stringify([...lookupIds]));const afterPreviews=lookups;
      for(const [i,event]of reactions.entries()){
        const card=article(event.id);card.scrollIntoView();check(card.querySelector('.reaction-badge')?.textContent==='♡ Reaction','text reaction badge');check(card.querySelectorAll('.post-card__footer [data-post-action]').length===1&&!!card.querySelector('.post-card__footer [data-post-action="reaction"]'),'author-only reaction footer');
        check(header(event.id).dataset.state==='directed','reaction directed');
        if(i<5)check(card.querySelector('.reaction-body')?.textContent===['❤️','❤️','👎','🔥','😂'][i],'reaction value');
        if(i===5){await wait(()=>card.querySelector<HTMLImageElement>('img')?.getAttribute('src'),'custom emoji loads when visible');check(card.querySelector<HTMLImageElement>('img')?.alt===':cat:','own emoji tag');}
        if(i===6){await wait(()=>card.querySelector('img'));card.querySelector('img')!.dispatchEvent(new Event('error'));await wait(()=>card.querySelector('.reaction-body')?.textContent===':fail:','emoji fallback');}
        card.querySelector<HTMLElement>('.reaction-body')!.click();check(!document.querySelector('dialog[open]'),'reaction body no modal');
        const before=lookups,y=window.scrollY;card.querySelector<HTMLButtonElement>('.reaction-badge')!.click();
        await wait(()=>document.querySelector(`dialog[open] [data-event-id="${own.id}"]`),'reaction opens target');
        check(document.querySelector('#post-modal-title')?.textContent==='リアクション対象の投稿','reaction title');check(lookups===before,'reaction cached no request');
        document.querySelector<HTMLButtonElement>('dialog[open] .post-modal__close')!.click();await wait(()=>!document.querySelector('dialog[open]'));check(Math.abs(window.scrollY-y)<2,'reaction scroll restored');
        check(card.scrollWidth<=card.clientWidth+1,'reaction no overflow');
      }
      const q=article(quote.id);q.scrollIntoView();const y=window.scrollY;q.querySelector<HTMLButtonElement>('.quote-badge')!.click();await wait(()=>document.querySelector('dialog[open] .post-top[data-state="directed"]'),'detail same directed result');
      const dialog=document.querySelector<HTMLDialogElement>('dialog[open]')!,body=dialog.querySelector<HTMLElement>('.post-card__content')!,top=dialog.querySelector<HTMLElement>('.post-top')!,footer=dialog.querySelector<HTMLElement>('.post-card__footer')!;
      const a=top.getBoundingClientRect().top,b=footer.getBoundingClientRect().top;body.scrollTop=body.scrollHeight;await new Promise(r=>requestAnimationFrame(r));check(body.scrollTop>0&&top.getBoundingClientRect().top===a&&footer.getBoundingClientRect().top===b,'detail fixed header/footer');
      check(!dialog.querySelector('.post-body__toggle'),'detail full');dialog.querySelector<HTMLButtonElement>('.post-modal__close')!.click();await wait(()=>!document.querySelector('dialog[open]'));check(Math.abs(window.scrollY-y)<2,'timeline restored');
      check(lookups===afterPreviews,'no directed-only requests');check(getComputedStyle(article(quote.id).querySelector('.quote-badge')!).color==='rgb(220, 38, 38)'&&getComputedStyle(article(repost.id).querySelector('.repost-badge')!).color==='rgb(124, 58, 237)','badge colors unchanged');
      const navigable=await signer.signEvent({kind:1,created_at:4,content:'Reactionから開く未取得の投稿',tags:[['e',own2.id,'','reply'],['q',own3.id]]});targets.set(navigable.id,navigable);
      const detailReaction=await sign('+',[['e',navigable.id],['p',self]],7,112);store.receive(detailReaction);store.revealPending();await wait(()=>article(detailReaction.id));
      const rc=article(detailReaction.id);rc.scrollIntoView();const ry=window.scrollY,before=lookups;check(!lookupIds.has(navigable.id),'no reaction prefetch');rc.querySelector<HTMLButtonElement>('.reaction-badge')!.click();
      await wait(()=>document.querySelector(`dialog[open] [data-event-id="${navigable.id}"]`),'uncached reaction detail');check(lookups===before+1,'one reaction lookup');
      for(const [badge,target]of [['.reply-badge',own2],['.quote-badge',own3]] as const){
        document.querySelector<HTMLButtonElement>('dialog[open] '+badge)!.click();await wait(()=>document.querySelector(`dialog[open] [data-event-id="${target.id}"]`),'reaction follow reference');
        document.querySelector<HTMLButtonElement>('dialog[open] .post-modal__back')!.click();await wait(()=>document.querySelector(`dialog[open] [data-event-id="${navigable.id}"]`),'back to reaction target');check(document.querySelector('#post-modal-title')?.textContent==='リアクション対象の投稿','reaction back title');
      }
      document.querySelector<HTMLButtonElement>('dialog[open] .post-modal__close')!.click();await wait(()=>!document.querySelector('dialog[open]'));check(Math.abs(window.scrollY-ry)<2,'uncached reaction scroll restored');check(!article(navigable.id),'target not inserted');
      for(const [id,message]of [['8'.repeat(64),'見つかりません'],['9'.repeat(64),'タイムアウト']] as const){
        if(message==='タイムアウト')timeouts.add(id);const failed=await sign('+',[['e',id],['p',self]],7,111);store.receive(failed);store.revealPending();await wait(()=>article(failed.id));article(failed.id).querySelector<HTMLButtonElement>('.reaction-badge')!.click();
        await wait(()=>document.querySelector('dialog[open] [role="status"]')?.textContent?.includes(message),'reaction failure message');document.querySelector<HTMLButtonElement>('dialog[open] .post-modal__close')!.click();await wait(()=>!document.querySelector('dialog[open]'));
      }
      store.setAtTop(false);const next=await sign('🔥',[['e',own.id],['p',self]],7,200);store.receive(next);store.receive(next);check(store.getSnapshot().pendingCount===1,'reaction held and deduped');store.revealPending();check(store.getSnapshot().notes[0].id===next.id,'merged by own timestamp');
      const cancelledId='7'.repeat(64),cancelled=await sign('+',[['e',cancelledId],['p',self]],7,201);store.receive(cancelled);store.revealPending();await wait(()=>article(cancelled.id));article(cancelled.id).querySelector<HTMLButtonElement>('.reaction-badge')!.click();await wait(()=>signals.has(cancelledId),'lookup started before logout');
      account.logout();await wait(()=>!document.querySelector('dialog[open]'),'logout closes detail');await wait(()=>signals.get(cancelledId)?.aborted,'logout cancels lookup');await wait(()=>!document.querySelector('section[aria-label="タイムライン"] [data-event-id]'),'logout hides timeline');check(!store.getSnapshot().notes.some(n=>n.kind===7),'logout clears reactions');
      result.textContent=`${innerWidth}×${Math.round(visualViewport?.height??innerHeight)} UI検証成功：通常色・自分宛Reply/Mention・Quote/Repost/Primal取得後更新・内側通常色・追加取得なし・Reaction値/カスタム絵文字/失敗代替・送信者🎭フッター・バッジ詳細/キャッシュ/未取得/失敗/Reply/Quote/戻る/取得中ログアウト・固定ヘッダー・保留/重複排除・ログアウト`;
      if(new URLSearchParams(location.search).has('inspect')){await account.login();await wait(()=>account.getSnapshot().follow.status==='ready');reactions.forEach(store.receive);await wait(()=>!!article(reactions[0].id));article(reactions[0].id).scrollIntoView();}
    }catch(e){result.textContent='UI検証失敗：'+String(e);}
  }
  const root=createRoot(document.getElementById('root')!);root.render(<StrictMode><App store={store} account={account} getEvent={events.get} getQuote={events.getPreview} getKnownEvent={known}/><aside style={{position:'fixed',bottom:0,left:0,right:0,zIndex:30,background:'white',fontSize:11}}><button onClick={()=>void test()}>自分宛・Reaction UI検証</button><span id="result">モックアカウント・Nostr通信なし（外部絵文字画像あり）</span></aside></StrictMode>);
  if(new URLSearchParams(location.search).has('run'))setTimeout(()=>void test(),500);
  if(import.meta.hot)import.meta.hot.dispose(()=>{accountChanged();account.dispose();events.dispose();root.unmount();});
}
void setup();
