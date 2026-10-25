import {MEDIA_ACCEPT} from '../upload/media';
import {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore,type RefObject} from 'react';
import type {ComposerController,ComposerState} from '../compose/controller';
import {observeComposer} from '../compose/floating';
import {currentKeyboard,focusForInput,modalFocusInput} from '../detail/focus';
import '../styles/composer.css';
export function ComposerForm({controller,state}:{controller:ComposerController;state:ComposerState}){
 const picker=useRef<HTMLInputElement>(null),pickerOwner=useRef<string|undefined>(undefined);const locked=state.busy||!!state.uploading||!state.owner;
 return <form className="composer" aria-label="新規投稿" aria-busy={state.busy||!!state.uploading} onSubmit={event=>{event.preventDefault();void controller.send();}}>
  <textarea className="composer__input" aria-label="投稿本文" placeholder="いまどうしてる？" value={state.draft} disabled={state.busy||!state.owner} onChange={event=>controller.setDraft(event.currentTarget.value)}/>
  <div className="composer__buttons"><button type="submit" className="composer__btn" aria-label="投稿する" disabled={locked||!state.draft.trim()}>📮</button><button type="button" className="composer__btn" aria-label="画像・動画を選択してアップロード" disabled={locked} onClick={()=>{pickerOwner.current=state.owner;try{picker.current?.click();}catch{controller.imageSelectionError();}}}>🖼️</button><input ref={picker} type="file" accept={MEDIA_ACCEPT} multiple hidden onChange={event=>{const files=Array.from(event.currentTarget.files??[]);event.currentTarget.value='';if(pickerOwner.current===state.owner)void controller.uploadFiles(files);}}/></div>
  {state.uploading&&<p className="composer__upload" role="status">{state.uploading.current} / {state.uploading.total} 件目をアップロード中…</p>}
  {!!state.uploadErrors?.length&&<ul className="composer__error" role="alert">{state.uploadErrors.map((error,index)=><li key={index}>{error}</li>)}</ul>}
  {state.error&&<p className="composer__error" role="alert">{state.error}</p>}
 </form>;
}
function ComposeOverlay({controller,state,onClose,onAcquire,onRelease,opener}:{controller:ComposerController;state:ComposerState;onClose:()=>void;onAcquire:()=>void;onRelease:()=>void;opener:HTMLElement|null}){
 const dialog=useRef<HTMLDialogElement>(null),close=useRef<HTMLButtonElement>(null);
 useLayoutEffect(()=>{
  const element=dialog.current!,input=modalFocusInput(element,currentKeyboard()),y=window.scrollY,owns=document.body.style.position!=='fixed';
  const original={position:document.body.style.position,top:document.body.style.top,width:document.body.style.width,overflow:document.body.style.overflow};
  onAcquire();if(owns){document.body.style.position='fixed';document.body.style.top=`-${y}px`;document.body.style.width='100%';document.body.style.overflow='hidden';}
  let frame=0;const update=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{element.style.setProperty('--compose-vh',`${visualViewport?.height??innerHeight}px`);element.style.setProperty('--compose-top',`${visualViewport?.offsetTop??0}px`);});};
  visualViewport?.addEventListener('resize',update);visualViewport?.addEventListener('scroll',update);window.addEventListener('resize',update);update();element.showModal();if(close.current)focusForInput(close.current,input.keyboard());
  return ()=>{cancelAnimationFrame(frame);visualViewport?.removeEventListener('resize',update);visualViewport?.removeEventListener('scroll',update);window.removeEventListener('resize',update);input.dispose();element.close();if(owns){Object.assign(document.body.style,original);window.scrollTo({top:y,behavior:'instant'});}if(opener?.isConnected)requestAnimationFrame(()=>requestAnimationFrame(()=>{if(opener.isConnected&&!document.querySelector("dialog[open]"))focusForInput(opener,input.keyboard());}));onRelease();};
 },[onAcquire,onRelease,opener]);
 return <dialog ref={dialog} className="compose-modal" aria-label="新規投稿" onCancel={event=>{event.preventDefault();event.stopPropagation();onClose();}} onClick={event=>{if(event.target!==event.currentTarget)return;const r=event.currentTarget.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)onClose();}}>
  <div className="compose-modal__header"><button ref={close} aria-label="投稿フォームを閉じる" onClick={onClose}>×</button></div><ComposerForm controller={controller} state={state}/>
 </dialog>;
}
export function ComposerSurface({controller,header,blocked,onAcquire,onRelease}:{controller:ComposerController;header:RefObject<HTMLElement|null>;blocked:boolean;onAcquire:()=>void;onRelease:()=>void}){
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot),[open,setOpen]=useState(false),form=useRef<HTMLDivElement>(null),floating=useRef<HTMLButtonElement>(null),origin=useRef<HTMLElement|null>(null),completed=useRef(state.completed);
 useEffect(()=>{if(completed.current!==state.completed){completed.current=state.completed;setOpen(false);}if(!state.owner||blocked)setOpen(false);},[state.completed,state.owner,blocked]);
 useEffect(()=>{if(form.current&&floating.current)return observeComposer(form.current,floating.current,header.current,blocked||open);},[state.owner,blocked,open,header]);
 if(!state.owner)return null;
 return <><div ref={form}><ComposerForm controller={controller} state={state}/></div><button ref={floating} type="button" className="compose-floating" aria-label="投稿フォームを開く" style={{visibility:'hidden'}} onClick={event=>{origin.current=event.currentTarget;setOpen(true);}}>🖋️</button>
 {open&&<ComposeOverlay controller={controller} state={state} opener={origin.current} onClose={()=>setOpen(false)} onAcquire={onAcquire} onRelease={onRelease}/>}</>;
}
