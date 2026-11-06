import {useSwipeDismiss} from '../modal/useSwipeDismiss';
import {FilePickerGuard} from '../compose/filePicker';
import type {ComposePlacement} from '../compose/placement';
import {MEDIA_ACCEPT} from '../upload/media';
import {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore,type RefObject} from 'react';
import type {ComposerController,ComposerState} from '../compose/controller';
import {observeComposer} from '../compose/floating';
import {currentKeyboard,focusForInput,modalFocusInput} from '../detail/focus';
import '../styles/composer.css';
export function ComposerForm({controller,state,pickerGuard}:{controller:ComposerController;state:ComposerState;pickerGuard?:FilePickerGuard}){
 const picker=useRef<HTMLInputElement>(null),pickerOwner=useRef<string|undefined>(undefined);const locked=state.busy||!!state.uploading||!state.owner||state.writeReady===false;
 useEffect(()=>{const element=picker.current;if(!element||!pickerGuard)return;const finish=()=>pickerGuard.finish();element.addEventListener('cancel',finish);return ()=>element.removeEventListener('cancel',finish);},[pickerGuard]);
 return <form className="composer" aria-label="新規投稿" aria-busy={state.busy||!!state.uploading} onSubmit={event=>{event.preventDefault();void controller.send();}}>
  {state.target&&<div className="composer-target"><button className="close-control" type="button" aria-label="返信・引用モードを解除" disabled={state.busy} onClick={()=>controller.setTarget(undefined)}>×</button><span>{state.target.mode==='reply'?'返信先：':'引用元：'}</span><span className="composer-target__text">{state.target.event.content.replace(/\s+/g,' ').trim()}</span></div>}
  <textarea onKeyDown={event=>{if(event.key==='Escape'&&pickerGuard?.active){event.preventDefault();event.stopPropagation();return;}if(event.key==='Escape'&&state.target){event.preventDefault();event.stopPropagation();controller.setTarget(undefined);}}} className="composer__input" aria-label="投稿本文" placeholder={state.target?.mode==='reply'?'返信を入力...':state.target?.mode==='quote'?'引用コメントを入力...':'いまどうしてる？'} value={state.draft} disabled={state.busy||!state.owner} onChange={event=>controller.setDraft(event.currentTarget.value)}/>
  <div className="composer__buttons"><button type="submit" className="composer__btn" aria-label="投稿する" disabled={locked||!state.draft.trim()}>📮</button><button type="button" className="composer__btn" aria-label="画像・動画を選択してアップロード" disabled={locked} onClick={()=>{pickerOwner.current=state.owner;try{pickerGuard?.start();picker.current?.click();}catch{pickerGuard?.finish();controller.imageSelectionError();}}}>🖼️</button><input ref={picker} type="file" accept={MEDIA_ACCEPT} multiple hidden onChange={event=>{pickerGuard?.finish();const files=Array.from(event.currentTarget.files??[]);event.currentTarget.value='';if(pickerOwner.current===state.owner)void controller.uploadFiles(files);}}/></div>
  {state.uploading&&<p className="composer__upload" role="status">{state.uploading.current} / {state.uploading.total} 件目をアップロード中…</p>}
  {!!state.uploadErrors?.length&&<ul className="composer__error" role="alert">{state.uploadErrors.map((error,index)=><li key={index}>{error}</li>)}</ul>}
  {state.error&&<p className="composer__error" role="alert">{state.error}</p>}
 </form>;
}
function ComposeOverlay({controller,state,onClose,onAcquire,onRelease,opener}:{controller:ComposerController;state:ComposerState;onClose:(preserveTarget?:boolean)=>void;onAcquire:()=>void;onRelease:()=>void;opener:HTMLElement|null}){
 const pickerGuard=useRef(new FilePickerGuard()).current;
 useEffect(()=>()=>pickerGuard.dispose(),[pickerGuard]);
 const dialog=useRef<HTMLDialogElement>(null),close=useRef<HTMLButtonElement>(null),returnFocus=useRef(opener);returnFocus.current=opener;
 useSwipeDismiss(dialog,{handle:'.compose-modal__header',onDismiss:()=>onClose(true),keyboardSensitive:true,canStart:()=>!pickerGuard.active&&!controller.getSnapshot().busy&&!controller.getSnapshot().uploading});
 useLayoutEffect(()=>{
  const element=dialog.current!,input=modalFocusInput(element,currentKeyboard()),y=window.scrollY,owns=document.body.style.position!=='fixed';
  const original={position:document.body.style.position,top:document.body.style.top,width:document.body.style.width,overflow:document.body.style.overflow};
  onAcquire();if(owns){document.body.style.position='fixed';document.body.style.top=`-${y}px`;document.body.style.width='100%';document.body.style.overflow='hidden';}
  let frame=0;const update=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{element.style.setProperty('--compose-vh',`${visualViewport?.height??innerHeight}px`);element.style.setProperty('--compose-top',`${visualViewport?.offsetTop??0}px`);});};
  visualViewport?.addEventListener('resize',update);visualViewport?.addEventListener('scroll',update);window.addEventListener('resize',update);update();element.showModal();const initial=controller.getSnapshot().target?element.querySelector<HTMLTextAreaElement>('textarea'):close.current;if(initial)focusForInput(initial,input.keyboard());
  return ()=>{cancelAnimationFrame(frame);visualViewport?.removeEventListener('resize',update);visualViewport?.removeEventListener('scroll',update);window.removeEventListener('resize',update);input.dispose();element.close();if(owns){Object.assign(document.body.style,original);window.scrollTo({top:y,behavior:'instant'});}const opener=returnFocus.current;if(opener?.isConnected)requestAnimationFrame(()=>requestAnimationFrame(()=>{if(opener.isConnected)focusForInput(opener,input.keyboard());}));onRelease();};
 },[onAcquire,onRelease]);
 return <dialog ref={dialog} className="compose-modal" aria-label="新規投稿" onCancel={event=>{if(event.target!==event.currentTarget)return;event.preventDefault();event.stopPropagation();if(pickerGuard.active)return;if(state.target)controller.setTarget(undefined);else onClose();}} onClick={event=>{if(event.target!==event.currentTarget||pickerGuard.active)return;const r=event.currentTarget.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)onClose();}}>
  <div className="compose-modal__header"><button className="close-control" ref={close} aria-label="投稿フォームを閉じる" onClick={()=>onClose()}>×</button></div><ComposerForm controller={controller} state={state} pickerGuard={pickerGuard}/>
 </dialog>;
}
export function ComposerSurface({controller,header,blocked,request,onAcquire,onRelease,inlineHidden=false}:{inlineHidden?:boolean;request?:{sequence:number;opener:HTMLElement;placement:ComposePlacement};controller:ComposerController;header:RefObject<HTMLElement|null>;blocked:boolean;onAcquire:()=>void;onRelease:()=>void}){
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot),[open,setOpen]=useState(false),form=useRef<HTMLDivElement>(null),floating=useRef<HTMLButtonElement>(null),origin=useRef<HTMLElement|null>(null),completed=useRef(state.completed);
 useEffect(()=>{const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.defaultPrevented&&!document.querySelector('dialog[open]')&&controller.getSnapshot().target){event.preventDefault();controller.setTarget(undefined);}};document.addEventListener('keydown',escape);return ()=>document.removeEventListener('keydown',escape);},[controller]);
 useLayoutEffect(()=>{if(request){if(request.placement==='overlay'){origin.current=request.opener;setOpen(true);}else{const input=form.current?.querySelector('textarea');if(input)focusForInput(input,currentKeyboard());}}},[request]);
 useEffect(()=>{if(completed.current!==state.completed){completed.current=state.completed;setOpen(false);}if(!state.owner)setOpen(false);},[state.completed,state.owner,blocked]);
 useEffect(()=>{if(form.current&&floating.current)return observeComposer(form.current,floating.current,header.current,blocked||open);},[state.owner,blocked,open,header]);
 if(!state.owner)return null;
 return <><div ref={form} hidden={inlineHidden} data-compose-inline><ComposerForm controller={controller} state={state}/></div><button ref={floating} type="button" className="compose-floating" aria-label="投稿フォームを開く" style={{visibility:'hidden'}} onClick={event=>{origin.current=event.currentTarget;setOpen(true);}}>🖋️</button>
 {open&&<ComposeOverlay controller={controller} state={state} opener={origin.current} onClose={preserveTarget=>{if(!preserveTarget)controller.clearTarget();setOpen(false);}} onAcquire={onAcquire} onRelease={onRelease}/>}</>;
}
