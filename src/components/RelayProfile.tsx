import {memo,useCallback,useContext,useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {relayProfiles} from '../nostr/relayProfile';
import {shortNpub} from '../post/body';
import {profileLabel} from '../profile/data';
import type {ProfileInfoLookup} from '../profile/query';
import {UserPageContext,userPath} from '../user/navigation';
import {ProfileText} from './ProfileIdentity';
import {UserAvatar} from './ProfileUser';
import {PostBody} from './PostBody';

const noop=()=>{};
function Manager({pubkey,lookup}:{pubkey:string;lookup?:ProfileInfoLookup}){
 const open=useContext(UserPageContext);
 const subscribe=useCallback((fn:()=>void)=>lookup?.subscribe?.(pubkey,fn)??noop,[lookup,pubkey]);
 const peek=useCallback(()=>lookup?.peek?.(pubkey),[lookup,pubkey]);
 const cached=useSyncExternalStore(subscribe,peek,peek);
 const [result,setResult]=useState(cached);
 useEffect(()=>{
  if(!lookup)return;
  const job=new AbortController();
  void lookup({pubkey},job.signal,{priority:1}).then(info=>{
   if(!job.signal.aborted)setResult(info);
  },noop);
  return ()=>job.abort();
 },[lookup,pubkey]);
 const info=cached??result;
 return <div className="relay-manager">管理者：<a href={userPath(pubkey)} onClick={e=>{
  if(!open||e.button||e.ctrlKey||e.shiftKey||e.metaKey||e.altKey)return;
  e.preventDefault();open(pubkey);
 }}><ProfileText text={profileLabel(info)??shortNpub(pubkey)} emojis={info?.emojis}/></a></div>;
}

// The caller keys this component by the full relay URL.
export const RelayProfile=memo(function RelayProfile({url,lookup}:{url:string;lookup?:ProfileInfoLookup}){
 const [info,setInfo]=useState(()=>relayProfiles.peek(url));
 const root=useRef<HTMLDivElement>(null);
 const before=useRef<DOMRect|undefined>(undefined);
 useEffect(()=>{
  let current:AbortController|undefined;
  const load=()=>{
   if(current&&!current.signal.aborted)return;
   const controller=current=new AbortController();
   queueMicrotask(()=>{
    if(controller.signal.aborted)return;
    void relayProfiles.load(url,controller.signal).then(value=>{
     if(controller.signal.aborted)return;
     // A scroll can precede its event in the same frame as this response.
     before.current=root.current?.getBoundingClientRect();
     setInfo(value);
    });
   });
  };
  const abort=()=>current?.abort();
  load();window.addEventListener('pagehide',abort);window.addEventListener('pageshow',load);
  return ()=>{abort();window.removeEventListener('pagehide',abort);window.removeEventListener('pageshow',load);};
 },[url]);
 useLayoutEffect(()=>{
  const el=root.current!;
  before.current=el.getBoundingClientRect();
  const scroll=()=>{
   const next=el.getBoundingClientRect();
   if(next.height===before.current?.height)before.current=next;
  };
  const observer=new ResizeObserver(()=>{
   const next=el.getBoundingClientRect();
   const previous=before.current??next;
   // Preserve the first post's offset, allowing for native scroll anchoring.
   if(previous.bottom<=0&&next.height!==previous.height&&document.body.style.position!=='fixed'){
    window.scrollBy({top:next.bottom-previous.bottom,behavior:'instant'});
   }
   before.current=el.getBoundingClientRect();
  });
  observer.observe(el);window.addEventListener('scroll',scroll,{passive:true});
  return ()=>{observer.disconnect();window.removeEventListener('scroll',scroll);};
 },[]);
 const description=useMemo(()=>info?.description?{kind:0 as const,id:'',pubkey:'',content:info.description,tags:[]}:undefined,[info?.description]);
 return <div ref={root} className="post-card user-page__profile relay-profile">
  <div className="user-info__row">
   <UserAvatar key={info?.icon} picture={info?.icon} alt="リレーアイコン"/>
   <div className="user-info__names">
    <h2 className="user-info__displayname">{info?.name??url}</h2>
    {info?.name&&info.name!==url&&<div className="user-info__username">{url}</div>}
    {info?.pubkey&&<Manager key={info.pubkey} pubkey={info.pubkey} lookup={lookup}/>}
   </div>
  </div>
  {description&&<div className="user-page__about"><PostBody note={description} references={false}/></div>}
 </div>;
});
