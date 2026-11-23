import {isExpired} from 'rx-nostr';
import {useEffect,useLayoutEffect,useState,type ComponentProps} from 'react';
import {eventPageKind,pageReference,type EventRoute} from '../event/data';
import {LookupError,type Lookup} from '../nostr/repository';
import type {Note} from '../timeline/store';
import {PostCard} from './PostCard';
type State={token:string;phase:'loading'|'ready'|'not-found'|'error'|'invalid'|'unsupported';note?:Note;kind?:number};
export function EventPage({route,lookup,card,restorePosition,network,onResolved}:{route:EventRoute;lookup:Lookup;card:Omit<ComponentProps<typeof PostCard>,'note'>;restorePosition:()=>number;network?:string;onResolved?:(id:string)=>void}){
 const [state,setState]=useState<State>({token:route.token,phase:'loading'}),[retry,setRetry]=useState(0);
 useEffect(()=>{const job=new AbortController(),reference=route.reference;
  if(!reference){setState({token:route.token,phase:'invalid'});return;}
  if(reference.kindHint!==undefined&&!eventPageKind(reference.kindHint)){setState({token:route.token,phase:'unsupported',kind:reference.kindHint});return;}
  setState(old=>old.token===route.token&&old.note&&!isExpired(old.note)?old:{token:route.token,phase:'loading'});
  lookup(pageReference(reference),job.signal).then(note=>{if(!job.signal.aborted)setState({token:route.token,phase:'ready',note});},error=>{if(job.signal.aborted)return;setState(old=>old.token===route.token&&old.note&&!isExpired(old.note)?old:{token:route.token,phase:error instanceof LookupError?(error.code==='not-found'?'not-found':error.code==='unsupported'?'unsupported':'error'):'error',kind:error instanceof LookupError?error.kind:undefined});});
  return ()=>job.abort();
 },[route.token,lookup,retry,network]);
 useEffect(()=>{const resume=(event:PageTransitionEvent)=>{if(event.persisted)setRetry(n=>n+1);};window.addEventListener('pageshow',resume);return ()=>window.removeEventListener('pageshow',resume);},[]);
 const current=state.token===route.token?state:undefined;
 useLayoutEffect(()=>{if(!current?.note)return;onResolved?.(current.note.id);const frame=restorePosition();return ()=>cancelAnimationFrame(frame);},[current?.note?.id,restorePosition,onResolved]);
 return <section aria-label="イベント単独ページ" aria-busy={!current||current.phase==='loading'}>{current?.note?<PostCard {...card} note={current.note} reactionDetail truncate={false} articleMode={current.note.kind===30023?'fixed':undefined}/>:<div className="post-card"><p role="status">{!current||current.phase==='loading'?'投稿を読み込んでいます…':current.phase==='invalid'?'イベントURLが不正です。正しいnote／neventを指定してください。':current.phase==='unsupported'?`このイベント形式には対応していません${current.kind!==undefined?`（kind:${current.kind}）`:''}。`:current.phase==='not-found'?'確認したリレーにイベントが見つかりませんでした。':'イベントを取得できませんでした。接続状態やURLのヒントを確認してください。'}</p>{(current?.phase==='not-found'||current?.phase==='error')&&<button type="button" onClick={()=>setRetry(n=>n+1)}>再試行</button>}</div>}</section>;
}
