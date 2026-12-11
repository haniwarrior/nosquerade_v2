/** Require both an editable focus and a substantial unzoomed visual-viewport loss.
 * Browser chrome, rotation and ordinary layout resizes are not keyboard evidence. */
export function softwareKeyboardVisible(editing:boolean,layoutHeight:number,visualHeight?:number,scale=1){
 if(!editing||typeof visualHeight!=='number'||!Number.isFinite(visualHeight)||visualHeight<=0||!Number.isFinite(layoutHeight)||layoutHeight<=0||Math.abs(scale-1)>=.05)return false;
 return layoutHeight-visualHeight>Math.max(150,layoutHeight*.2);
}
const editingSelector='textarea:not([readonly]):not([disabled]),input:not([readonly]):not([disabled]):is(:not([type]),[type="text"],[type="search"],[type="email"],[type="password"],[type="tel"],[type="url"],[type="number"]),[contenteditable=""],[contenteditable="true"]';
export function hiddenRatio(top:number,height:number,edge=0){return height>0?Math.max(0,Math.min(1,(edge-top)/height)):0;}
/** Reference-counted bottom UI observation, also available without a mounted Composer. */
let viewportUsers=0,viewportCleanup:(()=>void)|undefined;
export function observeBottomViewport(){
 if(viewportUsers++===0){let frame=0;
  const measure=()=>{frame=0;const root=document.documentElement;root.dataset.homeKeyboard=String(softwareKeyboardVisible(!!document.activeElement?.matches(editingSelector),Math.max(innerHeight,root.clientHeight),visualViewport?.height,visualViewport?.scale));root.style.setProperty('--home-viewport-bottom',`${Math.max(0,innerHeight-((visualViewport?.offsetTop??0)+(visualViewport?.height??innerHeight)))}px`);};
  const request=()=>{if(!frame)frame=requestAnimationFrame(measure);};
  document.addEventListener('focusin',request);document.addEventListener('focusout',request);window.addEventListener('resize',request,{passive:true});visualViewport?.addEventListener('resize',request,{passive:true});visualViewport?.addEventListener('scroll',request,{passive:true});request();
  viewportCleanup=()=>{cancelAnimationFrame(frame);delete document.documentElement.dataset.homeKeyboard;document.documentElement.style.removeProperty('--home-viewport-bottom');document.removeEventListener('focusin',request);document.removeEventListener('focusout',request);window.removeEventListener('resize',request);visualViewport?.removeEventListener('resize',request);visualViewport?.removeEventListener('scroll',request);};
 }
 let released=false;return ()=>{if(released)return;released=true;if(--viewportUsers===0){viewportCleanup?.();viewportCleanup=undefined;}};
}
/** DOM-only progress updates, one measurement per animation frame. */
export function observeComposer(form:HTMLElement,button:HTMLButtonElement,header?:HTMLElement|null,blocked=false){
 let frame=0,disposed=false;
 const measure=()=>{frame=0;if(disposed)return;const rect=form.getBoundingClientRect(),progress=blocked?0:hiddenRatio(rect.top,rect.height,header?.getBoundingClientRect().bottom??0);button.style.setProperty('--compose-progress',String(progress));button.disabled=progress<.15;button.tabIndex=progress<.15?-1:0;button.setAttribute('aria-hidden',String(progress<.15));button.style.visibility=progress===0?'hidden':'visible';};
 const request=()=>{if(!frame)frame=requestAnimationFrame(measure);};
 const releaseViewport=observeBottomViewport();
 const observer=new ResizeObserver(request);observer.observe(form);if(header)observer.observe(header);
 window.addEventListener('scroll',request,{passive:true});window.addEventListener('resize',request,{passive:true});visualViewport?.addEventListener('resize',request,{passive:true});visualViewport?.addEventListener('scroll',request,{passive:true});request();
 return ()=>{disposed=true;cancelAnimationFrame(frame);observer.disconnect();releaseViewport();window.removeEventListener('scroll',request);window.removeEventListener('resize',request);visualViewport?.removeEventListener('resize',request);visualViewport?.removeEventListener('scroll',request);};
}
