import {profileReferenceKeys} from './body';
import {validKey} from '../account/preferences';
interface MentionEvent {kind:number;content:string;tags:unknown}
const results=new WeakMap<object,ReadonlySet<string>>();
/** Explicit user targets from source content, never notification p tags alone. */
export function mentionTargets(event:MentionEvent):ReadonlySet<string>{
  if(event.kind!==1)return new Set();
  const known=results.get(event);if(known)return known;
  const keys=new Set(profileReferenceKeys(event));
  if(Array.isArray(event.tags))for(const match of event.content.matchAll(/#\[(\d+)\]/g)){
    const index=Number(match[1]);if(!Number.isSafeInteger(index)||index>=event.tags.length)continue;
    const tag=event.tags[index];
    if(Array.isArray(tag)&&tag[0]==='p'&&validKey(tag[1])&&tag.every(v=>typeof v==='string'))keys.add(tag[1]);
  }
  results.set(event,keys);return keys;
}
export const hasMention=(event:MentionEvent)=>mentionTargets(event).size>0;
