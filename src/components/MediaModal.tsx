import {useSwipeDismiss} from '../modal/useSwipeDismiss';
import {currentKeyboard,focusForInput,modalFocusInput} from '../detail/focus';
import {useLayoutEffect,useRef,useState} from 'react';
import type {MediaTarget} from '../media/context';
import '../styles/media-modal.css';
/** The last showModal() owns the native top layer; the detail dialog stays open underneath. */
export function MediaModal({target,opener,onClose,onAcquire,onRelease}:{target:MediaTarget;opener:HTMLElement|null;onClose:()=>void;onAcquire:()=>void;onRelease:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null),surface=useRef<HTMLDivElement>(null),video=useRef<HTMLVideoElement>(null);
  const [status,setStatus]=useState<'loading'|'ready'|'error'>('loading');
  useSwipeDismiss(dialog,{handle:'.media-modal__surface',onDismiss:onClose,canStart:()=>!document.fullscreenElement&&!(video.current as HTMLVideoElement&{webkitDisplayingFullscreen?:boolean}|null)?.webkitDisplayingFullscreen});
  useLayoutEffect(()=>{
    const element=dialog.current!,player=video.current;
    const input=modalFocusInput(element,currentKeyboard());
    onAcquire();
    if(player&&player.getAttribute('src')!==target.url)player.src=target.url;
    const focus=opener??(document.activeElement instanceof HTMLElement?document.activeElement:null);
    // A detail dialog already owns the page lock. Never overwrite or release that lock here.
    const ownsLock=document.body.style.position!=='fixed',y=window.scrollY;
    const original={position:document.body.style.position,top:document.body.style.top,width:document.body.style.width,overflow:document.body.style.overflow};
    if(ownsLock){document.body.style.position='fixed';document.body.style.top=`-${y}px`;document.body.style.width='100%';document.body.style.overflow='hidden';}
    element.showModal();surface.current?.focus({preventScroll:true});
    return ()=>{
      if(player){player.pause();player.removeAttribute('src');player.load();}
      input.dispose();element.close();
      if(ownsLock){Object.assign(document.body.style,original);window.scrollTo({top:y,behavior:'instant'});}
      if(focus?.isConnected)focusForInput(focus,input.keyboard());
      onRelease();
    };
  },[opener,onAcquire,onRelease,target.url]);
  const failed=status==='error';
  return <dialog ref={dialog} className="media-modal" aria-label={target.kind==='image'?'画像の表示':'動画の表示'}
    onCancel={event=>{event.preventDefault();event.stopPropagation();onClose();}}
    onClick={event=>{if(event.target===event.currentTarget)onClose();}}>
    <div ref={surface} className={`media-modal__surface${target.kind==='video'?' media-modal__surface--video':' media-modal__surface--image'}`} tabIndex={-1} onClick={event=>event.stopPropagation()} aria-busy={status==='loading'}>
      {target.kind==='image'?<figure className="media-modal__photo">
        {!failed&&<img draggable={false} src={target.url} alt="投稿の画像" referrerPolicy="no-referrer" onLoad={()=>setStatus('ready')} onError={()=>setStatus('error')}/>}
        {status!=='ready'&&<p role="status">{failed?'画像を読み込めませんでした':'画像を読み込んでいます…'}</p>}
      </figure>:<>
        {!failed&&<video ref={video} src={target.url} controls playsInline preload="metadata" onLoadedMetadata={()=>setStatus('ready')} onError={()=>setStatus('error')}/>}
        {status!=='ready'&&<p role="status">{failed?'動画を再生できませんでした':'動画を読み込んでいます…'}</p>}
      </>}
    </div>
  </dialog>;
}
