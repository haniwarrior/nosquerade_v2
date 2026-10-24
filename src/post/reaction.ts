import {isEventId,type EventReference} from './reply';
import {safeRelayHint} from '../nostr/relayHint';
import {validKey} from '../account/preferences';
import type {Note} from '../timeline/store';
export type KnownEvent=(id:string)=>Note|undefined;
/** NIP-25's final e/p tags are authoritative; never fall back from broken final tags. */
export function reactionTarget(event:{id?:string;kind:number;tags:unknown},viewer:string|undefined,known?:KnownEvent):string|undefined{
  if(event.kind!==7||!validKey(viewer)||!Array.isArray(event.tags))return;
  const tags=event.tags;
  const last=(name:string)=>tags.filter(t=>Array.isArray(t)&&t[0]===name).at(-1);
  const e=last('e'),p=last('p');
  if(!e||!p||!e.every((v:unknown)=>typeof v==='string')||!p.every((v:unknown)=>typeof v==='string')||!isEventId(e[1])||e[1]===event.id||!validKey(p[1])||p[1]!==viewer)return;
  if(e[3]!==undefined&&(!validKey(e[3])||e[3]!==viewer))return;
  if(tags.some(t=>Array.isArray(t)&&((t[0]==='k'&&(t[1]!=='1'||!t.every((v:unknown)=>typeof v==='string')))||t[0]==='a')))return;
  const target=known?.(e[1]);if(target&&(target.id!==e[1]||target.kind!==1||target.pubkey!==viewer))return;
  return e[1];
}
export function reactionContent(content:string):string{
  if(content==='+'||content==='')return '❤️';
  if(content==='-')return '👎';
  if(/^:[A-Za-z0-9_-]{1,100}:$/.test(content))return content;
  if([...content].length>32||/^[{\[]/.test(content.trim())||/[\u0000-\u001f\u007f]/.test(content))return 'リアクション内容を表示できません';
  return content;
}

/** Build a detail reference only after the existing recipient/target checks pass. */
export function reactionReference(event:Parameters<typeof reactionTarget>[0],viewer:string|undefined,known?:KnownEvent):EventReference|undefined{
  const id=reactionTarget(event,viewer,known);if(!id)return;
  const e=(event.tags as string[][]).filter(tag=>Array.isArray(tag)&&tag[0]==='e').at(-1)!;
  const relayHint=safeRelayHint(e[2]);
  return {id,expectedAuthor:viewer,...(relayHint?{relayHint}:{})};
}
