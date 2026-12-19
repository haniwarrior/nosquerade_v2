import {useLayoutEffect,useRef,type ReactNode,type RefObject} from 'react';
import {currentKeyboard,focusForInput,modalFocusInput} from '../detail/focus';

export function ConfirmDialog({opener,onAcquire,onRelease,onClose,titleId,children}:{
 opener:HTMLElement|null;onAcquire?:()=>void;onRelease?:()=>void;onClose:()=>void;
 titleId:string;children:(cancel:RefObject<HTMLButtonElement|null>)=>ReactNode;
}){
 const dialog=useRef<HTMLDialogElement>(null),cancel=useRef<HTMLButtonElement>(null);
 useLayoutEffect(()=>{const el=dialog.current!,focus=opener??document.activeElement as HTMLElement,y=scrollY,owns=document.body.style.position!=='fixed',saved={position:document.body.style.position,top:document.body.style.top,width:document.body.style.width,overflow:document.body.style.overflow};const input=modalFocusInput(el,currentKeyboard());onAcquire?.();if(owns){document.body.style.position='fixed';document.body.style.top=`-${y}px`;document.body.style.width='100%';document.body.style.overflow='hidden';}el.showModal();if(cancel.current)focusForInput(cancel.current,input.keyboard());return ()=>{input.dispose();el.close();if(owns){Object.assign(document.body.style,saved);scrollTo({top:y,behavior:'instant'});}if(focus?.isConnected)focusForInput(focus,input.keyboard());onRelease?.();};},[onAcquire,onRelease,opener]);
 return <dialog ref={dialog} className="user-info follow-confirm" aria-labelledby={titleId} onCancel={e=>{e.preventDefault();e.stopPropagation();onClose();}} onClick={e=>{if(e.target!==e.currentTarget)return;const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onClose();}}>
 {children(cancel)}</dialog>;
}
