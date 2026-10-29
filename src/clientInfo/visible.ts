import type {ClientReference} from './data';
import type {ClientLookup} from './repository';
/** Observe an attribution row, not the full mounted history or folded body tokens. */
export function watchClientInfo(element:Element,reference:ClientReference,lookup:ClientLookup,result:(url:string|undefined)=>void){
 if(typeof IntersectionObserver==='undefined')return ()=>{};
 let controller:AbortController|undefined,disposed=false;
 const observer=new IntersectionObserver(entries=>{
  if(disposed)return;
  if(!entries.some(e=>e.isIntersecting)){controller?.abort();controller=undefined;return;}
  if(controller||document.visibilityState==='hidden')return;
  const job=new AbortController();controller=job;
  void lookup(reference,job.signal).then(url=>{if(!disposed&&!job.signal.aborted)result(url);}).catch(()=>{});
 },{rootMargin:'100px'});
 const visibility=()=>{if(document.visibilityState==='hidden'){controller?.abort();controller=undefined;}else{observer.unobserve(element);observer.observe(element);}};
 observer.observe(element);document.addEventListener('visibilitychange',visibility);
 return()=>{disposed=true;controller?.abort();observer.disconnect();document.removeEventListener('visibilitychange',visibility);};
}
