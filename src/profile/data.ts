import {lightningAddress} from './lightning';
import {emojiTags,shortenedUrl} from '../post/body';
import type {Note} from '../timeline/store';
/** Keep the legacy bounded body label and its original field priority. */
export function profileName(event:Note):string|undefined{
  try{
    const data=JSON.parse(event.content) as Record<string,unknown>;
    if(!data||typeof data!=='object'||Array.isArray(data))return;
    for(const key of ['display_name','displayName','name','username']){
      const v=data[key];if(typeof v==='string'&&v.trim()&&!/[\u0000-\u001f\u007f]/.test(v))return [...v.trim()].slice(0,128).join('');
    }
  }catch{/* A broken profile falls back to the short npub. */}
}
export function validProfileContent(event:Note):boolean{
  try{const v=JSON.parse(event.content);return !!v&&typeof v==='object'&&!Array.isArray(v);}catch{return false;}
}

export interface ProfileInfo {about?:string;label?:string;name?:string;displayName?:string;picture?:string;nip05?:string;lud16?:string;lud06?:string;emojis?:[string,string][]}
const text=(value:unknown)=>typeof value==='string'&&value.trim()&&!/[\u0000-\u001f\u007f]/.test(value)?value:undefined;
/** Preserve the independent metadata strings; ellipsis belongs to CSS, not stored data. */
export function safeProfileInfo(value:ProfileInfo|string|undefined):ProfileInfo|undefined{
  if(typeof value==='string')return {label:text(value)?[...value.trim()].slice(0,128).join(''):undefined};
  if(!value)return;
  const label=text(value.label),picture=typeof value.picture==='string'?shortenedUrl(value.picture)?.url:undefined;
  return {about:typeof value.about==='string'?value.about:undefined,label:label?[...label.trim()].slice(0,128).join(''):undefined,name:text(value.name),displayName:text(value.displayName),picture,lud16:lightningAddress(value.lud16),lud06:typeof value.lud06==='string'&&value.lud06.length<=4096?value.lud06:undefined,nip05:typeof value.nip05==='string'&&value.nip05.length?value.nip05:undefined,emojis:[...emojiTags(value.emojis?.map(([code,url])=>['emoji',code,url]))].slice(0,100)};
}
export function profileInfo(event:Note):ProfileInfo|undefined{
  try{
    const data=JSON.parse(event.content);if(!data||typeof data!=='object'||Array.isArray(data))return;
    return safeProfileInfo({about:data.about,label:profileName(event),name:text(data.name)??text(data.username),displayName:text(data.display_name)??text(data.displayName),picture:data.picture,lud16:data.lud16,lud06:data.lud06,nip05:data.nip05,emojis:[...emojiTags(event.tags)].slice(0,100)});
  }catch{return;}
}

/** Shared display-name priority; the separate @username UI keeps its own role. */
export function profileLabel(info:ProfileInfo|undefined):string|undefined{
 for(const value of [info?.displayName,info?.name,info?.label])if(typeof value==='string'&&value.trim()&&!/[\u0000-\u001f\u007f]/.test(value))return [...value.trim()].slice(0,128).join('');
}
