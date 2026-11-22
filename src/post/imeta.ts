export const mediaPostKind=(kind:number|undefined)=>kind!==undefined&&[20,21,22].includes(kind);
export function validMediaPost(event:{kind:number;content:string;tags:unknown}|undefined){return !!event&&mediaPostKind(event.kind)&&typeof event.content==='string'&&Array.isArray(event.tags)&&event.tags.every(t=>Array.isArray(t)&&t.every(v=>typeof v==='string'));}
/** NIP-92 fields are space-delimited, not alternating array entries.
 * Reject conflicting URL/MIME declarations; fallback is never another asset. */
export interface Imeta {url:string;mime?:string;dim?:string}
export const IMAGE_MIMES=['image/apng','image/avif','image/gif','image/jpeg','image/png','image/webp'];
export const VIDEO_MIMES=['video/mp4','video/webm','video/quicktime'];
export function imetaEntries(tags:unknown):Imeta[]{
 if(!Array.isArray(tags))return [];
 const entries:Imeta[]=[],conflicts=new Set<string>(),types=new Map<string,Set<string>>();
 for(const tag of tags){
  if(!Array.isArray(tag)||tag[0]!=='imeta'||tag.length<3||!tag.every(v=>typeof v==='string'))continue;
  const fields=new Map<string,string[]>();for(const item of tag.slice(1)){const split=item.indexOf(' ');if(split<=0)continue;const key=item.slice(0,split),value=item.slice(split+1);fields.set(key,[...(fields.get(key)??[]),value]);}
  const urls=fields.get('url'),mimes=fields.get('m'),dims=fields.get('dim');if(fields.size<2||urls?.length!==1||!urls[0]||mimes&&(mimes.length!==1||!mimes[0]))continue;
  const mime=mimes?.[0],set=types.get(urls[0])??new Set<string>();set.add(mime??'');types.set(urls[0],set);if(set.size>1)conflicts.add(urls[0]);
  entries.push({url:urls[0],...(mime?{mime}:{}),...(dims?.length===1?{dim:dims[0]}:{})});
 }
 return entries.filter(e=>!conflicts.has(e.url));
}
