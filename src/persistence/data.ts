import {supportedPost} from '../post/comment';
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
export interface TimelineCache {version:1;owner:string;savedAt:number;followVerifiedAt:number;follow:Note;keys:string[];notes:Note[];sources?:Record<string,string>;position?:ScrollPosition}
export const order=(a:Note,b:Note)=>b.created_at-a.created_at||a.id.localeCompare(b.id);
export function scrollPosition(value:unknown):ScrollPosition|undefined{
 const p=value as ScrollPosition;if(p&&validKey(p.id)&&Number.isFinite(p.top)&&Math.abs(p.top)<100000&&Number.isFinite(p.y)&&p.y>=0&&p.y<1e8)return {id:p.id,top:p.top,y:p.y};
}
/** Storage is untrusted; rebuild keys from the verified kind:3, never trust saved authors. */
export async function validateCache(value:unknown,owner:string,signal:AbortSignal,now=Date.now()):Promise<TimelineCache|undefined>{
 try{
 signal.throwIfAborted();const c=value as TimelineCache;
 if(!validKey(owner)||!c||c.version!==CACHE_VERSION||c.owner!==owner||!Array.isArray(c.notes)||c.notes.length>CACHE_COUNT||!Number.isFinite(c.savedAt)||c.savedAt>now+600000||!Number.isFinite(c.followVerifiedAt)||c.followVerifiedAt>now+600000||now-c.followVerifiedAt>FOLLOW_MAX_AGE)return;
 if(new TextEncoder().encode(JSON.stringify({follow:c.follow,notes:c.notes})).length>CACHE_BYTES)return;
 if(c.follow?.kind!==3||c.follow.pubkey!==owner||!await verifiedEvent(c.follow)||isExpired(c.follow))return;
 const keys=followKeys(c.follow),allowed=new Set(keys),verified:Note[]=[];
 for(const [index,candidate] of c.notes.entries()){if(index&&index%8===0)await new Promise<void>(resolve=>setTimeout(resolve,0));signal.throwIfAborted();if(!candidate||![1,6,7,1111].includes(candidate.kind)||!await verifiedEvent(candidate)||isExpired(candidate))continue;if(candidate.kind===7||allowed.has(candidate.pubkey))verified.push(candidate);}
 signal.throwIfAborted();const known=new Map(verified.map(n=>[n.id,n]));
 const notes=[...known.values()].filter(n=>n.kind===7?!!reactionTarget(n,owner,id=>known.get(id)):supportedPost(n,id=>known.get(id))).sort(order);
 for(const note of notes){const hint=safeRelayHint(c.sources?.[note.id]);if(hint)recordEventSource(note,hint);}
 const packed=packCache(owner,c.follow,c.followVerifiedAt,notes,scrollPosition(c.position));return packed?{...packed,savedAt:c.savedAt}:undefined;
 }catch{return;}
}
/** Caller supplies only events accepted by the current account's TimelineStore. */
export function packCache(owner:string,follow:Note,followVerifiedAt:number,notes:readonly Note[],position?:ScrollPosition):TimelineCache|undefined{
 if(!validKey(owner)||follow.kind!==3||follow.pubkey!==owner||!Number.isFinite(followVerifiedAt)||followVerifiedAt<0||followVerifiedAt>Date.now()+600000||Date.now()-followVerifiedAt>FOLLOW_MAX_AGE)return;
 const keys=followKeys(follow),allowed=new Set(keys),selected=[...new Map(notes.filter(n=>n.kind===7||(supportedPost(n,id=>notes.find(e=>e.id===id))&&allowed.has(n.pubkey))).map(n=>[n.id,n])).values()].sort(order).slice(0,CACHE_COUNT);
 const c:TimelineCache={version:1,owner,savedAt:Date.now(),followVerifiedAt,follow,keys,notes:[],sources:{},position:scrollPosition(position)};
 let bytes=new TextEncoder().encode(JSON.stringify(c)).length;if(bytes>CACHE_BYTES)return;
 for(const note of selected){const source=eventSource(note);const size=new TextEncoder().encode(JSON.stringify(note)+(source?JSON.stringify([note.id,source]):'')).length+2;if(bytes+size>CACHE_BYTES)continue;bytes+=size;c.notes.push(note);if(source)c.sources![note.id]=source;}
 return c;
}
