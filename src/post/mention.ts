import {profileOccurrences,type ProfileReference} from './body';
import {validKey} from '../account/preferences';
import {safeRelayHint} from '../nostr/relayHint';
interface MentionEvent {kind:number;content:string;tags:unknown}
const references=new WeakMap<object,readonly ProfileReference[]>(),results=new WeakMap<object,ReadonlySet<string>>();
/** Explicit source mentions in text order, independent of display/lookup/folding budgets. */
export function mentionReferences(event:MentionEvent):readonly ProfileReference[]{
  if(event.kind!==1&&event.kind!==1111)return [];
  const known=references.get(event);if(known)return known;
  const occurrences=[...profileOccurrences(event)];
  if(Array.isArray(event.tags))for(const match of event.content.matchAll(/#\[(\d+)\]/g)){
    const index=Number(match[1]);if(!Number.isSafeInteger(index)||index>=event.tags.length)continue;
    const tag=event.tags[index];
    if(Array.isArray(tag)&&tag[0]==='p'&&validKey(tag[1])&&tag.every(v=>typeof v==='string')){
      const relayHint=safeRelayHint(tag[2]);occurrences.push({index:match.index,reference:{pubkey:tag[1],...(relayHint?{relayHint}:{})}});
    }
  }
  const unique=new Map<string,ProfileReference>();
  for(const {reference}of occurrences.sort((a,b)=>a.index-b.index)){
    const previous=unique.get(reference.pubkey);if(!previous)unique.set(reference.pubkey,{...reference});else if(!previous.relayHint&&reference.relayHint)previous.relayHint=reference.relayHint;
  }
  const values=[...unique.values()];references.set(event,values);return values;
}
export function mentionTargets(event:MentionEvent):ReadonlySet<string>{
  const known=results.get(event);if(known)return known;
  const keys=new Set(mentionReferences(event).map(ref=>ref.pubkey));results.set(event,keys);return keys;
}
export const hasMention=(event:MentionEvent)=>mentionTargets(event).size>0;
