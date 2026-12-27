import {useContext} from 'react';
import {shortenedUrl,shortNpub} from '../post/body';
import {UserPageContext,userPath} from '../user/navigation';
import {useEffect,useState,useSyncExternalStore,useCallback} from 'react';
import type {ProfileInfo} from '../profile/data';
import type {ProfileInfoLookup} from '../profile/query';
import type {ProfileReference} from '../post/body';
import {ProfileIdentity} from './ProfileIdentity';
const emptySubscribe=()=>()=>{};
export function UserAvatar({picture,alt='ユーザーアイコン'}:{picture?:string;alt?:string}){
 const url=picture?shortenedUrl(picture)?.url:undefined;
 const [failed,setFailed]=useState<string>(),[loaded,setLoaded]=useState<string>();
 const image=!!url&&url!==failed,ready=image&&loaded===url;
 return <span className="user-info__avatar">{!ready&&<span className="user-info__avatar-fallback" role="img" aria-label="デフォルトユーザーアイコン">🎭</span>}{image&&<img key={url} style={{visibility:ready?'visible':'hidden'}} loading="lazy" decoding="async" src={url} alt={alt} referrerPolicy="no-referrer" onLoad={()=>setLoaded(url)} onError={()=>setFailed(url)}/>}</span>;
}
/** Metadata subscriptions and image DOM are separate: only a mounted visible row creates img. */
export function ProfileUser({reference,lookup,enabled=true,priority=1,showNip05=true,readOnly=false,showKey=false}:{showKey?:boolean;readOnly?:boolean;reference:ProfileReference;lookup?:ProfileInfoLookup;enabled?:boolean;priority?:number;showNip05?:boolean}){
 const key=reference.pubkey,hint=reference.relayHint,openPage=useContext(UserPageContext);
 const subscribe=useCallback((fn:()=>void)=>lookup?.subscribe?.(key,fn)??emptySubscribe(),[lookup,key]);
 const peek=useCallback(()=>lookup?.peek?.(key),[lookup,key]);
 const revision=useCallback(()=>lookup?.revision?.()??0,[lookup]);
 const generation=useSyncExternalStore(subscribe,revision,revision);
 const cached=useSyncExternalStore(subscribe,peek,peek),[fallback,setFallback]=useState<{key:string;info?:ProfileInfo}>();
 useEffect(()=>{if(!enabled||!lookup)return;const controller=new AbortController();lookup({pubkey:key,relayHint:hint},controller.signal,{refresh:true,priority}).then(info=>{if(!controller.signal.aborted&&!lookup.peek)setFallback({key,info});},()=>{});return ()=>controller.abort();},[enabled,lookup,key,hint,priority,generation]);
 const info=cached??(fallback?.key===key?fallback.info:undefined);
 const identity=<ProfileIdentity info={info} pubkey={key} enabled={enabled} priority={priority} showNip05={showNip05}/>;
 if(readOnly)return <><UserAvatar picture={enabled?info?.picture:undefined}/>
  {(!showKey||info?.name||info?.displayName||info?.label)&&identity}
  {showKey&&<small>{shortNpub(key)}</small>}</>;
 return <><a className="user-page__avatar-link" href={userPath(key)} aria-label="ユーザーページを開く" onClick={event=>{if(openPage&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey&&event.button===0){event.preventDefault();openPage(key);}}}><UserAvatar picture={enabled?info?.picture:undefined}/></a>{identity}</>;
}
