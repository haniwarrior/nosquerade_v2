import {useSwipeDismiss} from '../modal/useSwipeDismiss';
import {ProfileUser} from './ProfileUser';
import type {UserInfoOrigin} from '../user/context';
import {restoreUserFocus,userFocusInput} from '../user/focus';
import {useLayoutEffect,useRef} from 'react';
import type {ProfileReference} from '../post/body';
import type {ProfileInfoLookup} from '../profile/query';
import {useVisible} from './visibility';
import '../styles/user-info.css';
export {UserAvatar} from './ProfileUser';
function UserInfoRow({reference,lookup}:{reference:ProfileReference;lookup?:ProfileInfoLookup}){
 const {ref,visible}=useVisible(true);
 return <li className="user-info__row" data-pubkey={reference.pubkey}><span ref={ref} className="user-info__visibility"/><ProfileUser reference={reference} lookup={lookup} enabled={visible} priority={0}/></li>;
}
export function UserInfoModal({references,lookup,opener,keyboard=true,origin='mention',onClose,onAcquire,onRelease}:{references:readonly ProfileReference[];lookup?:ProfileInfoLookup;opener:HTMLElement|null;keyboard?:boolean;origin?:UserInfoOrigin;onClose:()=>void;onAcquire:()=>void;onRelease:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null),close=useRef<HTMLButtonElement>(null);
  useSwipeDismiss(dialog,{handle:'.user-info__header',onDismiss:onClose});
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
