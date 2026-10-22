import { useEffect, useSyncExternalStore } from 'react';
import type { TimelineStore } from './timeline/store';
import { PostCard } from './components/PostCard';
export function App({ store }: { store: TimelineStore }) {
  const {notes, pendingCount, pendingOverflow, relays} = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const connected = relays.filter(r => r.state === 'connected' && !r.closed).length;
  const failed = relays.every(r => r.closed || ['error', 'rejected', 'terminated'].includes(r.state));
  useEffect(() => {
    const scroll = () => store.setAtTop(window.scrollY <= 8);
    scroll();
    window.addEventListener('scroll', scroll, {passive: true});
    return () => window.removeEventListener('scroll', scroll);
  }, [store]);
  function reveal() {
    window.scrollTo({top: 0, behavior: 'instant'});
    store.revealPending();
  }
  return <>
    <header className="topbar"><div className="brand">nosquerade</div>
      <span className="status" role="status">{connected ? `${connected}/${relays.length} リレー接続中` : failed ? '接続できません' : '接続中…'}</span>
    </header>
    <main>
      <div className="new-posts" aria-live="polite">{pendingCount > 0 &&
        <button className="new-posts__button" onClick={reveal}>新着 {pendingCount}件{pendingOverflow ? '以上' : ''}を表示</button>}</div>
      {failed && <p className="notice" role="status">リレーに接続できないか、購読が終了しました。表示済みの投稿は引き続き読めます。ネットワークを確認してページを再読み込みしてください。</p>}
      {notes.length === 0 && <p className="empty">{failed ? '投稿を取得できませんでした。' : '投稿を待っています…'}</p>}
      <section aria-label="タイムライン">{notes.map(note => <PostCard key={note.id} note={note}/>)}</section>
    </main>
  </>;
}
