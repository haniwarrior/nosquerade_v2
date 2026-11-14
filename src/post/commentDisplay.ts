import type {Note} from '../timeline/store';
import {isEventId} from './nip10';
/** Conservative NIP-73 display scopes. These identifiers are never fetched as URLs. */
function external(value:string,kind:string,anyScope=false):boolean{
 if(!value||/[\s\\\u0000-\u001f\u007f]/u.test(value))return false;
 if(kind==='#')return value.startsWith('#')&&value.length>1&&value===value.toLowerCase();
 if(kind!=='web')return anyScope&&/^[A-Za-z0-9][A-Za-z0-9_:-]{0,63}$/.test(kind);
 try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)&&!!u.hostname&&!u.username&&!u.password&&!u.href.includes('#');}catch{return false;}
}
const eventKind=(value:string)=>/^(0|[1-9]\d*)$/.test(value)&&Number.isSafeInteger(Number(value))&&Number(value)<=65535;
/** Scope structure only. anyScope accepts other opaque NIP-73 identifiers without fetching them.
 * This never grants direct TL, reply generation or Zap eligibility. */
export function validCommentScope(event:Note,anyScope=false):boolean{
 if(event.kind!==1111||!Array.isArray(event.tags)||!event.tags.every(t=>Array.isArray(t)&&t.every(v=>typeof v==='string')))return false;
 const tags=event.tags,one=(name:string)=>{const rows=tags.filter(t=>t[0]===name);return rows.length===1?rows[0]:undefined;};
 const K=one('K'),k=one('k');if(!K||!k||K.length!==2||k.length!==2)return false;
 const scope=(upper:boolean)=>{
  const names=upper?['E','A','I']:['e','a','i'],rows=tags.filter(t=>names.includes(t[0]));if(rows.length!==1)return;
  const tag=rows[0],kind=(upper?K:k)[1],author=one(upper?'P':'p');if(tag.length<2||tag.length>4)return;
  if(tag[0].toLowerCase()==='i')return external(tag[1],kind,anyScope)&&tag.length<=3?{type:'external',value:tag[1],kind}:undefined;
  if(!eventKind(kind)||!author||!isEventId(author[1])||author.length>3)return;
  if(tag[0].toLowerCase()==='e')return isEventId(tag[1])&&tag[1]!==event.id&&(tag[3]===undefined||tag[3]===author[1])?{type:'event',value:tag[1],kind,author:author[1]}:undefined;
  const match=/^(\d+):([0-9a-f]{64}):(.*)$/.exec(tag[1]);return match&&match[1]===kind&&Number(kind)>=30000&&Number(kind)<40000&&match[2]===author[1]&&tag.length<=3?{type:'address',value:tag[1],kind,author:author[1]}:undefined;
 };
 const root=scope(true),parent=scope(false);if(!root||!parent)return false;
 // An external/address/event root can be followed by a comment, or directly commented on.
 if(root.type===parent.type&&root.value===parent.value)return root.kind===parent.kind&&root.author===parent.author;
 return parent.type==='event'&&parent.kind==='1111';
}
