import {hasProfileReference} from './body';
import {validKey} from '../account/preferences';
interface MentionEvent {kind:number;content:string;tags:unknown}
const results=new WeakMap<object,boolean>();
/** Explicit user references in source content, independent of Reply/Quote or profiles. */
export function hasMention(event:MentionEvent):boolean{
  if(event.kind!==1)return false;
  const known=results.get(event);if(known!==undefined)return known;
  let found=hasProfileReference(event);
  if(!found&&Array.isArray(event.tags))for(const match of event.content.matchAll(/#\[(\d+)\]/g)){
    const index=Number(match[1]);if(!Number.isSafeInteger(index)||index>=event.tags.length)continue;
    const tag=event.tags[index];
    if(Array.isArray(tag)&&tag[0]==='p'&&validKey(tag[1])&&tag.every(v=>typeof v==='string')){found=true;break;}
  }
  results.set(event,found);return found;
}
