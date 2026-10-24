import {useEffect,useRef,useState} from 'react';
let observer:IntersectionObserver|undefined;
const listeners=new Map<Element,(visible:boolean)=>void>();
/** One observer shared by all bounded body tokens, released with the last target. */
export function useVisible(enabled:boolean){
  const ref=useRef<HTMLSpanElement>(null),[visible,setVisible]=useState(false);
  useEffect(()=>{
    const element=ref.current;if(!enabled||!element||typeof IntersectionObserver==='undefined'){setVisible(false);return;}
    observer??=new IntersectionObserver(entries=>{for(const entry of entries)listeners.get(entry.target)?.(entry.isIntersecting);},{rootMargin:'0px',threshold:0});
    listeners.set(element,setVisible);observer.observe(element);
    return ()=>{observer?.unobserve(element);listeners.delete(element);if(!listeners.size){observer?.disconnect();observer=undefined;}};
  },[enabled]);
  return {ref,visible:enabled&&visible};
}
