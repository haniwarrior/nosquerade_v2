import {initialAround,type AroundState,type Direction} from '../nostr/around';
import type {Note} from '../timeline/store';
import {USER_CACHE_AGE,USER_CACHE_BYTES,USER_CACHE_NOTES,USER_CACHE_USERS} from './pageCache';
import {retainedBytes} from '../post/repostEvidence';
import {isExpired} from 'rx-nostr';

export const visibleAround=(notes:Note[],allowed:(author:string)=>boolean)=>
 notes.filter(n=>!isExpired(n)&&allowed(n.pubkey));

export type Position={id:string;top:number};
export type Entry={anchor:Note;state:AroundState;position?:Position;updated:number;bytes:number};
export class AroundHistory{
 private entries=new Map<string,Entry>();
 add(id:string,anchor:Note){
  const entry={anchor,state:initialAround(anchor),updated:Date.now(),bytes:retainedBytes(anchor)};
  this.save(id,entry);
  return entry;
 }
 get(id:string){
  const e=this.entries.get(id);
  return e&&Date.now()-e.updated<USER_CACHE_AGE?e:undefined;
 }
 save(id:string,e:Entry){
  this.entries.delete(id);this.entries.set(id,e);
  let total=0;
  for(const [key,row] of [...this.entries].reverse()){
   total+=row.bytes;
   if(total>USER_CACHE_BYTES||Date.now()-row.updated>=USER_CACHE_AGE)this.entries.delete(key);
  }
  while(this.entries.size>USER_CACHE_USERS)this.entries.delete(this.entries.keys().next().value!);
 }
}
// Retire the opposite end when full. Include the dropped second on the next manual read.
export function trimAround(state:AroundState,anchor:Note,d:Direction|'initial'){
 const sizes=new Map(state.notes.map(n=>[n.id,retainedBytes(n)]));
 let bytes=[...sizes.values()].reduce((a,b)=>a+b,0);
 const notes=state.notes.slice();
 while(notes.length>USER_CACHE_NOTES||bytes>USER_CACHE_BYTES){
  const newest=notes[0]===anchor?1:0,oldest=notes.at(-1)===anchor?notes.length-2:notes.length-1;
  const dropNew=d==='older'||d==='initial'&&notes[newest].created_at-anchor.created_at>anchor.created_at-notes[oldest].created_at;
  const [drop]=notes.splice(dropNew?newest:oldest,1);
  bytes-=sizes.get(drop.id)!;
  const edge=dropNew?'newer':'older';
  state={...state,[edge]:{at:drop.created_at+(dropNew?-1:1),warning:'表示上限のため、この方向は再取得できます。'}};
 }
 return {state:{...state,notes},bytes};
}
