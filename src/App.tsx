import {trackModalInput} from './detail/focus';
import {ComposerSurface} from './components/Composer';
import type {ComposerController} from './compose/controller';
import {UserInfoContext,type UserInfoOrigin} from './user/context';
import {UserInfoModal} from './components/UserInfoModal';
import type {ProfileReference} from './post/body';
import {MediaContext,type MediaTarget} from './media/context';
import {MediaModal} from './components/MediaModal';
import {ProfileContext} from './components/PostBody';
import type {ProfileInfoLookup,ProfileLookup} from './profile/query';
import './styles/account.css';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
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
export function App({ store, getEvent=unavailable, getQuote, getProfile, getProfileInfo, getKnownEvent, account, composer }: { store: TimelineStore;composer?:ComposerController; getEvent?:Lookup;getQuote?:Lookup;getProfile?:ProfileLookup;getProfileInfo?:ProfileInfoLookup;getKnownEvent?:(id:string)=>import('./timeline/store').Note|undefined; account?:AccountController }) {
  useEffect(trackModalInput,[]);
  const detailOpener=useRef<HTMLElement|undefined>(undefined);
  const accountState=useSyncExternalStore(account?.subscribe??noSubscribe,account?.getSnapshot??noAccount);
  const feed=accountState?followTimeline(accountState):undefined;
  const active=!feed||!!accountState?.pubkey;
  const [users,setUsers]=useState<readonly ProfileReference[]>();
  const userOpener=useRef<HTMLElement|null>(null),userKeyboard=useRef(true),userOrigin=useRef<UserInfoOrigin>('mention');
  const openUsers=useCallback((references:readonly ProfileReference[],opener:HTMLElement,keyboard=true,origin:UserInfoOrigin='mention')=>{userOrigin.current=origin;userKeyboard.current=keyboard;store.pause(true);userOpener.current=opener;setMedia(undefined);setUsers(references);},[store]);
  const closeUsers=useCallback(()=>setUsers(undefined),[]);
  const [media,setMedia]=useState<MediaTarget>();
  const mediaOpener=useRef<HTMLElement|null>(null);
  const openMedia=useCallback((target:MediaTarget,opener:HTMLElement)=>{store.pause(true);mediaOpener.current=opener;setUsers(undefined);setMedia(target);},[store]);
  const holdMedia=useCallback(()=>store.pause(true),[store]);
  const closeMedia=useCallback(()=>setMedia(undefined),[]);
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
  const detailState=useSyncExternalStore(detail.subscribe,detail.getSnapshot);
  const releaseMedia=useCallback(()=>{store.setAtTop(window.scrollY<=8);store.pause(detail.getSnapshot().open);store.setAtTop(window.scrollY<=8);},[store,detail]);
  useEffect(()=>()=>detail.close(),[detail]);
  useEffect(()=>{if(!account)return;let previous=account.getSnapshot().pubkey;return account.subscribe(()=>{const key=account.getSnapshot().pubkey;if(key!==previous){previous=key;timelineScroll.current=0;detail.close();setMedia(undefined);setUsers(undefined);setPanel(undefined);}});},[account,detail]);
  function openReply(reference:EventReference,origin:string,opener?:HTMLElement) {
    detailOpener.current=opener;
    store.pause(true);detail.open(reference,origin);
  }
  const {notes, pendingCount, pendingOverflow, relays, revision, timelineReports, reactionReports} = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useLayoutEffect(()=>{
    timelineScroll.current=0;
    if(!panel&&!detail.getSnapshot().open&&!media&&!users){window.scrollTo({top:0,behavior:'instant'});store.setAtTop(true);}
  },[revision,store]);
  const failed = (relays.length > 0 && relays.every(r => r.closed || ['error', 'rejected', 'terminated'].includes(r.state))) || (timelineReports.length>0&&timelineReports.every(r=>r.failedAuthors>=r.totalAuthors));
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
  return <ProfileContext.Provider value={getProfile}><MediaContext.Provider value={openMedia}><UserInfoContext.Provider value={openUsers}>
    <header ref={header} className="topbar"><div className="brand">nosquerade</div>
      {account&&<AccountHeader controller={account} openPanel={navigate}/>}
    </header>
    <main>
      {account&&<AccountArea composer={composer} controller={account} panel={panel} openPanel={navigate} close={()=>navigate(undefined)} connections={relays} reports={timelineReports}/>}
      <div hidden={!!panel}>
      {composer&&<ComposerSurface controller={composer} header={header} blocked={!!panel||detailState.open||!!users||!!media} onAcquire={holdMedia} onRelease={releaseMedia}/>}
      <div className="new-posts" aria-live="polite">{active && pendingCount > 0 &&
        <button className="new-posts__button" onClick={reveal}>新着 {pendingCount}件{pendingOverflow ? '以上' : ''}を表示</button>}</div>
      {feed&&feed.status!=='ready'&&<p className="empty" role="status">{feed.status==='guest'?'フォロータイムラインを見るには、NIP-07でログインしてください。':feed.status==='loading'?'フォローリストを確認しています…':feed.status==='missing'?'確認したリレーにフォローリストは未登録です。設定のフォローリストから再読み込みできます。':feed.status==='empty'?'フォローは0人です。フォロー投稿は購読しません。':feed.message??'フォローリストを取得できませんでした。設定のフォローリストから再読み込みしてください。'}</p>}
      {reactionReports.some(r=>r.message)&&<p className="empty" role="status">{reactionReports.filter(r=>r.message).map(r=>`${r.url}：${r.message}`).join(' / ')}</p>}
      {active&&(!feed||feed.status==='ready')&&notes.length===0&&<p className="empty">{!relays.length?'readリレーが0件です。設定で受信先を指定してください。':failed?'投稿を取得できませんでした。':'フォロー対象の投稿を待っています…'}</p>}
      <section aria-label="タイムライン">{active && notes.map(note => <PostCard key={note.id} note={note} viewer={accountState?.pubkey} getKnownEvent={getKnownEvent??store.findEvent} onReply={openReply} onReaction={(reference,origin,opener)=>{detailOpener.current=opener;store.pause(true);detail.open(reference,origin,'reaction');}} onQuote={(reference,origin,opener)=>{detailOpener.current=opener;store.pause(true);detail.open(reference,origin,'quote');}} onRepost={(reference,origin,opener)=>{detailOpener.current=opener;store.pause(true);detail.open(reference,origin,'repost');}} getQuote={getQuote} quoteEnabled={!panel&&!detailState.open}/>)}</section>
      </div>
    </main>
    <PostDetailModal opener={detailOpener.current} controller={detail} store={store} getQuote={getQuote} viewer={accountState?.pubkey} getKnownEvent={getKnownEvent??store.findEvent}/>
    {media&&<MediaModal key={`${media.kind}:${media.url}`} target={media} opener={mediaOpener.current} onClose={closeMedia} onAcquire={holdMedia} onRelease={releaseMedia}/>}
    {users&&<UserInfoModal references={users} origin={userOrigin.current} keyboard={userKeyboard.current} lookup={getProfileInfo} opener={userOpener.current} onClose={closeUsers} onAcquire={holdMedia} onRelease={releaseMedia}/>}
  </UserInfoContext.Provider></MediaContext.Provider></ProfileContext.Provider>;
}
