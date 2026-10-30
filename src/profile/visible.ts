import type {ProfileInfoLookup} from './query';
let near:IntersectionObserver|undefined,screen:IntersectionObserver|undefined;
const visibility=()=>{for(const target of targets.values())target.update();};
const targets=new Map<Element,{near:boolean;screen:boolean;update:()=>void}>();
/** Two shared observers (viewport and one-screen margin), no scroll listeners or image work. */
export function watchAuthor(element:Element,key:string,lookup:ProfileInfoLookup){
 if(typeof IntersectionObserver==='undefined')return ()=>{};
 let controller:AbortController|undefined,rank=9;
 const state={near:false,screen:false,update:()=>{
  const next=typeof document!=='undefined'&&document.visibilityState==='hidden'?9:state.screen?2:state.near?3:9;if(rank===next)return;rank=next;
  // Add the promoted consumer before releasing the old one, so a shared job survives.
  const old=controller;controller=next<9?new AbortController():undefined;
  if(controller)void lookup({pubkey:key},controller.signal,{priority:next}).catch(()=>{});old?.abort();
 }};
 near??=new IntersectionObserver(entries=>{for(const e of entries){const target=targets.get(e.target);if(target){target.near=e.isIntersecting;target.update();}}},{rootMargin:`${globalThis.innerHeight||800}px 0px`});
 screen??=new IntersectionObserver(entries=>{for(const e of entries){const target=targets.get(e.target);if(target){target.screen=e.isIntersecting;target.update();}}},{rootMargin:'0px'});
 let revision=lookup.revision?.();const unsubscribe=lookup.subscribe?.(key,()=>{const next=lookup.revision?.();if(next!==revision){revision=next;rank=9;state.update();}});
 if(!targets.size&&typeof document!=='undefined')document.addEventListener('visibilitychange',visibility);
 targets.set(element,state);near.observe(element);screen.observe(element);
 return ()=>{unsubscribe?.();controller?.abort();near?.unobserve(element);screen?.unobserve(element);targets.delete(element);if(!targets.size){near?.disconnect();screen?.disconnect();near=undefined;screen=undefined;if(typeof document!=='undefined')document.removeEventListener('visibilitychange',visibility);}};
}
