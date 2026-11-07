import {useContext} from 'react';
import {UserPageContext,userPath} from '../user/navigation';
import {useEffect,useState,useSyncExternalStore,useCallback} from 'react';
import type {ProfileInfo} from '../profile/data';
import type {ProfileInfoLookup} from '../profile/query';
import type {ProfileReference} from '../post/body';
import {ProfileIdentity} from './ProfileIdentity';
const emptySubscribe=()=>()=>{};
export function UserAvatar({picture}:{picture?:string}){
 const [failed,setFailed]=useState<string>();
 return <span className="user-info__avatar">{picture&&picture!==failed?<img loading="lazy" decoding="async" src={picture} alt="ユーザーアイコン" referrerPolicy="no-referrer" onError={()=>setFailed(picture)}/>:<svg viewBox="0 0 48 48" role="img" aria-label="デフォルトユーザーアイコン"><circle cx="24" cy="24" r="24" fill="#eef0f3"/><circle cx="24" cy="18" r="8" fill="#9ca3af"/><path d="M9 42c0-15 30-15 30 0" fill="#9ca3af"/></svg>}</span>;
}
/** Metadata subscriptions and image DOM are separate: only a mounted visible row creates img. */
export function ProfileUser({reference,lookup,enabled=true,priority=1,showNip05=true}:{reference:ProfileReference;lookup?:ProfileInfoLookup;enabled?:boolean;priority?:number;showNip05?:boolean}){
 const key=reference.pubkey,hint=reference.relayHint,openPage=useContext(UserPageContext);
 const subscribe=useCallback((fn:()=>void)=>lookup?.subscribe?.(key,fn)??emptySubscribe(),[lookup,key]);
 const peek=useCallback(()=>lookup?.peek?.(key),[lookup,key]);
 const revision=useCallback(()=>lookup?.revision?.()??0,[lookup]);
 const generation=useSyncExternalStore(subscribe,revision,revision);
 const cached=useSyncExternalStore(subscribe,peek,peek),[fallback,setFallback]=useState<{key:string;info?:ProfileInfo}>();
 useEffect(()=>{if(!enabled||!lookup)return;const controller=new AbortController();lookup({pubkey:key,relayHint:hint},controller.signal,{refresh:true,priority}).then(info=>{if(!controller.signal.aborted&&!lookup.peek)setFallback({key,info});},()=>{});return ()=>controller.abort();},[enabled,lookup,key,hint,priority,generation]);
 const info=cached??(fallback?.key===key?fallback.info:undefined);
 const identity=<ProfileIdentity info={info} pubkey={key} enabled={enabled} priority={priority} showNip05={showNip05}/>;
 return <><a className="user-page__avatar-link" href={userPath(key)} aria-label="ユーザーページを開く" onClick={event=>{if(openPage&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey&&event.button===0){event.preventDefault();openPage(key);}}}><UserAvatar picture={enabled?info?.picture:undefined}/></a>{identity}</>;
}
