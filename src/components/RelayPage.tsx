import {useCallback,useContext,useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore,type ComponentProps} from 'react';
import {MuteContext} from '../mute/context';
import {SwipeMenuController} from '../swipeMenu/controller';
import {useSwipeMenuDismiss} from '../swipeMenu/dismiss';
import {RelayProfile} from './RelayProfile';
import {PostCard} from './PostCard';
import {SwipeMenuCard} from './SwipeMenuCard';
import {TimelineStore} from '../timeline/store';
import {PullRefresh} from '../timeline/PullRefresh';
import {VISIBLE_LIMIT} from '../nostr/config';
import type {OpenRelay,FeedStatus} from '../nostr/relayFeed';
import {isExpired} from 'rx-nostr';

type Session={store:TimelineStore;updated:number;more:boolean};
export type RelayHistory=Map<string,Session>;
const messages={loading:'読み込み中…',auth:'認証が必要なリレーのため閲覧できません。',timeout:'リレーへの接続がタイムアウトしました。',failed:'リレーに接続できませんでした。',ready:''};

export function RelayPage({url,id,cache,open,card,onResolved,blocked}:{
 url:string;id:string;cache:RelayHistory;open:OpenRelay;blocked:boolean;
 card:Omit<ComponentProps<typeof PostCard>,'note'>;onResolved:()=>void;
}){
 const historyKey=id+url;
 const [entry]=useState(()=>{
  const saved=cache.get(historyKey);
  if(saved&&Date.now()-saved.updated<900000)return saved;
  const store=new TimelineStore(Math.floor(Date.now()/1000),[url]);
  store.reset(false,card.viewer);
  store.setYaminabe(true);
  return {store,updated:Date.now(),more:true};
 });
 const {store}=entry;
 const snapshot=useSyncExternalStore(store.subscribe,store.getSnapshot);
 const notes=snapshot.visibleNotes??snapshot.notes;
 const count=snapshot.visiblePendingCount??snapshot.pendingCount;
 const [status,setStatus]=useState<FeedStatus>('loading');
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const feed=useRef<ReturnType<OpenRelay>|undefined>(undefined);
 const menus=useMemo(()=>new SwipeMenuController(()=>store.holdUpdates()),[store]);
 useSwipeMenuDismiss(menus,!blocked,id);
 const mute=useContext(MuteContext)?.store;
 useLayoutEffect(()=>{
  const sync=()=>store.setMuteFilter(card.viewer,mute?key=>mute.display(key,card.viewer??null)==='show':undefined);
  sync();const off=mute?.subscribe(sync);
  return ()=>{off?.();store.setMuteFilter(undefined);};
 },[store,mute,card.viewer]);
 useLayoutEffect(()=>{
  store.pause(blocked);
  const scroll=()=>{if(!blocked)store.setAtTop(scrollY<=8);};
  // Let the SPA restore scroll before deciding whether to reveal pending rows.
  let frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(scroll);});
  window.addEventListener('scroll',scroll,{passive:true});
  return ()=>{cancelAnimationFrame(frame);window.removeEventListener('scroll',scroll);};
 },[store,blocked]);
 useEffect(()=>{
  cache.delete(historyKey);cache.set(historyKey,entry);
  while(cache.size>3)cache.delete(cache.keys().next().value!);
  const stop=()=>{feed.current?.dispose();feed.current=undefined;entry.updated=Date.now();};
  const connect=()=>{
   if(feed.current)return;
   const current=feed.current=open(url,store,setStatus);
   setBusy(false);void current.start();
  };
  let active=true;
  queueMicrotask(()=>{if(active)connect();});
  window.addEventListener('pagehide',stop);window.addEventListener('pageshow',connect);
  return ()=>{active=false;stop();window.removeEventListener('pagehide',stop);window.removeEventListener('pageshow',connect);};
 },[entry,store,cache,historyKey,url,open]);
 useEffect(()=>{const frame=requestAnimationFrame(onResolved);return ()=>cancelAnimationFrame(frame);},[notes,onResolved]);
 async function older(){
  const current=feed.current;
  if(!current||busy)return;
  setBusy(true);setError('');
  try{
   const more=await current.older();
   if(current===feed.current&&more!==undefined)entry.more=more;
  }catch{if(current===feed.current)setError('過去の投稿を取得できませんでした。');}
  finally{if(current===feed.current)setBusy(false);}
 }
 const known=useCallback((key:string)=>store.findEvent(key)??card.getKnownEvent?.(key),[store,card.getKnownEvent]);
 return <>
  {!blocked&&<PullRefresh scope="relay" refresh={async()=>{
   if(!busy&&!menus.busy()&&status!=='loading'){setError('');entry.more=true;await feed.current?.start(true);}
  }}/>}
  <div className="new-posts relay-new-posts" aria-live="polite">{!blocked&&count>0&&<button className="new-posts__button" onClick={()=>{if(menus.busy())return;store.revealPending();window.scrollTo({top:0,behavior:'instant'});}}>新着 {count}件を表示</button>}</div>
  <section data-relay-stream className="user-page" aria-label="リレータイムライン">
   <RelayProfile key={url} url={url} lookup={card.profileLookup}/>
   {notes.map(note=>!isExpired(note)&&<SwipeMenuCard key={note.id} id={note.id} note={note} controller={menus}><PostCard {...card} note={note} getKnownEvent={known}/></SwipeMenuCard>)}
   <div className="user-page__more">
    {status!=='ready'?<><p role="status">{messages[status]}</p>{status!=='loading'&&<button className="button-neutral" onClick={()=>void feed.current?.start()}>再試行</button>}</>:
     <>{!notes.length&&<p>投稿が見つかりませんでした。</p>}
     {error&&<p role="alert">{error}</p>}
     {entry.more&&snapshot.notes.length>0&&snapshot.notes.length<VISIBLE_LIMIT&&<button className="button-neutral" disabled={busy} onClick={()=>void older()}>{busy?'読み込み中…':error?'再試行':'さらに読み込む'}</button>}</>}
   </div>
  </section>

 </>;
}
