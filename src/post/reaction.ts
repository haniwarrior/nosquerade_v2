import {isSfxSongEvent} from '../song/data';
import {songAddress,songAddressKey} from '../song/reference';
import {reactionEventTarget} from './reactionEvent';
import {isEventId,type EventReference} from './reply';
import {safeRelayHint} from '../nostr/relayHint';
import {validKey} from '../account/preferences';
import type {Note} from '../timeline/store';
export type KnownEvent=(id:string)=>Note|undefined;
/** NIP-25's final e/p tags are authoritative; never fall back from broken final tags. */
export function reactionTarget(event:{id?:string;kind:number;tags:unknown},viewer:string|undefined,known?:KnownEvent):string|undefined{
  const ref=reactionEventTarget(event);if(!ref||![1,7,1068,1111,30078].includes(ref.kind)||!validKey(viewer)||ref.author!==viewer||!(event.tags as string[][]).some(t=>t[0]==='p'))return;
  if(ref.kind===30078&&(!songAddress(ref.coordinate)||songAddress(ref.coordinate)!.pubkey!==ref.author))return;
 const target=known?.(ref.id);if(target&&(target.id!==ref.id||target.kind!==ref.kind||target.pubkey!==viewer||ref.kind===30078&&(!isSfxSongEvent(target)||songAddressKey(target)!==ref.coordinate)))return;
  return ref.id;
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
  return {id,...(reactionEventTarget(event)?.kind===30078?{expectedCoordinate:songAddress(reactionEventTarget(event)?.coordinate)}:{}),expectedAuthor:viewer,...(reactionEventTarget(event)!.kind!==1?{expectedKind:reactionEventTarget(event)!.kind as 7|1068|1111|30078}:{}),...(reactionEventTarget(event)?.kind===1111?{purpose:'display' as const}:{}),...(reactionEventTarget(event)?.kind===30078?{purpose:'reference' as const}:{}),...(relayHint?{relayHint}:{})};
}

/** Referenced reaction details are not restricted to notifications addressed to the viewer. */
export function reactionEventReference(event:Parameters<typeof reactionTarget>[0],known?:KnownEvent):EventReference|undefined{
 const ref=reactionEventTarget(event);if(!ref||![1,7,1068,1111,30078].includes(ref.kind)||!ref.author)return;
 if(ref.kind===30078&&(!songAddress(ref.coordinate)||songAddress(ref.coordinate)!.pubkey!==ref.author))return;
 const target=known?.(ref.id);if(target&&(target.id!==ref.id||target.kind!==ref.kind||target.pubkey!==ref.author||ref.kind===30078&&(!isSfxSongEvent(target)||songAddressKey(target)!==ref.coordinate)))return;
 return {id:ref.id,...(ref.kind===30078?{expectedCoordinate:songAddress(ref.coordinate)}:{}),expectedKind:ref.kind as 1|7|1068|1111|30078,...(ref.kind===1111?{purpose:'display' as const}:{}),...(ref.kind===30078?{purpose:'reference' as const}:{}),expectedAuthor:ref.author,...(ref.relayHint?{relayHint:ref.relayHint}:{})};
}
