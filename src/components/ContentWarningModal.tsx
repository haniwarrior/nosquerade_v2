import {useId,useLayoutEffect,useRef,useState} from 'react';
import {useSwipeDismiss} from '../modal/useSwipeDismiss';
import {focusForInput,modalFocusInput} from '../detail/focus';
import {watchComposeViewport} from '../compose/viewport';
import '../styles/composer.css';
import '../styles/content-warning.css';
export function ContentWarningModal({reason,opener,keyboard,onConfirm,onClose,onAcquire,onRelease}:{reason?:string;opener:HTMLElement;keyboard:boolean;onConfirm:(reason:string)=>void;onClose:()=>void;onAcquire:()=>void;onRelease:()=>void}){
 const [value,setValue]=useState(reason??''),dialog=useRef<HTMLDialogElement>(null),close=useRef<HTMLButtonElement>(null),id=useId();
 useSwipeDismiss(dialog,{handle:'.compose-modal__header',onDismiss:onClose,keyboardSensitive:true});
 useLayoutEffect(()=>{
  const element=dialog.current!,input=modalFocusInput(element,keyboard),y=scrollY,owns=document.body.style.position!=='fixed',original={position:document.body.style.position,top:document.body.style.top,width:document.body.style.width,overflow:document.body.style.overflow};
  onAcquire();if(owns){document.body.style.position='fixed';document.body.style.top=`-${y}px`;document.body.style.width='100%';document.body.style.overflow='hidden';}
  const stop=watchComposeViewport(element);element.showModal();if(close.current)focusForInput(close.current,keyboard);
  return ()=>{stop();const keyboard=input.keyboard();input.dispose();element.close();if(owns){Object.assign(document.body.style,original);window.scrollTo({top:y,behavior:'instant'});}if(!document.querySelector('dialog[open]'))onRelease();if(opener.isConnected)requestAnimationFrame(()=>{if(opener.isConnected)focusForInput(opener,keyboard);});};
 },[opener,keyboard,onAcquire,onRelease]);
 return <dialog ref={dialog} className="compose-modal cw-modal" aria-labelledby={id} onCancel={e=>{e.preventDefault();e.stopPropagation();onClose();}} onClick={e=>{if(e.target!==e.currentTarget)return;const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onClose();}}>
 <header className="compose-modal__header modal-titlebar"><h2 id={id}>CW（コンテンツ警告）</h2><button ref={close} type="button" className="close-control" aria-label="CW設定を閉じる" onClick={onClose}>×</button></header>
 <form className="cw-modal__body" onSubmit={e=>{e.preventDefault();onConfirm(value);}}><label>警告理由（任意）<input type="text" value={value} onChange={e=>setValue(e.currentTarget.value)}/></label><div className="cw-modal__actions"><button type="button" onClick={onClose}>キャンセル</button><button className="cw-modal__save" type="submit">確定</button></div></form>
 </dialog>;
}
