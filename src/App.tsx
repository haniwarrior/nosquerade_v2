import './styles/account.css';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { TimelineStore } from './timeline/store';
import { useMemo } from 'react';
import {followTimeline} from './timeline/follow';
import type { AccountController } from './account/controller';
import {AccountHeader, AccountArea, type AccountPanelKind} from './components/AccountPanel';
import { DetailController } from './detail/controller';
import { PostDetailModal } from './components/PostDetailModal';
import type { Lookup } from './nostr/repository';
import { LookupError } from './nostr/repository';
import type { EventReference } from './post/reply';
import { PostCard } from './components/PostCard';
const noSubscribe=()=>()=>{};
const noAccount=()=>null;
const unavailable: Lookup=async()=>{throw new LookupError('network');};
export function App({ store, getEvent=unavailable, account }: { store: TimelineStore; getEvent?:Lookup; account?:AccountController }) {
  const accountState=useSyncExternalStore(account?.subscribe??noSubscribe,account?.getSnapshot??noAccount);
  const feed=accountState?followTimeline(accountState):undefined;
  const active=!feed||feed.status==='ready';
  const [panel,setPanel]=useState<AccountPanelKind>();
  // Keep the feed mounted and buffer incoming notes while another screen is visible.
  const timelineScroll=useRef(0);
  function navigate(next:AccountPanelKind) {
    if(!panel&&next) timelineScroll.current=window.scrollY;
    if(next) store.pause(true);
    setPanel(next);
  }
  useLayoutEffect(()=>{
    if(panel){store.pause(true);window.scrollTo({top:0,behavior:'instant'});}
    else {window.scrollTo({top:timelineScroll.current,behavior:'instant'});store.pause(false);store.setAtTop(window.scrollY<=8);}
  },[panel,store]);
  const header=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{const el=header.current;if(!el)return;const update=()=>document.documentElement.style.setProperty('--header-height',`${el.getBoundingClientRect().height+8}px`);update();const observer=new ResizeObserver(update);observer.observe(el);return ()=>observer.disconnect();},[]);
  const detail=useMemo(()=>new DetailController(getEvent),[getEvent]);
  useEffect(()=>()=>detail.close(),[detail]);
  useEffect(()=>{if(!account)return;let previous=account.getSnapshot().pubkey;return account.subscribe(()=>{const key=account.getSnapshot().pubkey;if(key!==previous){previous=key;timelineScroll.current=0;detail.close();setPanel(undefined);}});},[account,detail]);
  function openReply(reference:EventReference,origin:string) {
    store.pause(true);detail.open(reference,origin);
  }
  const {notes, pendingCount, pendingOverflow, relays, revision, timelineReports} = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useLayoutEffect(()=>{
    timelineScroll.current=0;
    if(!panel&&!detail.getSnapshot().open){window.scrollTo({top:0,behavior:'instant'});store.setAtTop(true);}
  },[revision,store]);
  const connected = relays.filter(r => r.state === 'connected' && !r.closed).length;
  const failed = relays.length > 0 && relays.every(r => r.closed || ['error', 'rejected', 'terminated'].includes(r.state));
  useEffect(() => {
    const scroll = () => {if(!panel)store.setAtTop(window.scrollY <= 8);};
    scroll();
    window.addEventListener('scroll', scroll, {passive: true});
    return () => window.removeEventListener('scroll', scroll);
  }, [store,panel]);
  function reveal() {
    window.scrollTo({top: 0, behavior: 'instant'});
    store.revealPending();
  }
  return <>
    <header ref={header} className="topbar"><div className="brand">nosquerade</div>
      <span className="status" role="status">{feed?.status==='guest' ? '未ログイン' : feed&&feed.status!=='ready' ? 'タイムライン未購読' : !relays.length ? 'readリレーなし' : connected ? `${connected}/${relays.length} リレー接続中` : failed ? '接続できません' : '接続中…'}</span>
      {account&&<AccountHeader controller={account} openPanel={navigate}/>}
    </header>
    <main>
      {account&&<AccountArea controller={account} panel={panel} openPanel={navigate} close={()=>navigate(undefined)} connections={relays}/>}
      <div hidden={!!panel}>
      <div className="new-posts" aria-live="polite">{active && pendingCount > 0 &&
        <button className="new-posts__button" onClick={reveal}>新着 {pendingCount}件{pendingOverflow ? '以上' : ''}を表示</button>}</div>
      {active && failed && <p className="notice" role="status">リレーに接続できないか、購読が終了しました。表示済みの投稿は引き続き読めます。ネットワークを確認してページを再読み込みしてください。</p>}
      {feed&&feed.status!=='ready'&&<p className="empty" role="status">{feed.status==='guest'?'フォロータイムラインを見るには、NIP-07でログインしてください。':feed.status==='loading'?'フォローリストを確認しています…':feed.status==='missing'?'確認したリレーにフォローリストは未登録です。設定のフォローリストから再読み込みできます。':feed.status==='empty'?'フォローは0人です。タイムラインは購読しません。':feed.message??'フォローリストを取得できませんでした。設定のフォローリストから再読み込みしてください。'}</p>}
      {active&&timelineReports.some(r=>r.error)&&<aside className="notice" aria-label="タイムラインの購読状況"><p>一部のリレーで全員分の受信を確認できません。</p><ul>{timelineReports.filter(r=>r.error).map(r=><li key={r.url}>{r.url}：{r.error}</li>)}</ul></aside>}
      {feed?.status==='ready'&&feed.message&&<p className="notice" role="status">{feed.message}</p>}
      {active&&notes.length===0&&<p className="empty">{!relays.length?'readリレーが0件です。設定で受信先を指定してください。':failed?'投稿を取得できませんでした。':'フォロー対象の投稿を待っています…'}</p>}
      <section aria-label="タイムライン">{active && notes.map(note => <PostCard key={note.id} note={note} onReply={openReply}/>)}</section>
      </div>
    </main>
    <PostDetailModal controller={detail} store={store}/>
  </>;
}
