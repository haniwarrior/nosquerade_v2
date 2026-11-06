import {swipeTrace,swipeTouchFacts,swipeViewportFacts,swipeHandleFacts} from './swipeDiagnostics';
import {swipeElementLabel} from './swipeDiagnosticData';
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
 const trace=swipeTrace(dialog);let lastGate='unknown',tracking=false,startTime=0,moveCount=0;
 const gesture=new SwipeGesture();let identifier:number|undefined,frame=0,timer:ReturnType<typeof setTimeout>|undefined,ended=false,claimed=false,suppressClick=false;
 let baseline=Math.max(innerHeight,document.documentElement.clientHeight),settleCleanup=()=>{},watch:MutationObserver|undefined;
 dialog.classList.add('modal-swipe');
 const top=()=>{
  if(!dialog.open||document.visibilityState==='hidden'){lastGate=!dialog.open?'dialog-not-open':'document-hidden';trace?.('top.rejected',{reason:lastGate,open:dialog.open,visible:document.visibilityState});return false;}
  // Keep the existing center-point test unchanged; diagnostics expose its actual hit.
  const hit=document.elementFromPoint(innerWidth/2,innerHeight/2),hitDialog=hit?.closest('dialog'),same=hitDialog===dialog;
  if(!same){lastGate='center-hit-not-this-dialog';trace?.('top.rejected',{reason:lastGate,probeX:innerWidth/2,probeY:innerHeight/2,hit:swipeElementLabel(hit),hitDialog:swipeElementLabel(hitDialog??null),...swipeViewportFacts()});}
  return same;
 };
 const allowed=()=>{
  if(!top())return false;
  if(options().canStart?.()===false){lastGate='canStart-false';return false;}
  if(!options().keyboardSensitive){lastGate='allowed';return true;}
  const vp=window.visualViewport;
  const result=!keyboardMayBeOpen({editing:!!document.activeElement?.matches(editing),layoutHeight:Math.max(innerHeight,document.documentElement.clientHeight),visualHeight:vp?.height,scale:vp?.scale,baselineHeight:baseline});lastGate=result?'allowed':'keyboard-possible';return result;
 };
 const styles=()=>{dialog.style.removeProperty('--swipe-y');dialog.style.removeProperty('--swipe-opacity');dialog.style.removeProperty('--swipe-dim');delete dialog.dataset.swipe;};
 const paint=(y:number,opacity=swipeOpacity(y),dim=opacity)=>{dialog.style.setProperty('--swipe-y',`${y}px`);dialog.style.setProperty('--swipe-opacity',String(opacity));dialog.style.setProperty('--swipe-dim',String(dim));if(trace?.wants('paint')){const style=getComputedStyle(dialog),rect=dialog.getBoundingClientRect();trace('paint',{phase:gesture.phase,requestedY:y,requestedOpacity:opacity,dim,inlineY:dialog.style.getPropertyValue('--swipe-y'),inlineOpacity:dialog.style.getPropertyValue('--swipe-opacity'),backdropOpacity:Number(getComputedStyle(dialog,'::backdrop').opacity),translate:style.translate,transform:style.transform,computedOpacity:Number(style.opacity),top:rect.top,bottom:rect.bottom,modalHeight:rect.height});}};
 const stopTracking=()=>{document.removeEventListener('touchmove',move,true);document.removeEventListener('touchend',end,true);document.removeEventListener('touchcancel',cancelTouch,true);document.removeEventListener('touchstart',moreTouches,true);identifier=undefined;if(tracking)trace?.('listeners.removed',{tracking:false,phase:gesture.phase});tracking=false;};
 const stopWatching=()=>{watch?.disconnect();watch=undefined;};
 const reset=(reason='reset')=>{trace?.('reset',{reason,phase:gesture.phase,distance:gesture.distance});cancelAnimationFrame(frame);frame=0;clearTimeout(timer);settleCleanup();settleCleanup=()=>{};stopTracking();stopWatching();gesture.reset();styles();claimed=false;};
 const settle=(closing:boolean)=>{trace?.('settle.begin',{closing,distance:gesture.distance,phase:gesture.phase});
  stopTracking();cancelAnimationFrame(frame);frame=0;
  if(!claimed||!top()){reset(!claimed?'not-claimed':lastGate);return;}
  gesture.phase='settling';const distance=gesture.distance;
  // Flush the drag's last position once at release, never on every move.
  paint(distance);const rect=dialog.getBoundingClientRect();
  let finished=false;
  const finish=(reason='animation-finished')=>{
   if(finished)return;finished=true;
   clearTimeout(timer);settleCleanup();settleCleanup=()=>{};
   if(ended){trace?.('finish.discarded',{reason:'hook-ended'});return;}
   if(closing&&allowed()){trace?.('dismiss',{reason,distance:gesture.distance});stopWatching();options().onDismiss();}else reset(closing?lastGate:'return-finished');
  };
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){finish('reduced-motion');return;}
  const transition=(e:TransitionEvent)=>{if(e.target===dialog&&e.propertyName==='translate')finish('transitionend');};
  dialog.addEventListener('transitionend',transition);settleCleanup=()=>dialog.removeEventListener('transitionend',transition);
  dialog.dataset.swipe=closing?'closing':'returning';
  const vp=window.visualViewport,bottom=Math.max(innerHeight,(vp?.offsetTop??0)+(vp?.height??innerHeight));
  paint(closing?exitDistance(rect,bottom,distance):0,closing?0:1,closing?0:1);
  // transitionend may be absent (interruption, disabled animations, an unchanged transform).
  timer=setTimeout(()=>finish('existing-animation-fallback'),(closing?SWIPE_CLOSE_MS:SWIPE_RETURN_MS)+80);
 };
 const abort=(animate=true,reason='cancel')=>{trace?.('cancel',{reason,phase:gesture.phase,distance:gesture.distance});if(gesture.phase==='idle')return;if(animate&&gesture.phase==='dragging'&&top())settle(false);else reset(reason);};
 function moreTouches(e:TouchEvent){if(e.touches.length!==1)abort(true,'multiple-touches');}
 function move(e:TouchEvent){
  moveCount++;trace?.('move.received',{...swipeTouchFacts(e),phase:gesture.phase,seq:moveCount,firstMoveMs:moveCount===1?performance.now()-startTime:undefined});
  if(e.touches.length!==1||!allowed()){abort(true,e.touches.length!==1?'multiple-touches':lastGate);return;}
  const touch=Array.from(e.touches).find(t=>t.identifier===identifier);if(!touch){abort(true,'tracked-touch-missing');return;}
  if(!gesture.move(touch.clientX,touch.clientY)){trace?.('direction.wait-or-reject',{phase:gesture.phase,dx:touch.clientX-gesture.x,dy:touch.clientY-gesture.y});if(gesture.phase==='rejected')reset('direction-rejected');return;}
  trace?.('direction.down',{dx:touch.clientX-gesture.x,dy:touch.clientY-gesture.y,distance:gesture.distance});
  if(!e.cancelable){trace?.('preventDefault.skipped',{attempted:false,cancelable:false,prevented:e.defaultPrevented});abort(false,'move-not-cancelable');return;}
  const beforePrevented=e.defaultPrevented;e.preventDefault();trace?.('preventDefault',{attempted:true,beforePrevented,prevented:e.defaultPrevented,cancelable:e.cancelable});claimed=true;suppressClick=true;dialog.dataset.swipe='dragging';
  if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(!ended&&gesture.phase==='dragging')paint(gesture.distance);});
 }
 function end(e:TouchEvent){
  trace?.('end.received',{...swipeTouchFacts(e),phase:gesture.phase,distance:gesture.distance});
  const touch=Array.from(e.changedTouches).find(t=>t.identifier===identifier);if(!touch){trace?.('end.ignored',{reason:'tracked-touch-missing'});return;}
  if(e.touches.length||!allowed()){abort(true,e.touches.length?'remaining-touches':lastGate);return;}
  // Use the last delivered move; a late touchend must not turn a tap into a swipe.
  if(gesture.phase!=='dragging'){reset('end-before-drag');return;}
  if(e.cancelable)e.preventDefault();const closing=gesture.end();trace?.('end.decision',{closing,distance:gesture.distance,cancelable:e.cancelable,prevented:e.defaultPrevented});settle(closing);
 }
 function cancelTouch(e:Event){trace?.('touch-or-window-cancel',{reason:e.type});abort(true,e.type);}
 const start=(e:TouchEvent)=>{
  trace?.('start.received',{...swipeTouchFacts(e),phase:gesture.phase});
  if(gesture.phase==='settling'){trace?.('start.rejected',{reason:'settling'});return;}
  if(gesture.phase!=='idle')reset('new-start');
  suppressClick=false;
  if(e.touches.length!==1||!allowed()){trace?.('start.rejected',{reason:e.touches.length!==1?'not-single-touch':lastGate});return;}
  const target=e.target instanceof Element?e.target:null,handle=target?.closest(options().handle);
  if(!handle||!dialog.contains(handle)||target?.closest(controls)){trace?.('start.rejected',{reason:!target?'target-not-element':!handle?'handle-not-matched':!dialog.contains(handle)?'handle-outside-dialog':'control-target',target:swipeElementLabel(target),handle:swipeElementLabel(handle??null),selector:options().handle});return;}
  trace?.('start.adopted',{target:swipeElementLabel(target),handle:swipeElementLabel(handle),selector:options().handle});trace?.probe('handle.styles',()=>swipeHandleFacts(handle));
  const touch=e.touches[0];if(trace){startTime=performance.now();moveCount=0;}gesture.start(touch.clientX,touch.clientY);identifier=touch.identifier;
  baseline=Math.max(baseline,innerHeight,document.documentElement.clientHeight);
  document.addEventListener('touchmove',move,{capture:true,passive:false});document.addEventListener('touchend',end,{capture:true,passive:false});document.addEventListener('touchcancel',cancelTouch,{capture:true,passive:true});document.addEventListener('touchstart',moreTouches,{capture:true,passive:true});
  tracking=true;trace?.('listeners.added',{tracking:true,reason:'document-capture-move-end-passive-false',elapsed:performance.now()-startTime});
  watch=new MutationObserver(records=>{trace?.('observer.check',{mutations:records.length,childChanges:records.filter(r=>r.type==='childList').length,openChanges:records.filter(r=>r.attributeName==='open').length});if(!top())abort(false,'observer-top-lost');});watch.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open']});
 };
 const block=(e:Event)=>{
  if(gesture.phase==='settling'||e.type==='click'&&suppressClick&&(e as MouseEvent).detail!==0){if(e.cancelable)e.preventDefault();e.stopImmediatePropagation();if(e.type==='click')suppressClick=false;}
 };
 const freshInput=()=>{if(gesture.phase!=='settling')suppressClick=false;};
 const viewport=(e:Event)=>{trace?.('viewport.changed',{reason:e.type,phase:gesture.phase,...swipeViewportFacts()});if(gesture.phase!=='idle')abort(false,'viewport-'+e.type);else if(!document.activeElement?.matches(editing))baseline=Math.max(innerHeight,document.documentElement.clientHeight);};
 const focus=(e:Event)=>{if(gesture.phase!=='idle'&&!allowed())abort(false,e.type+'-'+lastGate);};
 const hidden=()=>{if(document.visibilityState==='hidden')abort(false,'document-hidden');};
 dialog.addEventListener('touchstart',start,{passive:true});dialog.addEventListener('pointerdown',freshInput,true);dialog.addEventListener('keydown',block,true);dialog.addEventListener('click',block,true);dialog.addEventListener('cancel',block,true);
 document.addEventListener('fullscreenchange',focus);document.addEventListener('focusin',focus,true);document.addEventListener('visibilitychange',hidden);window.addEventListener('blur',cancelTouch);window.addEventListener('resize',viewport);window.addEventListener('orientationchange',viewport);window.visualViewport?.addEventListener('resize',viewport);window.visualViewport?.addEventListener('scroll',focus);
 return ()=>{trace?.('hook.cleanup',{phase:gesture.phase});ended=true;reset('hook-cleanup');dialog.classList.remove('modal-swipe');dialog.removeEventListener('touchstart',start);dialog.removeEventListener('pointerdown',freshInput,true);dialog.removeEventListener('keydown',block,true);dialog.removeEventListener('click',block,true);dialog.removeEventListener('cancel',block,true);document.removeEventListener('fullscreenchange',focus);document.removeEventListener('focusin',focus,true);document.removeEventListener('visibilitychange',hidden);window.removeEventListener('blur',cancelTouch);window.removeEventListener('resize',viewport);window.removeEventListener('orientationchange',viewport);window.visualViewport?.removeEventListener('resize',viewport);window.visualViewport?.removeEventListener('scroll',focus);trace?.dispose();};
}
