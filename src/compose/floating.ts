export function hiddenRatio(top:number,height:number,edge=0){return height>0?Math.max(0,Math.min(1,(edge-top)/height)):0;}
/** DOM-only progress updates, one measurement per animation frame. */
export function observeComposer(form:HTMLElement,button:HTMLButtonElement,header?:HTMLElement|null,blocked=false){
 let frame=0,disposed=false;
 const measure=()=>{frame=0;if(disposed)return;document.documentElement.style.setProperty('--home-viewport-bottom',`${Math.max(0,innerHeight-((visualViewport?.offsetTop??0)+(visualViewport?.height??innerHeight)))}px`);const rect=form.getBoundingClientRect(),progress=blocked?0:hiddenRatio(rect.top,rect.height,header?.getBoundingClientRect().bottom??0);button.style.setProperty('--compose-progress',String(progress));button.disabled=progress<.15;button.tabIndex=progress<.15?-1:0;button.setAttribute('aria-hidden',String(progress<.15));button.style.visibility=progress===0?'hidden':'visible';};
 const request=()=>{if(!frame)frame=requestAnimationFrame(measure);};
 const observer=new ResizeObserver(request);observer.observe(form);if(header)observer.observe(header);
 window.addEventListener('scroll',request,{passive:true});window.addEventListener('resize',request,{passive:true});visualViewport?.addEventListener('resize',request,{passive:true});visualViewport?.addEventListener('scroll',request,{passive:true});request();
 return ()=>{disposed=true;cancelAnimationFrame(frame);observer.disconnect();window.removeEventListener('scroll',request);window.removeEventListener('resize',request);visualViewport?.removeEventListener('resize',request);visualViewport?.removeEventListener('scroll',request);};
}
