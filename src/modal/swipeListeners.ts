export interface SwipeTouchHandlers {
 start:(event:TouchEvent)=>void;
 move:(event:TouchEvent)=>void;
 end:(event:TouchEvent)=>void;
 cancel:(event:Event)=>void;
 moreTouches:(event:TouchEvent)=>void;
}
/** Install the blocking event region before the first touch, scoped to this dialog.
 * Touch targets stay on their starting element even after moving outside its bounds.
 * Callbacks must ignore events without an adopted gesture; registration lasts until teardown.
 */
export function bindSwipeTouches(target:EventTarget,handlers:SwipeTouchHandlers){
 const rows:[string,EventListener,AddEventListenerOptions][]=[
  ['touchstart',handlers.moreTouches as EventListener,{capture:true,passive:true}],
  ['touchstart',handlers.start as EventListener,{passive:true}],
  ['touchmove',handlers.move as EventListener,{capture:true,passive:false}],
  ['touchend',handlers.end as EventListener,{capture:true,passive:false}],
  ['touchcancel',handlers.cancel,{capture:true,passive:true}],
 ];
 for(const [type,listener,options] of rows)target.addEventListener(type,listener,options);
 let bound=true;
 return ()=>{if(!bound)return;bound=false;for(const [type,listener,options] of rows)target.removeEventListener(type,listener,{capture:options.capture??false});};
}
