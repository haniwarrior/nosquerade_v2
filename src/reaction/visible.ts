import {useEffect} from 'react';
import type {ComposerController} from '../compose/controller';
/** One observer for the timeline and current detail, batched per frame of visible changes. */
export function useReactionVisibility(controller:ComposerController|undefined,revision:unknown,enabled=true){
 useEffect(()=>{
  if(!controller||!enabled)return;const ids=new Set<string>();let timer:ReturnType<typeof setTimeout>|undefined;
  const observer=new IntersectionObserver(entries=>{for(const entry of entries){const id=(entry.target as HTMLElement).dataset.reactionTarget;if(!id)continue;if(entry.isIntersecting)ids.add(id);else ids.delete(id);}clearTimeout(timer);timer=setTimeout(()=>controller.ownReactions.restore([...ids]),120);},{rootMargin:'100px'});
  document.querySelectorAll<HTMLElement>('[data-reaction-target]').forEach(el=>{if(!el.closest('[hidden]'))observer.observe(el);});
  return ()=>{observer.disconnect();clearTimeout(timer);};
 },[controller,revision,enabled]);
}
