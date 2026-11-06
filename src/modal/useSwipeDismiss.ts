import {useLayoutEffect,useRef,type RefObject} from 'react';
import {SwipeGesture,swipeOpacity,exitDistance,keyboardMayBeOpen,SWIPE_CLOSE_MS,SWIPE_RETURN_MS} from './swipe';
import '../styles/modal-swipe.css';
const controls='button,a,input,textarea,select,video,audio,summary,[role="button"],[role="slider"],[contenteditable]:not([contenteditable="false"]),[data-swipe-ignore]';
const editing='textarea,input:not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]),[contenteditable]:not([contenteditable="false"])';
export interface SwipeOptions {enabled?:boolean;handle:string;onDismiss:()=>void;canStart?:()=>boolean;keyboardSensitive?:boolean}
export function useSwipeDismiss(ref:RefObject<HTMLDialogElement|null>,options:SwipeOptions){
 const latest=useRef(options);latest.current=options;
 useLayoutEffect(()=>{
  const dialog=ref.current;if(!dialog||options.enabled===false)return;
  return attachSwipeDismiss(dialog,()=>latest.current);
 },[ref,options.enabled]);
}
/** Touch move is non-passive only for a candidate started on a permitted non-control handle. */
export function attachSwipeDismiss(dialog:HTMLDialogElement,options:()=>SwipeOptions){
 const gesture=new SwipeGesture();let identifier:number|undefined,frame=0,timer:ReturnType<typeof setTimeout>|undefined,ended=false,claimed=false,suppressClick=false;
 let baseline=Math.max(innerHeight,document.documentElement.clientHeight),settleCleanup=()=>{},watch:MutationObserver|undefined;
 dialog.classList.add('modal-swipe');
 const top=()=>{
  if(!dialog.open||document.visibilityState==='hidden')return false;
  // Backdrop hit testing also returns the top-layer dialog when the center is outside its box.
  return document.elementFromPoint(innerWidth/2,innerHeight/2)?.closest('dialog')===dialog;
 };
 const allowed=()=>{
  if(!top()||options().canStart?.()===false)return false;
  if(!options().keyboardSensitive)return true;
  const vp=window.visualViewport;
  return !keyboardMayBeOpen({editing:!!document.activeElement?.matches(editing),layoutHeight:Math.max(innerHeight,document.documentElement.clientHeight),visualHeight:vp?.height,scale:vp?.scale,baselineHeight:baseline});
 };
 const styles=()=>{dialog.style.removeProperty('--swipe-y');dialog.style.removeProperty('--swipe-opacity');dialog.style.removeProperty('--swipe-dim');delete dialog.dataset.swipe;};
 const paint=(y:number,opacity=swipeOpacity(y),dim=opacity)=>{dialog.style.setProperty('--swipe-y',`${y}px`);dialog.style.setProperty('--swipe-opacity',String(opacity));dialog.style.setProperty('--swipe-dim',String(dim));};
 const stopTracking=()=>{document.removeEventListener('touchmove',move,true);document.removeEventListener('touchend',end,true);document.removeEventListener('touchcancel',cancelTouch,true);document.removeEventListener('touchstart',moreTouches,true);identifier=undefined;};
 const stopWatching=()=>{watch?.disconnect();watch=undefined;};
 const reset=()=>{cancelAnimationFrame(frame);frame=0;clearTimeout(timer);settleCleanup();settleCleanup=()=>{};stopTracking();stopWatching();gesture.reset();styles();claimed=false;};
 const settle=(closing:boolean)=>{
  stopTracking();cancelAnimationFrame(frame);frame=0;
  if(!claimed||!top()){reset();return;}
  gesture.phase='settling';const distance=gesture.distance;
  // Flush the drag's last position once at release, never on every move.
  paint(distance);const rect=dialog.getBoundingClientRect();
  let finished=false;
  const finish=()=>{
   if(finished)return;finished=true;
   clearTimeout(timer);settleCleanup();settleCleanup=()=>{};
   if(ended)return;
   if(closing&&allowed()){stopWatching();options().onDismiss();}else reset();
  };
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){finish();return;}
  const transition=(e:TransitionEvent)=>{if(e.target===dialog&&e.propertyName==='translate')finish();};
  dialog.addEventListener('transitionend',transition);settleCleanup=()=>dialog.removeEventListener('transitionend',transition);
  dialog.dataset.swipe=closing?'closing':'returning';
  const vp=window.visualViewport,bottom=Math.max(innerHeight,(vp?.offsetTop??0)+(vp?.height??innerHeight));
  paint(closing?exitDistance(rect,bottom,distance):0,closing?0:1,closing?0:1);
  // transitionend may be absent (interruption, disabled animations, an unchanged transform).
  timer=setTimeout(finish,(closing?SWIPE_CLOSE_MS:SWIPE_RETURN_MS)+80);
 };
 const abort=(animate=true)=>{if(gesture.phase==='idle')return;if(animate&&gesture.phase==='dragging'&&top())settle(false);else reset();};
 function moreTouches(e:TouchEvent){if(e.touches.length!==1)abort();}
 function move(e:TouchEvent){
  if(e.touches.length!==1||!allowed()){abort();return;}
  const touch=Array.from(e.touches).find(t=>t.identifier===identifier);if(!touch){abort();return;}
  if(!gesture.move(touch.clientX,touch.clientY)){if(gesture.phase==='rejected')reset();return;}
  if(!e.cancelable){abort(false);return;}
  e.preventDefault();claimed=true;suppressClick=true;dialog.dataset.swipe='dragging';
  if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(!ended&&gesture.phase==='dragging')paint(gesture.distance);});
 }
 function end(e:TouchEvent){
  const touch=Array.from(e.changedTouches).find(t=>t.identifier===identifier);if(!touch)return;
  if(e.touches.length||!allowed()){abort();return;}
  // Use the last delivered move; a late touchend must not turn a tap into a swipe.
  if(gesture.phase!=='dragging'){reset();return;}
  if(e.cancelable)e.preventDefault();const closing=gesture.end();settle(closing);
 }
 function cancelTouch(){abort();}
 const start=(e:TouchEvent)=>{
  if(gesture.phase==='settling')return;
  if(gesture.phase!=='idle')reset();
  suppressClick=false;
  if(e.touches.length!==1||!allowed())return;
  const target=e.target instanceof Element?e.target:null,handle=target?.closest(options().handle);
  if(!handle||!dialog.contains(handle)||target?.closest(controls))return;
  const touch=e.touches[0];gesture.start(touch.clientX,touch.clientY);identifier=touch.identifier;
  baseline=Math.max(baseline,innerHeight,document.documentElement.clientHeight);
  document.addEventListener('touchmove',move,{capture:true,passive:false});document.addEventListener('touchend',end,{capture:true,passive:false});document.addEventListener('touchcancel',cancelTouch,{capture:true,passive:true});document.addEventListener('touchstart',moreTouches,{capture:true,passive:true});
  watch=new MutationObserver(()=>{if(!top())abort(false);});watch.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open']});
 };
 const block=(e:Event)=>{
  if(gesture.phase==='settling'||e.type==='click'&&suppressClick&&(e as MouseEvent).detail!==0){if(e.cancelable)e.preventDefault();e.stopImmediatePropagation();if(e.type==='click')suppressClick=false;}
 };
 const freshInput=()=>{if(gesture.phase!=='settling')suppressClick=false;};
 const viewport=()=>{if(gesture.phase!=='idle')abort(false);else if(!document.activeElement?.matches(editing))baseline=Math.max(innerHeight,document.documentElement.clientHeight);};
 const focus=()=>{if(gesture.phase!=='idle'&&!allowed())abort(false);};
 const hidden=()=>{if(document.visibilityState==='hidden')abort(false);};
 dialog.addEventListener('touchstart',start,{passive:true});dialog.addEventListener('pointerdown',freshInput,true);dialog.addEventListener('keydown',block,true);dialog.addEventListener('click',block,true);dialog.addEventListener('cancel',block,true);
 document.addEventListener('fullscreenchange',focus);document.addEventListener('focusin',focus,true);document.addEventListener('visibilitychange',hidden);window.addEventListener('blur',cancelTouch);window.addEventListener('resize',viewport);window.addEventListener('orientationchange',viewport);window.visualViewport?.addEventListener('resize',viewport);window.visualViewport?.addEventListener('scroll',focus);
 return ()=>{ended=true;reset();dialog.classList.remove('modal-swipe');dialog.removeEventListener('touchstart',start);dialog.removeEventListener('pointerdown',freshInput,true);dialog.removeEventListener('keydown',block,true);dialog.removeEventListener('click',block,true);dialog.removeEventListener('cancel',block,true);document.removeEventListener('fullscreenchange',focus);document.removeEventListener('focusin',focus,true);document.removeEventListener('visibilitychange',hidden);window.removeEventListener('blur',cancelTouch);window.removeEventListener('resize',viewport);window.removeEventListener('orientationchange',viewport);window.visualViewport?.removeEventListener('resize',viewport);window.visualViewport?.removeEventListener('scroll',focus);};
}
