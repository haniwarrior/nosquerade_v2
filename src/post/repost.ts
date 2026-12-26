import {validAward} from '../user/award';
import {addressTarget,targetAddress,targetKind} from '../post/addressTarget';
import {coordinateKey,type Coordinate} from './coordinate';
import {validPoll} from '../poll/data';
import {mediaPostKind,validMediaPost} from './mediaPost';
import {validReaction} from './reactionEvent';
import {validArticle,parseArticleAddress,addressKey} from '../article/data';
import {actionableComment} from './comment';
import {repostEvidence} from './repostEvidence';
import type {Note} from '../timeline/store';
import {isEventId,type EventReference} from './reply';
import {safeRelayHint} from '../nostr/relayHint';
/** A repost's own ID/timestamp never replace those of its referenced note. */
export function repostTarget(event:{id?:string;kind:number;tags:unknown;content:string}):EventReference|undefined{
  if(event.kind===16){const target=repostEvidence(event as Note),ref=parseGenericRepost(event);return target&&ref?{id:target.id,...(ref.relayHint?{relayHint:ref.relayHint}:{}),expectedKind:target.kind,expectedAuthor:target.pubkey,...(addressTarget(target)?{purpose:'reference' as const,articleMode:ref.sourceCoordinate?'latest' as const:'fixed' as const}:{}),...(mediaPostKind(target.kind)?{purpose:'media' as const}:{}),...(target.kind===1111?{purpose:'display' as const}:{}),...(target.kind===30023?{purpose:'article' as const,articleMode:ref.address?'latest' as const:'fixed' as const,embeddedEvent:JSON.stringify(target)}:addressTarget(target)?{embeddedEvent:JSON.stringify(target)}:event.content?{embeddedEvent:event.content}:{})}:undefined;}
  if(event.kind!==6||!Array.isArray(event.tags))return;
  const tags=event.tags.filter(t=>Array.isArray(t)&&t[0]==='e');
  if(!tags.length||tags.some(t=>!isEventId(t[1])||t[1]===event.id||!t.every((v:unknown)=>typeof v==='string')))return;
  if(new Set(tags.map(t=>t[1])).size!==1)return;
  const relayHint=tags.map(t=>safeRelayHint(t[2])).find(Boolean);
  return {id:tags[0][1],...(relayHint?{relayHint}:{}),...(event.content?{embeddedEvent:event.content}:{})};
}

/** Explicit repost targets; direct-feed eligibility remains separate and wrappers never recurse. */
export const repostableKind=(kind:number)=>kind===1||kind===8||kind===1068||kind===7||kind===1111||kind===30023||targetKind(kind);
export const genericRepostKind=(kind:number)=>(repostableKind(kind)&&kind!==1)||mediaPostKind(kind);
export const repostableTarget=(event:Note,known?:(id:string)=>Note|undefined)=>event.kind===1||addressTarget(event)||validAward(event)||validPoll(event)||event.kind===7&&validReaction(event)||event.kind===1111&&actionableComment(event)||event.kind===30023&&validArticle(event);
export const genericRepostReceiveKind=(kind:number)=>genericRepostKind(kind)||targetKind(kind);
export const displayableRepostTarget=(event:Note,known?:(id:string)=>Note|undefined)=>repostableTarget(event,known)||validMediaPost(event);
export type GenericRepostReference=EventReference&{sourceCoordinate?:Coordinate};
/** Untrusted declarations only; missing k is resolved solely from a verified embedded event. */
export function parseGenericRepost(event:{kind:number;id?:string;tags:unknown;content:string},mode:'receive'|'publish'='receive'):GenericRepostReference|undefined{
 if(event.kind!==16||!Array.isArray(event.tags)||!event.tags.every(t=>Array.isArray(t)&&t.every((v:unknown)=>typeof v==='string')))return;
 const as=event.tags.filter(t=>t[0]==='a');if(as.length>1)return;
 const address=as.length===1?parseArticleAddress(as[0][1]):undefined,sourceCoordinate=as.length===1?targetAddress(as[0][1]):undefined;if(as.length&&(as[0].length<2||as[0].length>3||!address&&!sourceCoordinate))return;
 const es=event.tags.filter(t=>t[0]==='e'),ps=event.tags.filter(t=>t[0]==='p'),ks=event.tags.filter(t=>t[0]==='k');
 if(!es.length&&!address&&!sourceCoordinate||es.some(t=>t.length<2||t.length>3||!isEventId(t[1])||t[1]===event.id)||new Set(es.map(t=>t[1])).size>1||ps.length>1||ps.some(t=>t.length<2||t.length>3||!isEventId(t[1]))||ks.length>1||ks.some(t=>t.length!==2||!/^(0|[1-9]\d*)$/.test(t[1])||!(mode==='publish'?genericRepostKind:genericRepostReceiveKind)(Number(t[1])))||!ks.length&&!event.content&&!address&&!sourceCoordinate)return;
 if(address&&(ks.length&&ks[0][1]!=='30023'||ps.length&&ps[0][1]!==address.pubkey))return;
 if(sourceCoordinate&&(ks.length&&ks[0][1]!==String(sourceCoordinate.kind)||ps.length&&ps[0][1]!==sourceCoordinate.pubkey))return;
 if(mode==='publish'&&!sourceCoordinate&&targetKind(Number(ks[0]?.[1]))&&!event.content)return;
 const relayHint=[...as,...es].map(t=>safeRelayHint(t[2])).find(Boolean);
 return {id:es[0]?.[1]??(sourceCoordinate?coordinateKey(sourceCoordinate):addressKey(address!)),...(sourceCoordinate?{sourceCoordinate,purpose:'reference' as const,expectedKind:sourceCoordinate.kind}:{}),...(address?{address,purpose:'article' as const}:{}),...(relayHint?{relayHint}:{}),...(address?{expectedKind:30023 as const}:ks.length?{expectedKind:Number(ks[0][1])}:{}),...(ks.length&&mediaPostKind(Number(ks[0][1]))?{purpose:'media' as const}:{}),...(ps.length?{expectedAuthor:ps[0][1]}:{})};
}
