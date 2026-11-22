import {bodyUrlOccurrences,shortenedUrl} from './body';
import {imetaEntries,IMAGE_MIMES,VIDEO_MIMES,mediaPostKind,validMediaPost} from './imeta';
export {mediaPostKind,validMediaPost} from './imeta';
const imageExtension:Record<string,string>={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',apng:'image/apng',webp:'image/webp',gif:'image/gif',avif:'image/avif'},videoExtension:Record<string,string>={mp4:'video/mp4',webm:'video/webm',mov:'video/quicktime'};
function resolution(dim?:string){if(!dim||!/^\d{1,6}x\d{1,6}$/.test(dim))return;const [w,h]=dim.split('x').map(Number);return w>0&&h>0&&w<=65535&&h<=65535?Math.min(w,h):undefined;}
/** No I/O or thumbnails: NIP-71 entries are variants/tracks of ONE video. */
export function mediaPostUrls(event:{kind:number;tags:unknown}){
 if(!mediaPostKind(event.kind))return [];
 const seen=new Set<string>(),entries=imetaEntries(event.tags).filter(e=>{if(!shortenedUrl(e.url)||seen.has(e.url))return false;seen.add(e.url);return true;}).filter(e=>{
  const ext=/\.([a-z0-9]+)$/i.exec(new URL(e.url).pathname)?.[1].toLowerCase(),mime=e.mime??(ext?(event.kind===20?imageExtension:videoExtension)[ext]:undefined);
  return !!mime&&(event.kind===20?IMAGE_MIMES:VIDEO_MIMES).includes(mime);
 });
 if(event.kind===20)return entries.map(e=>e.url);
 // Prefer a measurable standard-size variant; unknown sizes retain source order.
 const sized=entries.filter(e=>resolution(e.dim)!==undefined);
 sized.sort((a,b)=>Math.abs(resolution(a.dim)!-720)-Math.abs(resolution(b.dim)!-720));
 return (sized.length?sized:entries).slice(0,1).map(e=>e.url);
}
/** Display only; preserve the signed event and every original content newline. */
export function mediaPostContent(event:{kind:number;content:string;tags:unknown}){
 if(!validMediaPost(event))return event.content;
 const titles=(event.tags as string[][]).filter(t=>t[0]==='title'&&t.length===2&&typeof t[1]==='string');const title=titles.length===1?titles[0][1]:'';
 const used=new Set(bodyUrlOccurrences(event.content)),urls=mediaPostUrls(event).filter(url=>!used.has(url));
 const tail=[title,...urls].filter(Boolean).join('\n');return event.content&&tail?event.content+(event.content.endsWith('\n\n')?'':event.content.endsWith('\n')?'\n':'\n\n')+tail:event.content||tail;
}
