import {useCallback,useId,useLayoutEffect,useRef,useSyncExternalStore,type CSSProperties,type ReactNode} from 'react';
import {bindSwipeTouches} from '../modal/swipeListeners';
import {MenuGesture,MENU_DURATION,MENU_THRESHOLD,MENU_WIDTH,MENU_EDGE,menuFrames,type SwipeMenuController} from '../swipeMenu/controller';
import '../styles/swipe-menu.css';
/** TL-only shell. The existing PostCard and every inner preview stay unchanged. */
export function SwipeMenuCard({id,controller,children}:{id:string;controller:SwipeMenuController;children:ReactNode}){
 const surface=useRef<HTMLDivElement>(null),edge=useRef<HTMLButtonElement>(null),copy=useRef<HTMLButtonElement>(null),input=useRef('mouse'),menuId=useId();
 const subscribe=useCallback((fn:()=>void)=>controller.subscribe(id,fn),[controller,id]),snapshot=useCallback(()=>controller.get(id),[controller,id]);
 const entry=useSyncExternalStore(subscribe,snapshot,snapshot);
 useLayoutEffect(()=>()=>controller.forget(id),[controller,id]);
 useLayoutEffect(()=>{
  const node=surface.current!,phase=entry?.phase,target=entry?.offset??0;
  if(phase==='closing'&&entry?.keyboard&&document.activeElement===copy.current)edge.current?.focus({preventScroll:true});
  if(phase!=='opening'&&phase!=='closing'){node.style.transform=`translateX(${target}px)`;if(phase==='open'&&entry?.keyboard)copy.current?.focus({preventScroll:true});return;}
  const finish=()=>{node.style.transform=`translateX(${target}px)`;controller.finish(id,entry!.sequence);};
  if(matchMedia('(prefers-reduced-motion: reduce)').matches||!node.animate){finish();return;}
  const animation=node.animate(menuFrames(getComputedStyle(node).transform,phase==='opening'),{duration:MENU_DURATION,easing:'ease-out',fill:'forwards'});animation.onfinish=finish;
  return ()=>{node.style.transform=getComputedStyle(node).transform;animation.onfinish=null;animation.cancel();};
 },[controller,id,entry]);
 useLayoutEffect(()=>{
  const node=edge.current!,gesture=new MenuGesture();let identifier:number|undefined,origin=0;
  const cancel=()=>{if(gesture.phase==='dragging')controller.close(id);identifier=undefined;gesture.reset();};
  const off=bindSwipeTouches(node,{
   start:event=>{input.current='touch';node.dataset.swipeInput='touch';delete node.dataset.swipeIgnoreClick;if(event.touches.length!==1)return;const p=event.touches[0],transform=getComputedStyle(surface.current!).transform;origin=transform==='none'?0:Math.min(0,new DOMMatrixReadOnly(transform).m41);identifier=p.identifier;gesture.start(p.clientX,p.clientY);},
   moreTouches:event=>{if(event.touches.length!==1)cancel();},
   move:event=>{if(identifier===undefined)return;if(gesture.phase==='dragging'&&controller.get(id)?.phase!=='dragging'){cancel();return;}const p=Array.from(event.touches).find(t=>t.identifier===identifier);if(!p||event.touches.length!==1){cancel();return;}if(gesture.move(p.clientX,p.clientY)){if(!event.cancelable){cancel();return;}event.preventDefault();controller.drag(id,origin-gesture.distance);}},
   end:event=>{if(identifier===undefined||!Array.from(event.changedTouches).some(p=>p.identifier===identifier))return;if(gesture.phase==='dragging'&&controller.get(id)?.phase!=='dragging'){cancel();return;}const claimed=gesture.phase==='dragging',open=Math.abs(origin-gesture.distance)>=MENU_THRESHOLD;identifier=undefined;gesture.reset();if(claimed){node.dataset.swipeIgnoreClick='true';if(event.cancelable)event.preventDefault();if(open)controller.open(id);else controller.close(id);}},
   cancel,
  });return ()=>{off();};
 },[id,controller]);
 return <div className="post-swipe" style={{'--swipe-menu-width':`${MENU_WIDTH}px`,'--swipe-menu-edge':`${MENU_EDGE}px`} as CSSProperties} data-swipe-id={id} data-menu-phase={entry?.phase??'closed'}><div className="post-swipe__clip"><div className="post-swipe__deck">
 <div id={menuId} className="post-swipe__menu" data-swipe-menu={id} role="group" aria-label="投稿の操作" hidden={!entry} inert={entry?.phase!=='open'}><button ref={copy} type="button" className="button-neutral post-swipe__copy" aria-label="コピー（未実装）" onClick={()=>{/* Phase 1: intentionally no clipboard, event mutation or success notice. */}}>⧉</button></div>
 <div ref={surface} className="post-swipe__surface">{children}<button ref={edge} type="button" className="post-swipe__edge" data-swipe-edge aria-label="投稿カードのメニューを開く" aria-controls={menuId} aria-expanded={entry?.phase==='open'||entry?.phase==='opening'} onPointerDown={e=>{input.current=e.pointerType;e.currentTarget.dataset.swipeInput=e.pointerType;delete e.currentTarget.dataset.swipeIgnoreClick;}} onClick={e=>{e.preventDefault();e.stopPropagation();if(e.detail===0||input.current==='mouse')controller.open(id,e.detail===0);}}><span aria-hidden="true">‹</span></button></div>
 </div></div></div>;
}
