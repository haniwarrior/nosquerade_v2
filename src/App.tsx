import './styles/account.css';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { TimelineStore } from './timeline/store';
import { useMemo } from 'react';
import type { AccountController } from './account/controller';
import {AccountHeader, AccountArea, type AccountPanelKind} from './components/AccountPanel';
import { DetailController } from './detail/controller';
import { PostDetailModal } from './components/PostDetailModal';
import type { Lookup } from './nostr/repository';
import { LookupError } from './nostr/repository';
import type { EventReference } from './post/reply';
import { PostCard } from './components/PostCard';
const unavailable: Lookup=async()=>{throw new LookupError('network');};
export function App({ store, getEvent=unavailable, account }: { store: TimelineStore; getEvent?:Lookup; account?:AccountController }) {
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
  useEffect(()=>{if(!account)return;let previous=account.getSnapshot().pubkey;return account.subscribe(()=>{const key=account.getSnapshot().pubkey;if(key!==previous){previous=key;setPanel(undefined);}});},[account]);
  const detail=useMemo(()=>new DetailController(getEvent),[getEvent]);
  useEffect(()=>()=>detail.close(),[detail]);
  function openReply(reference:EventReference,origin:string) {
    store.pause(true);detail.open(reference,origin);
  }
  const {notes, pendingCount, pendingOverflow, relays} = useSyncExternalStore(store.subscribe, store.getSnapshot);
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
      <span className="status" role="status">{!relays.length ? 'readリレーなし' : connected ? `${connected}/${relays.length} リレー接続中` : failed ? '接続できません' : '接続中…'}</span>
      {account&&<AccountHeader controller={account} openPanel={navigate}/>}
    </header>
    <main>
      {account&&<AccountArea controller={account} panel={panel} openPanel={navigate} close={()=>navigate(undefined)} connections={relays}/>}
      <div hidden={!!panel}>
      <div className="new-posts" aria-live="polite">{pendingCount > 0 &&
        <button className="new-posts__button" onClick={reveal}>新着 {pendingCount}件{pendingOverflow ? '以上' : ''}を表示</button>}</div>
      {failed && <p className="notice" role="status">リレーに接続できないか、購読が終了しました。表示済みの投稿は引き続き読めます。ネットワークを確認してページを再読み込みしてください。</p>}
      {notes.length === 0 && <p className="empty">{failed ? '投稿を取得できませんでした。' : '投稿を待っています…'}</p>}
      <section aria-label="タイムライン">{notes.map(note => <PostCard key={note.id} note={note} onReply={openReply}/>)}</section>
      </div>
    </main>
    <PostDetailModal controller={detail} store={store}/>
  </>;
}
