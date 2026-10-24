import {isEventId,type EventReference} from './reply';
import {safeRelayHint} from '../nostr/relayHint';
/** A repost's own ID/timestamp never replace those of its referenced note. */
export function repostTarget(event:{id?:string;kind:number;tags:unknown;content:string}):EventReference|undefined{
  if(event.kind!==6||!Array.isArray(event.tags))return;
  const tags=event.tags.filter(t=>Array.isArray(t)&&t[0]==='e');
  if(!tags.length||tags.some(t=>!isEventId(t[1])||t[1]===event.id||!t.every((v:unknown)=>typeof v==='string')))return;
  if(new Set(tags.map(t=>t[1])).size!==1)return;
  const relayHint=tags.map(t=>safeRelayHint(t[2])).find(Boolean);
  return {id:tags[0][1],...(relayHint?{relayHint}:{}),...(event.content?{embeddedEvent:event.content}:{})};
}
