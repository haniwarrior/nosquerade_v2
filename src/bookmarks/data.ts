import {eventSource} from '../nostr/eventSource';
import {isExpired} from 'rx-nostr';
import type {Note} from '../timeline/store';
import {verifiedEvent} from '../nostr/validation';
import {privateTags} from '../mute/data';
import {encodeCoordinate,coordinateOf,coordinateKey,parseCoordinate,type DisplayReference} from '../post/coordinate';
import {decodeAddressReference,encodeEventLink} from '../post/eventLink';
import {swipeAddress} from '../swipeMenu/actions';
import {safeRelayHint} from '../nostr/relayHint';
export interface Bookmark {key:string;reference:DisplayReference;public:boolean;private:boolean}
export function bookmarkTag(tag:readonly string[]):{key:string;reference:DisplayReference}|undefined{
 const hint=safeRelayHint(tag[2]);
 if(tag[0]==='e'&&/^[0-9a-f]{64}$/.test(tag[1]??''))return {key:'e:'+tag[1],reference:{id:tag[1],...(hint?{relayHint:hint}:{})}};
 const a=tag[0]==='a'?parseCoordinate(tag[1]):undefined;
 return a?{key:'a:'+coordinateKey(a),reference:{coordinate:a,...(hint?{relayHint:hint}:{})}}:undefined;
}
export function bookmarkTarget(event:Note,fixed=false):string[]{
 const address=!fixed&&swipeAddress(event),a=address&&decodeAddressReference(address),coordinate=a&&coordinateOf(a);
 const hint=safeRelayHint(eventSource(event));return [...(coordinate?['a',coordinateKey(coordinate)]:['e',event.id]),...(hint?[hint]:[])];
}
/** Interleave reversed arrays deterministically; each stream retains its own relative order. */
export function bookmarks(publicTags:readonly (readonly string[])[],privateTags:readonly (readonly string[])[],recent:readonly string[]=[]):Bookmark[]{
 const streams=[publicTags.slice().reverse(),privateTags.slice().reverse()],rows=new Map<string,Bookmark>();
 for(let i=0;i<Math.max(...streams.map(s=>s.length));i++)for(let j=0;j<2;j++){const t=streams[j][i],r=t&&bookmarkTag(t);if(!r)continue;const row=rows.get(r.key)??{...r,public:false,private:false};if(j===0)row.public=true;else row.private=true;rows.set(r.key,row);}
 const ordered=[...rows.values()],rank=new Map(recent.map((k,i)=>[k,i]));return ordered.sort((a,b)=>(rank.get(a.key)??Infinity)-(rank.get(b.key)??Infinity));
}
export async function validBookmark(value:unknown,owner:string,kind=10003):Promise<Note|undefined>{
 const e=value as Note;if(!e||e.pubkey!==owner||e.kind!==kind||![10003,30001].includes(kind)||isExpired(e))return;
 privateTags(JSON.stringify(e.tags));if(new TextEncoder().encode(JSON.stringify(e)).length>65536)return;
 if(kind===30001&&(e.tags.filter(t=>t[0]==='d').length!==1||e.tags.find(t=>t[0]==='d')?.[1]!=='bookmark'))return;
 return await verifiedEvent(e)?structuredClone(e):undefined;
}
export function bookmarkDestination(row:Bookmark,event?:Note){const a=coordinateOf(row.reference),hints=row.reference.relayHint?[row.reference.relayHint]:[];return a?encodeCoordinate(a,hints):encodeEventLink({id:row.reference.id!,...(event?{kind:event.kind}:{})},hints);}
