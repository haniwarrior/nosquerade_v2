import {restoreTimelinePosition} from '../persistence/scroll';
export interface ReplyAnchor {id:string;top:number}
/** Measure only before a projection change/settings transition, never on every scroll. */
export function captureReplyAnchor():ReplyAnchor[]{
 const section=document.querySelector('[aria-label="タイムライン"]');if(!section||section.closest('[hidden]')||document.body.style.position==='fixed'||scrollY<=8)return [];
 const edge=document.querySelector('.topbar')?.getBoundingClientRect().bottom??0;
 return [...section.querySelectorAll<HTMLElement>('.post-card[data-event-id]')].map(el=>({id:el.dataset.eventId!,rect:el.getBoundingClientRect()})).filter(p=>p.rect.bottom>edge&&p.rect.top<innerHeight).map(p=>({id:p.id,top:p.rect.top}));
}
export function restoreReplyAnchor(anchors:readonly ReplyAnchor[],done:()=>void=()=>{}):()=>void{
 const section=document.querySelector('[aria-label="タイムライン"]');if(!section||section.closest('[hidden]')||document.body.style.position==='fixed')return ()=>{};
 for(const p of anchors){const el=[...section.querySelectorAll<HTMLElement>('[data-event-id]')].find(e=>e.dataset.eventId===p.id);if(el)return restoreTimelinePosition({id:p.id,top:p.top,y:scrollY},done);}
 done();return ()=>{}; // If all visible cards disappeared, allow natural document clamping.
}
