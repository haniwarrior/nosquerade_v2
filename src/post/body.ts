import {imetaEntries,IMAGE_MIMES,VIDEO_MIMES,mediaPostKind} from './imeta';
import {decodeEventReference} from './eventLink';
import type {DisplayReference} from './coordinate';
import {bech32} from '@scure/base';
import {safeRelayHint} from '../nostr/relayHint';
import {npub} from '../account/nip07';
export interface ProfileReference {pubkey:string;relayHint?:string}
export type BodyToken={type:'event';reference:DisplayReference;raw:string;linkOnly?:boolean}|{type:'text';text:string;hashtag?:string;relay?:string}|{type:'profile';reference:ProfileReference;fallback:string}|{type:'url';url:string;text:string;category:'web'|'image'|'video'}|{type:'emoji';shortcode:string;url:string};
export const MAX_BODY_TOKENS=128,MAX_BODY_EMOJI=48,MAX_BODY_PROFILES=16;
export function decodeProfile(uri:string):ProfileReference|undefined{
  try{
    const raw=uri.replace(/^nostr:/i,'');if(raw.length>5000)return;
    const decoded=bech32.decode(raw as `${string}1${string}`,5000);
    const bytes=bech32.fromWords(decoded.words);
    if(decoded.prefix==='npub')return bytes.length===32?{pubkey:Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')}:undefined;
    if(decoded.prefix!=='nprofile')return;
    let pubkey:string|undefined,relayHint:string|undefined;
    for(let i=0;i<bytes.length;){
      if(i+2>bytes.length)return;const type=bytes[i++],length=bytes[i++];if(i+length>bytes.length)return;
      const value=bytes.slice(i,i+length);i+=length;
      if(type===0){if(pubkey||length!==32)return;pubkey=Array.from(value,b=>b.toString(16).padStart(2,'0')).join('');}
      if(type===1&&!relayHint){try{relayHint=safeRelayHint(new TextDecoder('utf-8',{fatal:true}).decode(value));}catch{/* Ignore a malformed optional hint. */}}
    }
    return pubkey?{pubkey,...(relayHint?{relayHint}:{})}:undefined;
  }catch{return;}
}
export function shortNpub(pubkey:string):string{const encoded=npub(pubkey);return '@'+encoded.slice(0,13)+'…'+encoded.slice(-6);}
export function shortenedUrl(raw:string):{url:string;text:string;category:'web'|'image'|'video'}|undefined{
  try{
    if(raw.length>8192||/[\\\u0000-\u0020\u007f]/.test(raw))return;
    const u=new URL(raw);if(!['https:','http:'].includes(u.protocol)||!u.hostname||u.username||u.password)return;
    const ext=/\.([a-z0-9]+)$/i.exec(u.pathname)?.[1].toLowerCase();
    const image=!!ext&&['jpg','jpeg','png','apng','gif','webp','avif','bmp','svg'].includes(ext);
    const video=!!ext&&['mp4','webm','mov','m4v','ogv'].includes(ext);
    let tail=u.pathname.split('/').filter(Boolean).at(-1)??'';
    try{tail=decodeURIComponent(tail);}catch{/* Keep malformed percent sequences readable. */}
    tail=tail.replace(/[\u0000-\u0020\u007f]/g,'');
    if([...tail].length>24)tail=[...tail].slice(0,16).join('')+'…'+[...tail].slice(-6).join('');
    return {url:raw,category:image?'image':video?'video':'web',text:`${image?'🖼️':video?'🎥':'🔗'} ${u.host}${image||video?'/...'+ext:tail?'/...'+tail:''}`};
  }catch{return;}
}
/** HTTPS public hosts only; no credentials, local addresses or alternate schemes. */
export function safeEmojiUrl(value:unknown):string|undefined{
  if(typeof value!=='string'||value.length>2048)return;
  const normalized=value.trim();
  try{const u=new URL(normalized);if(u.protocol!=='https:')return;
    if(!safeRelayHint('wss:'+normalized.slice(normalized.indexOf(':')+1)))return;
    return u.href;
  }catch{return;}
}
export function emojiTags(tags:unknown):Map<string,string>{
  const candidates=new Map<string,Set<string>>();
  if(!Array.isArray(tags))return new Map();
  for(const t of tags){
    if(!Array.isArray(t)||t[0]!=='emoji'||typeof t[1]!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(t[1])||!t.every(v=>typeof v==='string'))continue;
    const url=safeEmojiUrl(t[2]);if(!url)continue;
    const values=candidates.get(t[1])??new Set<string>();values.add(url);candidates.set(t[1],values);
  }
  return new Map([...candidates].filter(([,urls])=>urls.size===1).map(([code,urls])=>[code,[...urls][0]]));
}
/** Only exact URL/MIME pairs declared by the event; never infer from a host or hash alone. */
function mediaMetadata(tags:unknown):Map<string,'image'|'video'>{
 const candidates=new Map<string,Set<string>>();if(!Array.isArray(tags))return new Map();
 for(const entry of imetaEntries(tags)){if(!entry.mime||!shortenedUrl(entry.url))continue;const known=candidates.get(entry.url)??new Set<string>();known.add(entry.mime);candidates.set(entry.url,known);}
 const result=new Map<string,'image'|'video'>();
 for(const [url,types]of candidates){if(types.size!==1)continue;const mime=[...types][0];
  if(IMAGE_MIMES.includes(mime))result.set(url,'image');
  if(VIDEO_MIMES.includes(mime))result.set(url,'video');
 }
 return result;
}
function trimUrlEnd(raw:string):string{
  const pairs:Record<string,string>={')':'(',']':'[','}':'{','）':'（','］':'［','｝':'｛'};
  const counts=new Map<string,number>();
  for(const char of raw)counts.set(char,(counts.get(char)??0)+1);
  let end=raw.length;
  while(end){
    const char=raw[end-1];
    if(/[.,!?;。、！？…]/.test(char)){end--;continue;}
    const open=pairs[char];
    if(open&&(counts.get(char)??0)>(counts.get(open)??0)){counts.set(char,counts.get(char)!-1);end--;continue;}
    break;
  }
  return raw.slice(0,end);
}
// Share decoding between original-content classification and display variants.
// Weak ownership keeps entries tied to the already retained event, not a new global LRU.
const decodedProfiles=new WeakMap<object,Map<string,ProfileReference|undefined>>();
function eventProfile(event:object,raw:string){
  raw=raw.replace(/^nostr:/i,'');
  const entries=decodedProfiles.get(event)??new Map<string,ProfileReference|undefined>();
  if(!entries.has(raw))entries.set(raw,decodeProfile(raw));decodedProfiles.set(event,entries);
  return entries.get(raw);
}
// Consume complete ASCII candidates: never salvage a valid npub prefix from a word or URL.
const bodyPattern=/(?<![\w/:])(?:[a-z][a-z0-9+.-]*:\/\/[^\s<>"'「」『』【】、。！？]+|nostr:[a-z0-9]+)|(?<![\w/:?&=.#%+@-])(?:npub1|naddr1)[a-z0-9]+(?![\w/:?&=#%+@-]|\.[a-z0-9])|:[A-Za-z0-9_-]{1,100}:/gi;
/** Full original draft URLs; metadata must not match a mere substring of another link. */
export function bodyUrlOccurrences(content:string):string[]{
 const urls:string[]=[];for(const match of content.matchAll(bodyPattern))if(/^[a-z][a-z0-9+.-]*:\/\//i.test(match[0])){
  const url=shortenedUrl(trimUrlEnd(match[0]));if(url)urls.push(url.url);
 }
 return urls;
}
const occurrences=new WeakMap<object,readonly {index:number;reference:ProfileReference}[]>();
/** Full original text, sharing cached NIP-19 decodes with display tokens. */
export function profileOccurrences(event:{content:string}){
  const known=occurrences.get(event);if(known)return known;
  const values:{index:number;reference:ProfileReference}[]=[];
  for(const match of event.content.matchAll(bodyPattern))if(/^(?:nostr:|npub1|naddr1)/i.test(match[0])){
    const reference=eventProfile(event,match[0]);if(reference)values.push({index:match.index,reference});
  }
  occurrences.set(event,values);return values;
}
const profileKeys=new WeakMap<object,ReadonlySet<string>>();
export function profileReferenceKeys(event:{content:string}):ReadonlySet<string>{
  const known=profileKeys.get(event);if(known)return known;
  const keys=new Set(profileOccurrences(event).map(value=>value.reference.pubkey));profileKeys.set(event,keys);return keys;
}
export const hasProfileReference=(event:{content:string})=>profileReferenceKeys(event).size>0;
const parsed=new WeakMap<object,Map<string,readonly BodyToken[]>>();
/** Token boundaries protect URLs from shortcode parsing. Never mutates the source. */
export function bodyTokens(event:{kind?:number;content:string;tags:unknown},text=event.content):readonly BodyToken[]{
  const cached=parsed.get(event)?.get(text);if(cached)return cached;
  const tokens:BodyToken[]=[],emojis=emojiTags(event.tags),mediaUrls=mediaMetadata(event.tags);let end=0,emojiCount=0,profileCount=0;
  const add=(value:string)=>{if(!value)return;const last=tokens.at(-1);if(last?.type==='text')last.text+=value;else tokens.push({type:'text',text:value});};
  for(const match of text.matchAll(bodyPattern)){
    if(tokens.length>=MAX_BODY_TOKENS-3)break;
    add(text.slice(end,match.index));const raw=match[0];end=match.index+raw.length;
    if(/^(?:nostr:|npub1|naddr1)/i.test(raw)){
      const reference=profileCount<MAX_BODY_PROFILES?eventProfile(event,raw):undefined;
      const eventReference=!reference&&/^(?:nostr:|naddr1)/i.test(raw)?decodeEventReference(raw):undefined;
      if(eventReference)tokens.push({type:'event',reference:eventReference,raw});else if(reference){tokens.push({type:'profile',reference,fallback:shortNpub(reference.pubkey)});profileCount++;}else add(raw);
    }else if(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)){
      const clean=trimUrlEnd(raw),url=shortenedUrl(clean);
      if(url){const media=mediaUrls.get(url.url);if(media&&(url.category==='web'||mediaPostKind(event.kind))){url.category=media;url.text=url.text.replace(/^(?:🔗|🖼️|🎥)/u,media==='image'?'🖼️':'🎥');}tokens.push({type:'url',...url});add(raw.slice(clean.length));}else add(raw);
    }else{
      const code=raw.slice(1,-1),url=emojis.get(code);
      if(url&&emojiCount<MAX_BODY_EMOJI){tokens.push({type:'emoji',shortcode:code,url});emojiCount++;}else add(raw);
    }
  }
  add(text.slice(end));const variants=parsed.get(event)??new Map();
  if(variants.size>=3)variants.delete(variants.keys().next().value!);variants.set(text,tokens);parsed.set(event,variants);
  return tokens;
}

/** Display-only recovery after the rich-token budget. No profiles, images or fetches. */
export function bodyDisplayTokens(event:{kind?:number;content:string;tags:unknown},text=event.content):readonly BodyToken[]{
 let remaining=1024;return bodyTokens(event,text).flatMap((token):BodyToken[]=>{
  if(token.type!=='text'||!remaining)return [token];const result:BodyToken[]=[];let end=0;
  for(const match of token.text.matchAll(bodyPattern)){
   if(!remaining)break;if(!/^(?:nostr:|naddr1)/i.test(match[0]))continue;const reference=decodeEventReference(match[0]);if(!reference)continue;
   if(match.index>end)result.push({type:'text',text:token.text.slice(end,match.index)});result.push({type:'event',reference,raw:match[0],linkOnly:true});remaining--;end=match.index+match[0].length;
  }
  if(!end)return [token];if(end<token.text.length)result.push({type:'text',text:token.text.slice(end)});return result;
 });
}
