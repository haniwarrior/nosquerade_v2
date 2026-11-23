/** Same visual-viewport coordinates for the normal and poll composer dialogs. */
export function watchComposeViewport(element:HTMLDialogElement){let frame=0;
 const update=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{element.style.setProperty('--compose-vh',`${visualViewport?.height??innerHeight}px`);element.style.setProperty('--compose-top',`${visualViewport?.offsetTop??0}px`);});};
 visualViewport?.addEventListener('resize',update);visualViewport?.addEventListener('scroll',update);window.addEventListener('resize',update);update();
 return ()=>{cancelAnimationFrame(frame);visualViewport?.removeEventListener('resize',update);visualViewport?.removeEventListener('scroll',update);window.removeEventListener('resize',update);};
}
