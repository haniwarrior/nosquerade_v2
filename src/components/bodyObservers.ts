let widths:ResizeObserver|undefined;
const sizes=new Map<Element,{width:number;changed:()=>void}>();
/** Width-only observation ignores our own expand/collapse height changes. */
export function observeBodyWidth(element:Element,changed:()=>void){
  if(typeof ResizeObserver==='undefined')return ()=>{};
  widths??=new ResizeObserver(entries=>{for(const entry of entries){const item=sizes.get(entry.target);if(!item)continue;const width=entry.contentRect.width;if(Math.abs(item.width-width)>.5){item.width=width;item.changed();}}});
  sizes.set(element,{width:element.getBoundingClientRect().width,changed});widths.observe(element);
  return ()=>{widths?.unobserve(element);sizes.delete(element);if(!sizes.size){widths?.disconnect();widths=undefined;}};
}
const viewportListeners=new Set<()=>void>();let frame:number|undefined;
function resized(){if(frame!==undefined)return;frame=requestAnimationFrame(()=>{frame=undefined;viewportListeners.forEach(fn=>fn());});}
export function observeViewport(changed:()=>void){
  if(!viewportListeners.size){window.addEventListener('resize',resized);window.visualViewport?.addEventListener('resize',resized);}
  viewportListeners.add(changed);
  return ()=>{viewportListeners.delete(changed);if(!viewportListeners.size){window.removeEventListener('resize',resized);window.visualViewport?.removeEventListener('resize',resized);if(frame!==undefined)cancelAnimationFrame(frame);frame=undefined;}};
}
export const viewportHeight=()=>window.visualViewport?.height??window.innerHeight;
