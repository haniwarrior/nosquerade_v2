import {safeEmojiUrl} from '../post/body';
import {validKey} from '../account/preferences';
import type {Note} from '../timeline/store';
export const EMOJI_LIMITS={sets:12,emojis:256,bytes:262144,relays:8,images:24};
export interface CustomEmoji {shortcode:string;url:string;coordinate?:string;title?:string;source?:string}
export function emojiCoordinate(raw:unknown):{pubkey:string;identifier:string;coordinate:string}|undefined{
 if(typeof raw!=='string'||raw.length>1100||/[\u0000-\u001f\u007f]/.test(raw))return;const m=/^30030:([0-9a-f]{64}):(.*)$/.exec(raw);if(!m||!validKey(m[1])||m[2].length>1024)return;return {pubkey:m[1],identifier:m[2],coordinate:raw};
}
export function customEmoji(value:CustomEmoji):CustomEmoji|undefined{
 if(!value||typeof value.shortcode!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(value.shortcode))return;const url=safeEmojiUrl(value.url);if(!url||value.coordinate!==undefined&&!emojiCoordinate(value.coordinate))return;return {shortcode:value.shortcode,url,...(value.coordinate?{coordinate:value.coordinate}:{}),...(typeof value.title==='string'?{title:value.title.slice(0,120)}:{}),...(value.source?{source:value.source}:{})};
}
export const emojiKey=(e:CustomEmoji)=>JSON.stringify([e.shortcode,e.url,e.coordinate??'']);
export function mergeEmojis(...lists:readonly (readonly CustomEmoji[])[]):CustomEmoji[]{const all=new Map<string,CustomEmoji>(),blocked=new Set<string>();for(const list of lists)for(const raw of list){const e=customEmoji(raw);if(!e||blocked.has(e.shortcode)||all.has(emojiKey(e)))continue;if(all.size<EMOJI_LIMITS.emojis)all.set(emojiKey(e),e);else if([...all.values()].some(v=>v.shortcode===e.shortcode)){blocked.add(e.shortcode);for(const [key,value]of all)if(value.shortcode===e.shortcode)all.delete(key);}}return [...all.values()].filter(e=>!blocked.has(e.shortcode));}

export const emojiTag=(e:CustomEmoji)=>['emoji',e.shortcode,e.url,...(e.coordinate?[e.coordinate]:[])];
export function eventEmojis(event:Note,coordinate?:string):CustomEmoji[]{const title=event.tags.find(t=>t[0]==='title')?.[1]?.slice(0,120);return mergeEmojis(event.tags.filter(t=>t[0]==='emoji'&&t.length>=3&&t.length<=4).flatMap(t=>{if(coordinate&&t[3]!==undefined&&t[3]!==coordinate)return [];const e=customEmoji({shortcode:t[1],url:t[2],coordinate:coordinate??t[3],title,source:event.id});return e?[e]:[];}));}
export function listCoordinates(event:Note){return [...new Set(event.tags.filter(t=>t[0]==='a').map(t=>emojiCoordinate(t[1])?.coordinate).filter((v):v is string=>!!v))];}
export function setMatches(event:Note,coordinate:string){const ref=emojiCoordinate(coordinate),ds=event.tags.filter(t=>t[0]==='d');return !!ref&&event.kind===30030&&event.pubkey===ref.pubkey&&ds.length===1&&ds[0].length===2&&ds[0][1]===ref.identifier;}
export function draftEmojiTags(content:string,available:readonly CustomEmoji[],selected:ReadonlyMap<string,CustomEmoji>){const codes=new Set(Array.from(content.matchAll(/:([A-Za-z0-9_-]{1,100}):/g),m=>m[1]));const tags:string[][]=[];for(const code of codes){const picked=selected.get(code),candidates=mergeEmojis(available.filter(e=>e.shortcode===code));const e=picked??(candidates.length===1?candidates[0]:undefined);if(e&&customEmoji(e))tags.push(emojiTag(e));}return tags;}
