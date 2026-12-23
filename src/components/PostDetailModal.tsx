import {addressTarget} from '../post/addressTarget';
import {SwipeMenuCard} from './SwipeMenuCard';
import {SwipeMenuController} from '../swipeMenu/controller';
import {useSwipeMenuDismiss} from '../swipeMenu/dismiss';
import {referenceKey,coordinateOf} from '../post/coordinate';
import {useSwipeDismiss} from '../modal/useSwipeDismiss';
import {currentKeyboard,focusForInput,modalFocusInput} from '../detail/focus';
import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type {Lookup} from '../nostr/repository';
import type { DetailController } from '../detail/controller';
import type { TimelineStore } from '../timeline/store';
import { PostCard } from './PostCard';
import '../styles/post-detail.css';
export function PostDetailModal({notice,prefetchEnabled=true,operationError,controller,store,getQuote,viewer,getKnownEvent,opener}:{notice?:string;prefetchEnabled?:boolean;operationError?:string;controller:DetailController;store:TimelineStore;opener?:HTMLElement;getQuote?:Lookup;viewer?:string;getKnownEvent?:(id:string)=>import('../timeline/store').Note|undefined}) {
  const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot);
  const dialog=useRef<HTMLDialogElement>(null);
  // The dialog already pauses the TL; its menu must not acquire or release that pause.
  const menus=useMemo(()=>new SwipeMenuController(()=>()=>{}),[]);
  useSwipeMenuDismiss(menus,state.open,JSON.stringify([viewer,state.pageKey,state.note?.id,state.list?.key]),dialog);
  const close=useRef<HTMLButtonElement>(null);
  const content=useRef<HTMLDivElement>(null);
  useSwipeDismiss(dialog,{enabled:state.open,handle:'.post-modal__toolbar, .post-card--detail > .post-top',onDismiss:controller.close});
  const positions=useRef(new Map<string,number>());
  const remember=()=>{
    const key=state.list?.key??state.pageKey??state.note?.id;if(state.status!=='ready'||!key||!content.current)return;
    positions.current.set(key,content.current.scrollTop);
    if(positions.current.size>32)positions.current.delete(positions.current.keys().next().value!);
  };
  useLayoutEffect(()=>{
    if(!state.open) return;
    const element=dialog.current!;
    const input=modalFocusInput(element,currentKeyboard());
    const focus=opener??(document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const y=window.scrollY;
    const original={position:document.body.style.position,top:document.body.style.top,width:document.body.style.width,overflow:document.body.style.overflow};
    store.pause(true);
    document.body.style.position='fixed';document.body.style.top=`-${y}px`;
    document.body.style.width='100%';document.body.style.overflow='hidden';
    element.showModal();if(close.current)focusForInput(close.current,input.keyboard());
    return ()=>{
      input.dispose();element.close();Object.assign(document.body.style,original);
      if(focus?.isConnected)focusForInput(focus,input.keyboard());window.scrollTo({top:y,behavior:'instant'});
      store.setAtTop(y<=8);store.pause(false);
      // Defer any top-of-feed merge until after scroll restoration.
      store.setAtTop(y<=8);
    };
  },[state.open,store,opener]);
  useLayoutEffect(()=>{
    if(!state.open)positions.current.clear();
    if(content.current)content.current.scrollTop=state.status==='ready'&&state.note?positions.current.get(state.pageKey??state.note.id)??0:state.list?positions.current.get(state.list.key)??0:0;
  },[state.open,state.note?.id,state.pageKey,state.list?.key,state.status]);
  return <dialog ref={dialog} className="post-modal" aria-labelledby="post-modal-title"
    onCancel={event=>{event.preventDefault();event.stopPropagation();controller.close();}}
    onClick={event=>{
      if(event.target!==event.currentTarget) return;
      const rect=event.currentTarget.getBoundingClientRect();
      if(event.clientX<rect.left || event.clientX>rect.right || event.clientY<rect.top || event.clientY>rect.bottom) controller.close();
    }}>
    <div className="post-modal__toolbar">
      <button className="post-modal__back" onClick={()=>{remember();controller.back();}} disabled={!state.canBack}>← 戻る</button>
      <h2 id="post-modal-title">{state.list?'Reference':state.referenceType==='reference'?'参照先の投稿':state.referenceType==='reaction'?'リアクション対象の投稿':state.referenceType==='quote'?'引用元の投稿':state.referenceType==='repost'?'リポスト元の投稿':'返信先の投稿'}</h2>
      <button className="post-modal__close close-control" aria-label="閉じる" ref={close} onClick={controller.close}>×</button>
    </div>
    <div ref={state.list?content:undefined} onScroll={state.list?remember:undefined} className={state.list?"post-modal__content post-modal__content--references":"post-modal__content"} aria-busy={state.status==='loading'}>
      {state.status==='loading' && <p role="status">{state.referenceType==='reaction'?'リアクション対象を読み込んでいます…':state.referenceType==='quote'?'引用元を読み込んでいます…':state.referenceType==='repost'?'元投稿を読み込んでいます…':'返信先を読み込んでいます…'}</p>}
      {state.list&&<>{state.list.items.map((row,index)=><div key={referenceKey(row.reference)} data-reference-index={index}>{row.note&&row.status==='ready'?<SwipeMenuCard id={row.note.id+':'+index} note={row.note} fixed={!coordinateOf(row.reference)} controller={menus}><PostCard reactionDetail quoteEnabled={prefetchEnabled} viewer={viewer} getKnownEvent={getKnownEvent} note={row.note} articleMode={row.note.kind===30023||addressTarget(row.note)?(coordinateOf(row.reference)?'latest':'fixed'):undefined} truncate={false} onReply={target=>{remember();controller.follow(target);}} onQuote={target=>{remember();controller.follow(target,'quote');}} onRepost={target=>{remember();controller.follow(target,'repost');}} onReaction={target=>{remember();controller.follow(target,'reaction');}} getQuote={getQuote}/></SwipeMenuCard>:<div className="quote-card" role="status">{row.status==='error'?row.message:'参照先を読み込んでいます…'}</div>}</div>)}{state.list.items.length<state.list.total&&<div className="user-page__more"><button type="button" onClick={controller.moreReferences}>さらに読み込む</button></div>}</>}
      {state.note && state.status==='ready' && <SwipeMenuCard key={state.pageKey??state.note.id} id={state.note.id} note={state.note} fixed={state.fixedReference??state.articleMode==='fixed'} controller={menus}><PostCard quoteEnabled={prefetchEnabled} viewer={viewer} getKnownEvent={getKnownEvent} note={state.note} articleMode={state.articleMode} truncate={false} detail bodyRef={content} onBodyScroll={remember} onReply={target=>{remember();controller.follow(target);}} onQuote={target=>{remember();controller.follow(target,'quote');}} onRepost={target=>{remember();controller.follow(target,'repost');}} onReaction={target=>{remember();controller.follow(target,'reaction');}} getQuote={getQuote}/></SwipeMenuCard>}
      {operationError&&<p role="alert">{operationError}</p>}
      {state.message && <p role="status">{state.message}</p>}
    </div>
    {notice&&<div className="swipe-action-notice" role="status">{notice}</div>}
  </dialog>;
}
