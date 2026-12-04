import {useLayoutEffect} from 'react';
import type {SwipeMenuController} from './controller';
/** One set of dismissal listeners per TL, not per card. */
export function useSwipeMenuDismiss(controller:SwipeMenuController,enabled:boolean,scope:string){
 useLayoutEffect(()=>{controller.reset();return ()=>controller.reset();},[controller,enabled,scope]);
 useLayoutEffect(()=>{
  if(!enabled)return;let blockClick=false;
  const allowed=(target:EventTarget|null,edge=true)=>target instanceof Element&&(!!target.closest(`[data-swipe-menu="${controller.active}"]`)||edge&&!!target.closest('#home-feed [data-swipe-edge]'));
  const consume=(event:Event)=>{if(event.cancelable)event.preventDefault();event.stopImmediatePropagation();};
  const pointer=(event:PointerEvent)=>{blockClick=false;if(!controller.active||allowed(event.target))return;controller.close();blockClick=true;if(event.pointerType!=='touch'&&event.cancelable)event.preventDefault();event.stopImmediatePropagation();};
  const click=(event:MouseEvent)=>{const edge=event.target instanceof Element?event.target.closest<HTMLElement>('[data-swipe-edge]'):null;if(event.detail>0&&edge?.dataset.swipeIgnoreClick==='true'){delete edge.dataset.swipeIgnoreClick;consume(event);return;}if(blockClick){blockClick=false;consume(event);return;}if(controller.active&&!allowed(event.target,event.detail===0||!(event.target instanceof Element)||event.target.closest<HTMLElement>('[data-swipe-edge]')?.dataset.swipeInput!=='touch')){controller.close();consume(event);}};
  const key=(event:KeyboardEvent)=>{blockClick=false;if(event.key==='Escape'&&controller.busy()){controller.closeAll();consume(event);}};
  const close=()=>controller.closeAll(),hide=()=>{if(document.visibilityState==='hidden')controller.reset();};
  const observer=new MutationObserver(()=>{if(controller.busy()&&document.querySelector('dialog[open]'))controller.reset();});observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open']});
  document.addEventListener('pointerdown',pointer,true);document.addEventListener('click',click,true);document.addEventListener('keydown',key,true);document.addEventListener('visibilitychange',hide);window.addEventListener('scroll',close,{passive:true});window.addEventListener('resize',close,{passive:true});window.addEventListener('pagehide',controller.reset);
  return ()=>{observer.disconnect();document.removeEventListener('pointerdown',pointer,true);document.removeEventListener('click',click,true);document.removeEventListener('keydown',key,true);document.removeEventListener('visibilitychange',hide);window.removeEventListener('scroll',close);window.removeEventListener('resize',close);window.removeEventListener('pagehide',controller.reset);};
 },[controller,enabled]);
}
