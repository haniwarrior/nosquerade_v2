import {addressTarget} from '../post/addressTarget';
import {coordinateOf} from '../post/coordinate';

import {SwipeMenuCard} from './SwipeMenuCard';
import {SwipeMenuController} from '../swipeMenu/controller';
import {useSwipeMenuDismiss} from '../swipeMenu/dismiss';
import {unsupportedFromError,referenceFailure} from '../reference/lookup';
import {isExpired} from 'rx-nostr';
import {useEffect,useMemo,useLayoutEffect,useState,useSyncExternalStore,type ComponentProps} from 'react';
import {pageReference,type EventRoute} from '../event/data';
import {LookupError,type Lookup} from '../nostr/repository';
import type {Note} from '../timeline/store';
import {PostCard} from './PostCard';
type State={token:string;phase:'loading'|'ready'|'not-found'|'error'|'invalid';note?:Note;message?:string};
export function EventPage({route,lookup,card,restorePosition,network,onResolved}:{route:EventRoute;lookup:Lookup;card:Omit<ComponentProps<typeof PostCard>,'note'>;restorePosition:()=>number;network?:string;onResolved?:(id:string)=>void}){
 const revision=useSyncExternalStore(lookup.subscribe??(()=>()=>{}),lookup.networkRevision??(()=>0),()=>0);
 const menus=useMemo(()=>new SwipeMenuController(()=>()=>{}),[]);
 useSwipeMenuDismiss(menus,true,JSON.stringify([route.token,card.viewer,network]));
 const [state,setState]=useState<State>({token:route.token,phase:'loading'}),[retry,setRetry]=useState(0);
 useEffect(()=>{const job=new AbortController(),reference=route.reference;
  if(!reference){setState({token:route.token,phase:'invalid'});return;}
  setState(old=>old.token===route.token&&old.note&&!isExpired(old.note)?old:{token:route.token,phase:'loading'});
  lookup(pageReference(reference),job.signal).then(note=>{if(!job.signal.aborted)setState({token:route.token,phase:'ready',note});},async error=>{const note=await unsupportedFromError(error,pageReference(reference),job.signal);if(job.signal.aborted)return;if(note){setState({token:route.token,phase:'ready',note});return;}setState(old=>old.token===route.token&&old.note&&!isExpired(old.note)?old:{token:route.token,phase:error instanceof LookupError?(error.code==='not-found'?'not-found':'error'):'error',message:referenceFailure(error,'イベント')});});
  return ()=>job.abort();
 },[route.token,lookup,retry,network,revision]);
 useEffect(()=>{const resume=(event:PageTransitionEvent)=>{if(event.persisted)setRetry(n=>n+1);};window.addEventListener('pageshow',resume);return ()=>window.removeEventListener('pageshow',resume);},[]);
 const current=state.token===route.token?state:undefined;
 useLayoutEffect(()=>{if(!current?.note)return;onResolved?.(current.note.id);const frame=restorePosition();return ()=>cancelAnimationFrame(frame);},[current?.note?.id,restorePosition,onResolved]);
 return <section aria-label="イベント単独ページ" aria-busy={!current||current.phase==='loading'}>{current?.note?<SwipeMenuCard key={current.note.id} id={current.note.id} note={current.note} fixed={!route.reference||!coordinateOf(route.reference)} controller={menus}><PostCard {...card} note={current.note} reactionDetail truncate={false} articleMode={addressTarget(current.note)?(route.reference&&coordinateOf(route.reference)?'latest':'fixed'):current.note.kind===30023?'fixed':undefined}/></SwipeMenuCard>:<div className="post-card"><p role="status">{!current||current.phase==='loading'?'投稿を読み込んでいます…':current.phase==='invalid'?'イベントURLが不正です。正しいnote／nevent／naddrを指定してください。':current.phase==='not-found'?'確認したリレーにイベントが見つかりませんでした。':current.message??'イベントを取得できませんでした。接続状態やURLのヒントを確認してください。'}</p>{(current?.phase==='not-found'||current?.phase==='error')&&<button type="button" onClick={()=>setRetry(n=>n+1)}>再試行</button>}</div>}</section>;
}
