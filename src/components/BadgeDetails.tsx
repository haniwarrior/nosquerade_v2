import {RelayText} from './RelayLink';
import {useContext,useEffect,useState,type ReactNode} from 'react';
import {ComposeDialog} from './ComposeDialog';
import {ProfileText,profileIdentity} from './ProfileIdentity';
import {UserPageContext,userPath} from '../user/navigation';
import type {ProfileInfoLookup} from '../profile/query';
import type {ProfileInfo} from '../profile/data';
import type {Selection} from './ProfileBadges';

const noop=()=>{};
export default function BadgeDetails({actions,children,selection,lookup,onAcquire=noop,onRelease=noop,close}:{actions?:ReactNode;children:ReactNode;lookup?:ProfileInfoLookup;onAcquire?:()=>void;onRelease?:()=>void;selection:Selection;close:()=>void}){
 const {badge,opener,keyboard}=selection,issuer=badge.issuer;
 const navigate=useContext(UserPageContext);
 const [info,setInfo]=useState<ProfileInfo|undefined>(()=>lookup?.peek?.(issuer));
 useEffect(()=>{
  if(!lookup)return;
  const job=new AbortController();
  void lookup({pubkey:issuer},job.signal,{priority:0}).then(value=>{
   if(!job.signal.aborted&&value)setInfo(value);
  },noop);
  return ()=>job.abort();
 },[issuer,lookup]);
 return <ComposeDialog title="バッジ詳細" closeLabel="バッジ詳細を閉じる" className="badge-detail" opener={opener} keyboard={keyboard} onClose={close} onAcquire={onAcquire} onRelease={onRelease}>
  <div className="badge-detail__body">
   {children}
   <strong>{badge.name}</strong>
   {badge.description&&<p><RelayText before={close} text={badge.description}/></p>}
   <div><a href={userPath(issuer)} onClick={e=>{
    if(!navigate||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
    e.preventDefault();close();navigate(issuer);
   }}><ProfileText text={profileIdentity(info,issuer).displayName} emojis={info?.emojis}/></a>さんから贈られました</div>
   {actions}
  </div>
 </ComposeDialog>;
}
