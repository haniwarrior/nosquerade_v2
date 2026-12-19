import {useId,useLayoutEffect,useRef,type ReactNode,type RefObject} from 'react';
import {useSwipeDismiss} from '../modal/useSwipeDismiss';
import {focusForInput,modalFocusInput} from '../detail/focus';
import {watchComposeViewport} from '../compose/viewport';
import '../styles/composer.css';

export interface DialogProps {restoreFocus?:RefObject<boolean>;opener:HTMLElement;keyboard:boolean;onClose:()=>void;onAcquire:()=>void;onRelease:()=>void}
export function ComposeDialog({title,className,closeLabel,children,restoreFocus,opener,keyboard,onClose,onAcquire,onRelease}:DialogProps&{title:string;className:string;closeLabel:string;children:ReactNode}){
 const dialog=useRef<HTMLDialogElement>(null),close=useRef<HTMLButtonElement>(null),id=useId();
 useSwipeDismiss(dialog,{handle:'.compose-modal__header',onDismiss:onClose,keyboardSensitive:true});
 useLayoutEffect(()=>{
  const element=dialog.current!,input=modalFocusInput(element,keyboard),y=scrollY,owns=document.body.style.position!=='fixed',original={position:document.body.style.position,top:document.body.style.top,width:document.body.style.width,overflow:document.body.style.overflow};
  onAcquire();if(owns){document.body.style.position='fixed';document.body.style.top=`-${y}px`;document.body.style.width='100%';document.body.style.overflow='hidden';}
  const stop=watchComposeViewport(element);element.showModal();if(close.current)focusForInput(close.current,keyboard);
  return ()=>{stop();const keyboard=input.keyboard();input.dispose();element.close();if(owns){Object.assign(document.body.style,original);window.scrollTo({top:y,behavior:'instant'});}if(!document.querySelector('dialog[open]'))onRelease();if(opener.isConnected)requestAnimationFrame(()=>{if(opener.isConnected&&restoreFocus?.current!==false)focusForInput(opener,keyboard);});};
 },[opener,keyboard,onAcquire,onRelease,restoreFocus]);
 return <dialog ref={dialog} className={'compose-modal '+className} aria-labelledby={id} onCancel={e=>{e.preventDefault();e.stopPropagation();onClose();}} onClick={e=>{if(e.target!==e.currentTarget)return;const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onClose();}}>
 <header className="compose-modal__header modal-titlebar"><h2 id={id}>{title}</h2><button ref={close} type="button" className="close-control" aria-label={closeLabel} onClick={onClose}>×</button></header>
 {children}
 </dialog>;
}
