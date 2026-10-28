/** Painting only: keep scrolled content out of the transparent sticky header.
 * Reuses App's scroll and header ResizeObserver; never changes layout or scroll. */
export function headerOcclusion(headerBottom:number,contentTop:number){return Math.max(0,headerBottom-contentTop);}
export function syncHeaderOcclusion(header:HTMLElement|null,content:HTMLElement|null){
 if(header&&content)content.style.setProperty('--header-occlusion',`${headerOcclusion(header.getBoundingClientRect().bottom,content.getBoundingClientRect().top)}px`);
}
