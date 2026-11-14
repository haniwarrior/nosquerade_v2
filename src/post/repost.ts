import {supportedComment} from './comment';
import {repostEvidence} from './repostEvidence';
import type {Note} from '../timeline/store';
import {isEventId,type EventReference} from './reply';
import {safeRelayHint} from '../nostr/relayHint';
/** A repost's own ID/timestamp never replace those of its referenced note. */
export function repostTarget(event:{id?:string;kind:number;tags:unknown;content:string}):EventReference|undefined{
  if(event.kind===16){const target=repostEvidence(event as Note),ref=parseGenericRepost(event);return target&&ref?{...ref,expectedKind:target.kind as 1111,expectedAuthor:target.pubkey,...(event.content?{embeddedEvent:event.content}:{})}:undefined;}
  if(event.kind!==6||!Array.isArray(event.tags))return;
  const tags=event.tags.filter(t=>Array.isArray(t)&&t[0]==='e');
  if(!tags.length||tags.some(t=>!isEventId(t[1])||t[1]===event.id||!t.every((v:unknown)=>typeof v==='string')))return;
  if(new Set(tags.map(t=>t[1])).size!==1)return;
  const relayHint=tags.map(t=>safeRelayHint(t[2])).find(Boolean);
  return {id:tags[0][1],...(relayHint?{relayHint}:{}),...(event.content?{embeddedEvent:event.content}:{})};
}

/** Explicit ordinary-card targets; wrappers, reactions and reference-only Comments are excluded. */
export const repostableKind=(kind:number)=>kind===1||kind===1111;
export const genericRepostKind=(kind:number)=>repostableKind(kind)&&kind!==1;
export const repostableTarget=(event:Note,known?:(id:string)=>Note|undefined)=>event.kind===1||event.kind===1111&&supportedComment(event,known);
/** Untrusted declarations only; missing k is resolved solely from a verified embedded event. */
export function parseGenericRepost(event:{kind:number;id?:string;tags:unknown;content:string}):EventReference|undefined{
 if(event.kind!==16||!Array.isArray(event.tags)||!event.tags.every(t=>Array.isArray(t)&&t.every((v:unknown)=>typeof v==='string'))||event.tags.some(t=>t[0]==='a'))return;
 const es=event.tags.filter(t=>t[0]==='e'),ps=event.tags.filter(t=>t[0]==='p'),ks=event.tags.filter(t=>t[0]==='k');
 if(!es.length||es.some(t=>t.length<2||t.length>3||!isEventId(t[1])||t[1]===event.id)||new Set(es.map(t=>t[1])).size!==1||ps.length>1||ps.some(t=>t.length<2||t.length>3||!isEventId(t[1]))||ks.length>1||ks.some(t=>t.length!==2||!/^(0|[1-9]\d*)$/.test(t[1])||!genericRepostKind(Number(t[1])))||!ks.length&&!event.content)return;
 const relayHint=es.map(t=>safeRelayHint(t[2])).find(Boolean);
 return {id:es[0][1],...(relayHint?{relayHint}:{}),...(ks.length?{expectedKind:Number(ks[0][1]) as 1|1111}:{}),...(ps.length?{expectedAuthor:ps[0][1]}:{})};
}
