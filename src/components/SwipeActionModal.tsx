import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {useSwipeDismiss} from '../modal/useSwipeDismiss';
import {focusForInput,modalFocusInput} from '../detail/focus';
import {watchComposeViewport} from '../compose/viewport';
import {swipeCopyValue,swipeCopyChoices,swipeCopyLabels,type CopyChoice,type MoveChoice} from '../swipeMenu/actions';
import type {SwipeAction} from '../swipeMenu/context';
import '../styles/composer.css';
export function SwipeActionModal({around,action,onClose,onMove,onCopied,onRate,onBookmark}:{around?:boolean;action:SwipeAction;onClose:()=>void;onMove:(choice:MoveChoice)=>void;onCopied:(message:string)=>void;onRate:(color:'yellow'|'red')=>Promise<void>;onBookmark?:()=>Promise<string>}){
 const dialog=useRef<HTMLDialogElement>(null),close=useRef<HTMLButtonElement>(null),id=useId(),alive=useRef(false),pending=useRef(false),completed=useRef(false),[busy,setBusy]=useState(false),[error,setError]=useState<string>();
 useSwipeDismiss(dialog,{handle:'.compose-modal__header',onDismiss:onClose});
 useLayoutEffect(()=>{
  alive.current=true;const el=dialog.current!,input=modalFocusInput(el,action.keyboard),y=scrollY,owns=document.body.style.position!=='fixed',original={position:document.body.style.position,top:document.body.style.top,width:document.body.style.width,overflow:document.body.style.overflow};
  // Native dialog makes the background inert; preserve the menu and its existing hold.
  const release=action.controller.protectDismiss(onClose);
  if(owns){document.body.style.position='fixed';document.body.style.top=`-${y}px`;document.body.style.width='100%';document.body.style.overflow='hidden';}
  const stop=watchComposeViewport(el);el.showModal();focusForInput(close.current!,action.keyboard);
  return ()=>{alive.current=false;stop();const keyboard=input.keyboard();input.dispose();el.close();if(owns){Object.assign(document.body.style,original);window.scrollTo({top:y,behavior:'instant'});}requestAnimationFrame(()=>{const target=!completed.current&&action.returnTarget?.isConnected&&!action.returnTarget.closest('[inert]')?action.returnTarget:action.opener;if(target.isConnected)focusForInput(target,keyboard);requestAnimationFrame(release);});};
 },[action]);
 async function copy(choice:CopyChoice){
  if(pending.current)return;pending.current=true;setBusy(true);setError(undefined);
  try{const value=swipeCopyValue(action.note,choice);if(!navigator.clipboard?.writeText)throw Error('clipboard unavailable');await navigator.clipboard.writeText(value);if(!alive.current)return;completed.current=true;action.controller.closeAll();onCopied(choice==='author'?'投稿者のnpubをコピーしました':choice==='event'?'イベントIDをコピーしました':choice==='address'?'イベントアドレスをコピーしました':'イベントJSONをコピーしました');onClose();}
  catch{if(alive.current)setError('コピーできませんでした。もう一度お試しください。');}
  finally{pending.current=false;if(alive.current)setBusy(false);}
 }
 async function rate(color:'yellow'|'red'){if(pending.current)return;pending.current=true;setBusy(true);setError(undefined);try{await onRate(color);if(!alive.current)return;completed.current=true;action.controller.closeAll();onClose();}catch(e){if(alive.current)setError(e instanceof Error?e.message:'低評価を保存できませんでした。');}finally{pending.current=false;if(alive.current)setBusy(false);}}
 const started=useRef(false);
 async function bookmark(){if(pending.current)return;pending.current=true;setBusy(true);setError(undefined);try{if(!onBookmark)throw Error('ブックマーク機能を利用できません。');const notice=await onBookmark();if(!alive.current)return;completed.current=true;action.controller.closeAll();onCopied(notice);onClose();}catch(e){if(alive.current)setError(e instanceof Error?e.message:'登録できませんでした。');}finally{pending.current=false;if(alive.current)setBusy(false);}}
 useEffect(()=>{if(action.mode==='bookmark'&&!started.current){started.current=true;void bookmark();}},[action]);
 const title=action.mode==='copy'?'コピー':action.mode==='move'?'移動':action.mode==='bookmark'?'ブックマーク':'低評価';
 return <dialog ref={dialog} className="compose-modal swipe-action-modal" aria-labelledby={id} onCancel={e=>{e.preventDefault();e.stopPropagation();onClose();}} onClick={e=>{if(e.target!==e.currentTarget)return;const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onClose();}}>
 <header className="compose-modal__header modal-titlebar"><h2 id={id}>{title}</h2><button type="button" className="close-control" ref={close} aria-label={`${title}を閉じる`} onClick={onClose}>×</button></header>
 <div className="swipe-action-modal__choices" aria-busy={busy}>{action.mode==='bookmark'?<><p role="status">{busy?'ブックマークを確認しています…':''}</p>{error&&<p role="alert">{error}</p>}{error&&<button className="button-neutral" disabled={busy} onClick={()=>void bookmark()}>再試行</button>}</>:action.mode==='rate'?<>{(['yellow','red'] as const).map((color,i)=><button type="button" className="button-neutral" key={color} disabled={busy} onClick={()=>void rate(color)}>{['🟨 イエローカード','🟥 レッドカード'][i]}</button>)}</>:action.mode==='copy'?<>{swipeCopyChoices(action.note).map((choice)=><button type="button" className="button-neutral" key={choice} disabled={busy} onClick={()=>void copy(choice)}>{swipeCopyLabels[choice]}</button>)}</>:<>{((around?['author','event','around']:['author','event']) as MoveChoice[]).map((choice,i)=><button type="button" className="button-neutral" key={choice} onClick={()=>{try{onMove(choice);completed.current=true;}catch{setError('移動できませんでした。');}}}>{['投稿者のページ','イベントページ','前後のタイムライン'][i]}</button>)}</>}{error&&action.mode!=='bookmark'&&<p role="alert">{error}</p>}</div>
 </dialog>;
}
