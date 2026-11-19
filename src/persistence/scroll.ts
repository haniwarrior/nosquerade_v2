import type {ScrollPosition} from './data';
/** Read only at the throttled save boundary, never measure on every scroll event. */
export function captureTimelinePosition(previous?:ScrollPosition):ScrollPosition|undefined{
 let y=scrollY;if(document.body.style.position==='fixed'){const top=parseFloat(document.body.style.top);if(!Number.isFinite(top)||top>0)return previous;y=-top;}
 const timeline=document.querySelector('[aria-label="タイムライン"]');if(!timeline||timeline.closest('[hidden]')||(timeline as HTMLElement).dataset?.feed==='inbox')return previous;
 const edge=document.querySelector('.topbar')?.getBoundingClientRect().bottom??0;
 for(const card of timeline.querySelectorAll<HTMLElement>('.post-card[data-event-id]')){const rect=card.getBoundingClientRect();if(rect.bottom>edge&&rect.top<innerHeight)return {id:card.dataset.eventId!,top:rect.top,y};}
 return previous;
}
/** One anchoring scroll after initial PostBody measurement, no ongoing position correction. */
export function restoreTimelinePosition(position:ScrollPosition|undefined,done:()=>void){
 let frame=0,ended=false,attempt=0;
 const stop=()=>{if(ended)return;ended=true;cancelAnimationFrame(frame);for(const name of ['pointerdown','touchstart','wheel','keydown'])window.removeEventListener(name,interrupt);done();};
 const interrupt=()=>stop();for(const name of ['pointerdown','touchstart','wheel','keydown'])window.addEventListener(name,interrupt,{passive:true});
 const apply=()=>{
  if(ended)return;
  const cards=[...document.querySelectorAll<HTMLElement>('[aria-label="タイムライン"] .post-card')],card=cards.find(e=>e.dataset.eventId===position?.id);
  if(!position||!card||card.closest('[hidden]')||document.body.style.position==='fixed'){stop();return;}
  if(cards.some(e=>e.querySelector('[data-body-mode="measuring"]'))){if(++attempt<12)frame=requestAnimationFrame(apply);else stop();return;}
  const rect=card.getBoundingClientRect(),edge=document.querySelector('.topbar')?.getBoundingClientRect().bottom??0,visible=Math.min(40,rect.bottom-rect.top);
  const targetTop=Math.max(edge+visible-(rect.bottom-rect.top),Math.min(position.top,innerHeight-visible));
  const y=Math.max(0,scrollY+rect.top-targetTop);window.scrollTo({top:y,behavior:'instant'});stop();
 };
 frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(apply);});return stop;
}
