import {RelayText} from './RelayLink';
import {localTime} from '../post/time';
import {postPresentation} from '../post/presentation';
import {useImperativeHandle,type Ref,type MouseEventHandler,createContext,Suspense,useContext,useEffect,useState} from 'react';
import type {Awards} from '../user/awards';
import type {Note} from '../timeline/store';
import type {ProfileInfoLookup} from '../profile/query';
import {BadgeDetails,BadgeImage,type Selection} from './ProfileBadges';
import {UserPageContext,userPath} from '../user/navigation';
import {ProfileText,profileIdentity} from './ProfileIdentity';
import {ContentWarning} from './ContentWarning';

export const AwardContext=createContext<{store?:Awards;revision:number;onAcquire?:()=>void;onRelease?:()=>void;lookup?:ProfileInfoLookup}>({revision:0});
type DetailTrigger={open?:MouseEventHandler<HTMLButtonElement>};
// Only a mounted, revealed card with a resolved definition can open the dialog.
export function useAwardLabel(){
 const [trigger,bind]=useState<DetailTrigger|null>(null);
 const label=<button type="button" className="award-badge" aria-haspopup="dialog" disabled={!trigger?.open} onClick={trigger?.open}>🎖️ Award</button>;
 return {label,bind};
}
export function AwardPreview({note,enabled=true,inline=false,composer=false}:{note:Note;enabled?:boolean;inline?:boolean;composer?:boolean}){
 const {store}=useContext(AwardContext),{label,bind}=useAwardLabel();
 const {state}=postPresentation(note,store?.owner);
 return <>
  <span className="quote-card__header quote-card__time" data-state={state.header}>
   <time dateTime={new Date(note.created_at*1000).toISOString()}>{localTime(note.created_at)}</time>{label}
  </span>
  <ContentWarning note={note} inline={inline}><AwardCard note={note} enabled={enabled} bind={bind} composer={composer}/></ContentWarning>
 </>;
}
export function AwardCard({note,large=false,enabled=true,bind,composer=false}:{note:Note;large?:boolean;enabled?:boolean;bind?:Ref<DetailTrigger|null>;composer?:boolean}){
 const {store,lookup,onAcquire,onRelease}=useContext(AwardContext);
 const [selection,select]=useState<Selection>();
 const navigate=useContext(UserPageContext);
 const issuer=note.pubkey;
 const [info,setInfo]=useState(()=>lookup?.peek?.(issuer));
 useEffect(()=>{
  if(!enabled)return;
  void store?.offer(note);
  const job=new AbortController();
  void lookup?.({pubkey:issuer},job.signal,{priority:0}).then(v=>{if(!job.signal.aborted)setInfo(v);},()=>{});
  return ()=>job.abort();
 },[note,store,enabled,lookup,issuer]);
 const badge=store?.badge(note),status=store?.status(note);
 const open:MouseEventHandler<HTMLButtonElement>=e=>{
  if(!badge)return;
  const next={badge,opener:e.currentTarget,keyboard:e.detail===0};
  select(current=>current??next);
 };
 useImperativeHandle(bind,()=>({open:badge?open:undefined}),[badge?.definition,note.id]);
 const problem=store?.problem(note);
 const actions=composer?null:status==='received'?<span>受け取り済み</span>:status==='checking'?<span>確認中</span>:
  store&&status?<span className="award-actions">
    {status==='open'&&<>
     <small>受け取るとプロフィールに公開されます</small>
     <button className="post-body__toggle" disabled={store.busy||!store.canAccept(note)} onClick={()=>void store.accept(note)}>受け取る</button>
    </>}
    {problem&&<>
     <small role="status">{problem}を確認できませんでした</small>
     <button className="post-body__toggle" disabled={store.busy} onClick={()=>void store.retryCheck(note)}>再試行</button>
    </>}
  </span>:null;
 return <span className="award-card">
  {badge?<button className="award-image" aria-haspopup="dialog" onClick={open}>
   <BadgeImage key={badge.small} name={badge.name} url={large?badge.large:badge.small}/><strong>{badge.name}</strong>
  </button>:<span>バッジ授与</span>}
  {large&&badge?.description&&<span><RelayText text={badge.description}/></span>}
  {badge&&<span><a href={userPath(issuer)} onClick={e=>{
   if(navigate&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&e.button===0){e.preventDefault();navigate(issuer);}
  }}><ProfileText text={profileIdentity(info,issuer).displayName} emojis={info?.emojis}/></a>さんから贈られました</span>}
  {actions}
  {selection&&<Suspense fallback={null}><BadgeDetails onAcquire={onAcquire} onRelease={onRelease} actions={actions} selection={selection} lookup={lookup} close={()=>select(undefined)}>
   <BadgeImage url={selection.badge.large} name={selection.badge.name}/>
  </BadgeDetails></Suspense>}
 </span>;
}
