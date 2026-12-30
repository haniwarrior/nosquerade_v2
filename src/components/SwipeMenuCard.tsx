import {SwipeActionContext,RatingViewerContext} from '../swipeMenu/context';
import type {Note} from '../timeline/store';
import {currentKeyboard} from '../detail/focus';
import {useCallback,useContext,useId,useLayoutEffect,useRef,useSyncExternalStore,type CSSProperties,type ReactNode} from 'react';
import {bindSwipeTouches} from '../modal/swipeListeners';
import {MenuGesture,MENU_DURATION,MENU_THRESHOLD,MENU_WIDTH,MENU_EDGE,MENU_TOUCH_EDGE,menuFrames,type SwipeMenuController} from '../swipeMenu/controller';
/** Outer-card shell. The existing PostCard and every inner preview stay unchanged. */
export function SwipeMenuCard({id,note,fixed,customMenu,controller,children}:{id:string;note?:Note;fixed?:boolean;customMenu?:ReactNode;controller:SwipeMenuController;children:ReactNode}){
 const surface=useRef<HTMLDivElement>(null),edge=useRef<HTMLButtonElement>(null),copy=useRef<HTMLButtonElement>(null),menu=useRef<HTMLDivElement>(null),input=useRef('mouse'),menuId=useId();
 const subscribe=useCallback((fn:()=>void)=>controller.subscribe(id,fn),[controller,id]),snapshot=useCallback(()=>controller.get(id),[controller,id]);
 const entry=useSyncExternalStore(subscribe,snapshot,snapshot);
 const viewer=useContext(RatingViewerContext),canRate=!!note&&!!viewer&&viewer!==note.pubkey,buttons=customMenu?1:2+(viewer?1:0)+(canRate?1:0),width=customMenu?68:MENU_WIDTH+(buttons-2)*52;
 const openAction=useContext(SwipeActionContext);
 const action=(mode:'copy'|'move'|'rate'|'bookmark',returnTarget:HTMLElement)=>{if(!note||controller.dismissalProtected||mode==='rate'&&!canRate)return;openAction?.({note,fixed,mode,opener:edge.current!,returnTarget,keyboard:currentKeyboard(),controller});};
 const expanded=entry?.phase==='open'||entry?.phase==='opening';
 useLayoutEffect(()=>()=>controller.forget(id),[controller,id]);
 useLayoutEffect(()=>{
  const node=surface.current!,phase=entry?.phase,target=entry?.offset??0;
  if(phase==='closing'&&(entry?.keyboard||currentKeyboard())&&menu.current?.contains(document.activeElement))edge.current?.focus({preventScroll:true});
  if(phase!=='opening'&&phase!=='closing'){node.style.transform=`translateX(${target}px)`;if(phase==='open'&&entry?.keyboard)menu.current?.querySelector<HTMLButtonElement>('button')?.focus({preventScroll:true});return;}
  const finish=()=>{node.style.transform=`translateX(${target}px)`;controller.finish(id,entry!.sequence);};
  if(matchMedia('(prefers-reduced-motion: reduce)').matches||!node.animate){finish();return;}
  const animation=node.animate(menuFrames(getComputedStyle(node).transform,phase==='opening',entry!.width),{duration:MENU_DURATION,easing:'ease-out',fill:'forwards'});animation.onfinish=finish;
  return ()=>{node.style.transform=getComputedStyle(node).transform;animation.onfinish=null;animation.cancel();};
 },[controller,id,entry]);
 useLayoutEffect(()=>{
  const node=edge.current!,gesture=new MenuGesture();let identifier:number|undefined,origin=0;
  const cancel=()=>{if(gesture.phase==='dragging')controller.close(id);identifier=undefined;gesture.reset();};
  const off=bindSwipeTouches(surface.current!,{
   start:event=>{if(controller.dismissalProtected)return;input.current='touch';node.dataset.swipeInput='touch';delete node.dataset.swipeIgnoreClick;delete surface.current!.dataset.swipeIgnoreClick;if(event.touches.length!==1)return;const p=event.touches[0];if(!menuTouchStart(surface.current!,event.target,p.clientX,p.clientY))return;const transform=getComputedStyle(surface.current!).transform;origin=transform==='none'?0:Math.min(0,new DOMMatrixReadOnly(transform).m41);identifier=p.identifier;gesture.start(p.clientX,p.clientY);},
   moreTouches:event=>{if(event.touches.length!==1)cancel();},
   move:event=>{if(identifier===undefined)return;if(gesture.phase==='dragging'&&controller.get(id)?.phase!=='dragging'){cancel();return;}const p=Array.from(event.touches).find(t=>t.identifier===identifier);if(!p||event.touches.length!==1){cancel();return;}if(gesture.move(p.clientX,p.clientY,width)){if(!event.cancelable){cancel();return;}event.preventDefault();controller.drag(id,origin-gesture.distance,width);}},
   end:event=>{if(identifier===undefined||!Array.from(event.changedTouches).some(p=>p.identifier===identifier))return;if(gesture.phase==='dragging'&&controller.get(id)?.phase!=='dragging'){cancel();return;}const claimed=gesture.phase==='dragging',open=Math.abs(origin-gesture.distance)>=MENU_THRESHOLD;identifier=undefined;gesture.reset();if(claimed){surface.current!.dataset.swipeIgnoreClick='true';if(event.cancelable)event.preventDefault();if(open)controller.open(id,false,width);else controller.close(id);}},
   cancel,
  });return ()=>{off();};
 },[id,controller,width]);
 return <div className="post-swipe" style={{'--swipe-menu-width':`${width}px`,'--swipe-menu-buttons':`${buttons*44+(buttons-1)*8}px`,'--swipe-menu-edge':`${MENU_EDGE}px`} as CSSProperties} data-swipe-id={id} data-menu-phase={entry?.phase??'closed'}><div className="post-swipe__clip"><div className="post-swipe__deck">
 <div ref={menu} id={menuId} className="post-swipe__menu" data-swipe-menu={id} role="group" aria-label="投稿の操作" hidden={!entry} inert={entry?.phase!=='open'}>{customMenu??<>{canRate&&<button type="button" className="button-neutral post-swipe__copy" aria-label="低評価" onClick={e=>action('rate',e.currentTarget)}>👎</button>}{viewer&&<button type="button" className="button-neutral post-swipe__copy" aria-label="ブックマーク" onClick={e=>action('bookmark',e.currentTarget)}>🔖</button>}<button ref={copy} type="button" className="button-neutral post-swipe__copy" aria-label="コピー" onClick={e=>action('copy',e.currentTarget)}>⧉</button><button type="button" className="button-neutral post-swipe__copy" aria-label="移動" onClick={e=>action('move',e.currentTarget)}>↗</button></>}</div>
 <div ref={surface} className="post-swipe__surface" onPointerDownCapture={()=>{delete surface.current!.dataset.swipeIgnoreClick;}}>{children}<button ref={edge} type="button" className="post-swipe__edge" data-swipe-edge aria-label={expanded?'投稿カードのメニューを閉じる':'投稿カードのメニューを開く'} aria-controls={menuId} aria-expanded={expanded} onPointerDown={e=>{input.current=e.pointerType;e.currentTarget.dataset.swipeInput=e.pointerType;delete e.currentTarget.dataset.swipeIgnoreClick;}} onClick={e=>{e.preventDefault();e.stopPropagation();if(controller.dismissalProtected)return;if(e.detail===0||input.current==='mouse'){if(expanded)controller.close(id);else controller.open(id,e.detail===0,width);}}}><span aria-hidden="true">{expanded?'›':'‹'}</span></button></div>
 </div></div></div>;
}

/** No transparent touch overlay: exclude controls and rendered text inside the wider edge. */
export function menuTouchStart(surface:HTMLElement,target:EventTarget|null,x:number,y:number){
 const rect=surface.getBoundingClientRect();
 if(x<rect.right-MENU_TOUCH_EDGE||x>rect.right||y<rect.top||y>rect.bottom)return false;
 const element=target instanceof Element?target:null;
 if(element?.closest('[data-swipe-edge]'))return true;
 if(element?.closest('button,a,input,textarea,select,video,audio,img,[data-emoji-preview],summary,[role="button"],[contenteditable]:not([contenteditable="false"])'))return false;
 // Range rects cover actual glyph runs, rather than blocking the entire text container.
 const walker=document.createTreeWalker(element??surface,NodeFilter.SHOW_TEXT);let text:Node|null;
 while((text=walker.nextNode())){const range=document.createRange();range.selectNodeContents(text);if(Array.from(range.getClientRects()).some(r=>x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom))return false;}
 return true;
}
