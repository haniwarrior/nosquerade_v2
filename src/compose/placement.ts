export type ComposePlacement='inline'|'overlay';
/** Require an editable slice of the textarea, not merely an error/preview/form edge. */
export function usableTextarea(top:number,bottom:number,edge:number,viewportBottom:number){
 const height=bottom-top;
 return height>0&&Math.max(0,Math.min(bottom,viewportBottom)-Math.max(top,edge))>=Math.min(48,height*.6);
}
/** One synchronous measurement at action start; no additional scroll observers. */
export function composePlacement(opener:HTMLElement):ComposePlacement{
 if(opener.closest('dialog[open]')||document.querySelector('.compose-modal[open]'))return 'overlay';
 const textarea=document.querySelector<HTMLTextAreaElement>('[data-compose-inline] textarea');
 if(!textarea||!textarea.getClientRects().length)return 'overlay';
 const rect=textarea.getBoundingClientRect(),viewport=window.visualViewport;
 const top=viewport?.offsetTop??0,bottom=top+(viewport?.height??window.innerHeight);
 const edge=Math.max(top,document.querySelector('header.topbar')?.getBoundingClientRect().bottom??top);
 return rect.width>0&&usableTextarea(rect.top,rect.bottom,edge,bottom)?'inline':'overlay';
}
