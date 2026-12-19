import type {Note} from '../timeline/store';
import {parseSong,songIdentifier,type SongData} from './data';
/** Only mounted visible consumers call this cache with repository-verified originals. */
export class SongCache{
 private entries=new Map<string,{value:SongData;bytes:number}>();private bytes=0;
 constructor(private maxCount=32,private maxBytes=2*1024*1024,private parse= parseSong){}
 get(event:Note):SongData|undefined{
  const identifier=songIdentifier(event);if(!identifier)return;
  const previous=this.entries.get(event.id);if(previous){this.entries.delete(event.id);this.entries.set(event.id,previous);return previous.value;}
  const value=this.parse(event.content,identifier.slice(9),event.tags),bytes=512+(value.fork?384+2*(value.fork.hint?.length??0):0)+value.title.length*2+(value.status==='playable'?value.score.tracks.reduce((sum,t)=>sum+128+t.steps.length*64,0):0);
  if(bytes<=this.maxBytes){this.entries.set(event.id,{value,bytes});this.bytes+=bytes;while(this.entries.size>this.maxCount||this.bytes>this.maxBytes){const key=this.entries.keys().next().value!;this.bytes-=this.entries.get(key)!.bytes;this.entries.delete(key);}}
  return value;
 }
 clear(){this.entries.clear();this.bytes=0;}
}
export const songCache=new SongCache();
