import {validAward} from '../user/award';
import {addressTarget,targetAddressKey} from '../post/addressTarget';
import {parseGenericRepost} from '../post/repost';
import {coordinateOf,coordinateMatches} from '../post/coordinate';
import {packInbox,validateInbox,type InboxCache} from './inbox';
import {validPoll} from '../poll/data';
import {validMediaPost} from '../post/mediaPost';
import {validReaction} from '../post/reactionEvent';
import {validArticle} from '../article/data';
import {resolveGenericRepost} from '../nostr/genericReposts';
import {repostEvidence} from '../post/repostEvidence';
import {ownMention,directOwn,replyRelation,limitForeign,PARENT_COUNT,PARENT_BYTES,type Known} from '../replyFilter/data';
import {supportedPost,actionableComment} from '../post/comment';
import {eventSource,recordEventSource} from '../nostr/eventSource';
import {safeRelayHint} from '../nostr/relayHint';
import {isExpired} from 'rx-nostr';
import {verifiedEvent} from '../nostr/validation';
import {validKey} from '../account/preferences';
import {followKeys} from '../account/events';
import {reactionTarget} from '../post/reaction';
import {LIST_BYTES} from '../nostr/config';
import type {Note} from '../timeline/store';
export const CACHE_VERSION=1,CACHE_COUNT=100,CACHE_BYTES=LIST_BYTES,FOLLOW_MAX_AGE=7*86400_000;
export interface ScrollPosition {id:string;top:number;y:number}
export interface TimelineCache {inbox?:InboxCache;version:1;owner:string;savedAt:number;followVerifiedAt:number;follow:Note;keys:string[];notes:Note[];sources?:Record<string,string>;replyParents?:Note[];repostTargets?:Note[];position?:ScrollPosition}
export const order=(a:Note,b:Note)=>b.created_at-a.created_at||a.id.localeCompare(b.id);
export function scrollPosition(value:unknown):ScrollPosition|undefined{
 const p=value as ScrollPosition;if(p&&validKey(p.id)&&Number.isFinite(p.top)&&Math.abs(p.top)<100000&&Number.isFinite(p.y)&&p.y>=0&&p.y<1e8)return {id:p.id,top:p.top,y:p.y};
}
/** Storage is untrusted; rebuild keys from the verified kind:3, never trust saved authors. */
export async function validateCache(value:unknown,owner:string,signal:AbortSignal,now=Date.now()):Promise<TimelineCache|undefined>{
 try{
 signal.throwIfAborted();const c=value as TimelineCache;
 if(!validKey(owner)||!c||c.version!==CACHE_VERSION||c.owner!==owner||!Array.isArray(c.notes)||c.notes.length>CACHE_COUNT||!Number.isFinite(c.savedAt)||c.savedAt>now+600000||!Number.isFinite(c.followVerifiedAt)||c.followVerifiedAt>now+600000||now-c.followVerifiedAt>FOLLOW_MAX_AGE)return;
 if(new TextEncoder().encode(JSON.stringify({follow:c.follow,notes:c.notes,replyParents:c.replyParents,repostTargets:c.repostTargets})).length>CACHE_BYTES)return;
 if(c.follow?.kind!==3||c.follow.pubkey!==owner||!await verifiedEvent(c.follow)||isExpired(c.follow))return;
 const keys=followKeys(c.follow),allowed=new Set(keys),verified:Note[]=[],parents:Note[]=[];
 if(c.replyParents!==undefined){if(!Array.isArray(c.replyParents)||c.replyParents.length>PARENT_COUNT||new TextEncoder().encode(JSON.stringify(c.replyParents)).length>PARENT_BYTES)return;for(const parent of c.replyParents){signal.throwIfAborted();if(parent&&!isExpired(parent)&&await verifiedEvent(parent)&&(parent.kind===8?validAward(parent):parent.kind===7?validReaction(parent):(addressTarget(parent)||[1,1068,1111].includes(parent.kind)&&supportedPost(parent))))parents.push(parent);}}
 for(const [index,candidate] of c.notes.entries()){if(index&&index%8===0)await new Promise<void>(resolve=>setTimeout(resolve,0));signal.throwIfAborted();if(!candidate||![1,6,7,16,1111,1068].includes(candidate.kind)||!await verifiedEvent(candidate)||isExpired(candidate))continue;verified.push(candidate);}
 signal.throwIfAborted();const targets:Note[]=[];
 if(c.repostTargets!==undefined){if(!Array.isArray(c.repostTargets)||c.repostTargets.length>CACHE_COUNT)return;for(const target of c.repostTargets){signal.throwIfAborted();if((validAward(target)||validPoll(target)||validMediaPost(target)||target?.kind===7&&validReaction(target)||target?.kind===1111&&actionableComment(target)||target?.kind===30023&&validArticle(target)||target&&addressTarget(target))&&!isExpired(target)&&await verifiedEvent(target))targets.push(target);}}
 const known=new Map([...targets,...parents,...verified].map(n=>[n.id,n]));for(const n of parents){const a=targetAddressKey(n);if(a)known.set(a,n);}
 for(const event of verified)if(event.kind===16)await resolveGenericRepost(event,parseGenericRepost(event)?.sourceCoordinate?async(ref,s)=>{s.throwIfAborted();const a=coordinateOf(ref),target=a?targets.filter(n=>coordinateMatches(a,n)).sort(order)[0]:undefined;if(!target)throw Error('missing retained target');return target;}:undefined,signal,id=>known.get(id));
 const notes=limitForeign(verified.filter(n=>n.kind===7?!!reactionTarget(n,owner,id=>known.get(id)):supportedPost(n,id=>known.get(id))&&(allowed.has(n.pubkey)||n.pubkey===owner&&replyRelation(n,id=>known.get(id)).reply||directOwn(n,owner,id=>known.get(id))||ownMention(n,owner))),n=>n.kind!==7&&!allowed.has(n.pubkey)&&n.pubkey!==owner).sort(order);
 for(const note of notes){const hint=safeRelayHint(c.sources?.[note.id]);if(hint)recordEventSource(note,hint);}
 const packed=packCache(owner,c.follow,c.followVerifiedAt,notes,scrollPosition(c.position),id=>known.get(id));
 const inbox=await validateInbox(c.inbox,owner,signal);signal.throwIfAborted();return packed?{...packed,...(inbox?{inbox}:{}),savedAt:c.savedAt}:undefined;
 }catch{return;}
}
/** Caller supplies only events accepted by the current account's TimelineStore. */
export function packCache(owner:string,follow:Note,followVerifiedAt:number,notes:readonly Note[],position?:ScrollPosition,known:Known=id=>notes.find(n=>n.id===id),inbox?:readonly Note[]):TimelineCache|undefined{
 if(!validKey(owner)||follow.kind!==3||follow.pubkey!==owner||!Number.isFinite(followVerifiedAt)||followVerifiedAt<0||followVerifiedAt>Date.now()+600000||Date.now()-followVerifiedAt>FOLLOW_MAX_AGE)return;
 const keys=followKeys(follow),allowed=new Set(keys),selected=limitForeign([...new Map(notes.filter(n=>n.kind===7||(supportedPost(n,known)&&(allowed.has(n.pubkey)||n.pubkey===owner&&replyRelation(n,known).reply||directOwn(n,owner,known)||ownMention(n,owner)))).map(n=>[n.id,n])).values()].sort(order),n=>n.kind!==7&&!allowed.has(n.pubkey)&&n.pubkey!==owner).slice(0,CACHE_COUNT);
 const c:TimelineCache={version:1,owner,savedAt:Date.now(),followVerifiedAt,follow,keys,notes:[],sources:{},position:scrollPosition(position)};
 const proofs=new Map<string,Note>();let parentBytes=2;
 for(const n of selected){const relation=replyRelation(n,known);if(relation.reference&&relation.status==='verified'){const parent=known(relation.reference.id)!;const size=new TextEncoder().encode(JSON.stringify(parent)).length+1;if(proofs.has(parent.id)||proofs.size>=PARENT_COUNT||parentBytes+size>PARENT_BYTES)continue;proofs.set(parent.id,parent);parentBytes+=size;}}
 if(proofs.size)c.replyParents=[...proofs.values()];
 let bytes=new TextEncoder().encode(JSON.stringify(c)).length;if(bytes>CACHE_BYTES)return;
 for(const note of selected){const source=eventSource(note),target=note.kind===16?repostEvidence(note):undefined,newTarget=target&&!c.repostTargets?.some(e=>e.id===target.id)?target:undefined;const size=new TextEncoder().encode(JSON.stringify(note)+(source?JSON.stringify([note.id,source]):'')+(newTarget?JSON.stringify(newTarget):'')).length+32;if(bytes+size>CACHE_BYTES)continue;bytes+=size;c.notes.push(note);if(newTarget)(c.repostTargets??=[]).push(newTarget);if(source)c.sources![note.id]=source;}
 if(inbox)c.inbox=packInbox(owner,inbox,known);
 return c;
}
