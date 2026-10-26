import type {UserInfoOrigin} from '../user/context';
import {restoreUserFocus,userFocusInput} from '../user/focus';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {ProfileReference} from '../post/body';
import {shortNpub} from '../post/body';
import type {ProfileInfo} from '../profile/data';
import type {ProfileInfoLookup} from '../profile/query';
import {useVisible} from './visibility';
import '../styles/user-info.css';
export function UserAvatar({picture}:{picture?:string}){
  const [failed,setFailed]=useState<string>();
  return <span className="user-info__avatar">{picture&&picture!==failed?<img src={picture} alt="ユーザーアイコン" referrerPolicy="no-referrer" onError={()=>setFailed(picture)}/>:<svg viewBox="0 0 48 48" role="img" aria-label="デフォルトユーザーアイコン"><circle cx="24" cy="24" r="24" fill="#eef0f3"/><circle cx="24" cy="18" r="8" fill="#9ca3af"/><path d="M9 42c0-15 30-15 30 0" fill="#9ca3af"/></svg>}</span>;
}
function UserInfoRow({reference,lookup}:{reference:ProfileReference;lookup?:ProfileInfoLookup}){
  const {ref,visible}=useVisible(true),[info,setInfo]=useState<ProfileInfo>();
  useEffect(()=>{
    setInfo(undefined);if(!visible||!lookup)return;
    const controller=new AbortController();lookup(reference,controller.signal).then(value=>{if(!controller.signal.aborted)setInfo(value);},()=>{});
    return ()=>controller.abort();
  },[visible,lookup,reference]);
  return <li className="user-info__row" data-pubkey={reference.pubkey}><span ref={ref} className="user-info__visibility"/>
    <UserAvatar picture={info?.picture}/><div className="user-info__names">
      <div className="user-info__name user-info__username">{info?.name??shortNpub(reference.pubkey).slice(1)}</div>
      {info?.displayName&&<div className="user-info__name user-info__displayname">{info.displayName}</div>}
    </div>
  </li>;
}
export function UserInfoModal({references,lookup,opener,keyboard=true,origin='mention',onClose,onAcquire,onRelease}:{references:readonly ProfileReference[];lookup?:ProfileInfoLookup;opener:HTMLElement|null;keyboard?:boolean;origin?:UserInfoOrigin;onClose:()=>void;onAcquire:()=>void;onRelease:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null),close=useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{
    const element=dialog.current!,y=window.scrollY,ownsLock=document.body.style.position!=='fixed';
    const input=userFocusInput(element,keyboard);
    const original={position:document.body.style.position,top:document.body.style.top,width:document.body.style.width,overflow:document.body.style.overflow};
    onAcquire();if(ownsLock){document.body.style.position='fixed';document.body.style.top=`-${y}px`;document.body.style.width='100%';document.body.style.overflow='hidden';}
    element.showModal();if(close.current)restoreUserFocus(close.current,keyboard);
    return ()=>{const keyboard=input.keyboard();input.dispose();element.close();if(ownsLock){Object.assign(document.body.style,original);window.scrollTo({top:y,behavior:'instant'});}if(opener?.isConnected)restoreUserFocus(opener,keyboard);onRelease();};
  },[opener,keyboard,onAcquire,onRelease]);
  return <dialog ref={dialog} className="user-info" aria-labelledby="user-info-title" onCancel={event=>{event.preventDefault();event.stopPropagation();onClose();}} onClick={event=>{
    if(event.target!==event.currentTarget)return;const rect=event.currentTarget.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)onClose();
  }}>
    <div className="user-info__header"><h2 id="user-info-title">{origin==='author'?'投稿者':'宛先'}</h2><button ref={close} className="user-info__close close-control" aria-label="ユーザー情報を閉じる" onClick={onClose}>×</button></div>
    <ul className="user-info__list">{references.map(reference=><UserInfoRow key={reference.pubkey} reference={reference} lookup={lookup}/>)}</ul>
  </dialog>;
}
