import {targetAddressKey,targetKind} from '../post/addressTarget';
import {isExpired} from 'rx-nostr';
import {verifiedEvent} from '../nostr/validation';
import {ownReactionTarget,ownReactionKind} from './events';
import {isEventId} from '../post/reply';
import type {Note} from '../timeline/store';
export interface ReactionQueryResult {events:Note[];complete:boolean;notice?:string}
export type ReactionQuery=(owner:string,targets:readonly string[],known:readonly string[],signal:AbortSignal)=>Promise<ReactionQueryResult>;
export interface ReactionStorage {load:(owner:string)=>unknown;save:(owner:string,events:readonly Note[])=>void}
export const REACTION_CACHE_COUNT=512,REACTION_CACHE_BYTES=512*1024;
const newest=(a:Note,b:Note)=>b.created_at-a.created_at||a.id.localeCompare(b.id);
/** Own signed evidence only. Deletions may arrive before their referenced reactions. */
export class OwnReactionStore{
 private hydration:Promise<void>=Promise.resolve();
 ready=()=>this.hydration;
 private owner?:string;private network='';private epoch=0;private ended=false;
 private events=new Map<string,Note>();private views=new Map<string,Note>();private listeners=new Set<()=>void>();
 private checked=new Map<string,number>();private pending=new Set<string>();private inFlight=new Set<string>();private job?:AbortController;
 notice?:string;
 constructor(private storage?:ReactionStorage,private query?:ReactionQuery,private knownEvent?:(id:string)=>Note|undefined){}
 subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};};
 latest=(target:string,kind:1|7|8|1068|1111|30023|30030|30078=1,displayed?:Note):Note|undefined=>{const event=this.views.get(kind+':'+target);const known=displayed??this.knownEvent?.(target),author=event?.tags.filter(t=>t[0]==='p').at(-1)?.[1]??event?.tags.filter(t=>t[0]==='e').at(-1)?.[3];return event&&!isExpired(event)&&(!known||known.kind===kind&&(!author||known.pubkey===author)&&(!targetKind(kind)||targetAddressKey(known)===event.tags.find(t=>t[0]==='a')?.[1]))?event:undefined;};
 known=(target:string,kind:1|7|8|1068|1111|30023|30030|30078=1,displayed?:Note)=>[...this.events.values()].filter(e=>ownReactionTarget(e,this.owner??'')===target&&ownReactionKind(e)===kind&&!isExpired(e)&&this.targetMatches(e,displayed)).sort(newest);
 configure(owner:string|undefined,network:string){
  const changed=owner!==this.owner;if(!changed&&network===this.network)return;
  this.epoch++;this.job?.abort();this.job=undefined;this.pending.clear();this.inFlight.clear();this.checked.clear();this.network=network;this.notice=undefined;
  if(changed){this.owner=owner;this.events.clear();this.views.clear();this.emit();}if(owner){const epoch=this.epoch;let stored:unknown;try{stored=this.storage?.load(owner);}catch{this.notice='端末のリアクション状態を読み込めませんでした。';}if(Array.isArray(stored))this.hydration=this.accept(stored.slice(0,REACTION_CACHE_COUNT),epoch,false).catch(()=>{if(epoch===this.epoch)this.notice="端末のリアクション状態を検証できませんでした。";});}
 }
 private emit(){this.listeners.forEach(fn=>fn());}
 private targetMatches(event:Note,displayed?:Note){const id=ownReactionTarget(event,this.owner??''),known=displayed??(id&&this.knownEvent?.(id));return !targetKind(ownReactionKind(event))||!known||known.kind===ownReactionKind(event)&&targetAddressKey(known)===event.tags.find(t=>t[0]==='a')?.[1];}
 private rebuild(){
  const evidence=[...this.events.values()].sort(newest);let bytes=0;
  this.events.clear();for(const e of evidence){const size=new TextEncoder().encode(JSON.stringify(e)).length;if(this.events.size>=REACTION_CACHE_COUNT||bytes+size>REACTION_CACHE_BYTES)continue;this.events.set(e.id,e);bytes+=size;}
  const deleted=new Set(evidence.filter(e=>this.events.has(e.id)&&e.kind===5&&(!e.tags.some(t=>t[0]==='k')||e.tags.some(t=>t[0]==='k'&&t[1]==='7'))).flatMap(e=>e.tags.filter(t=>t[0]==='e'&&isEventId(t[1])).map(t=>t[1])));
  const next=new Map<string,Note>();for(const e of this.events.values()){
   const target=ownReactionTarget(e,this.owner??'');if(!target||!this.targetMatches(e)||deleted.has(e.id)||isExpired(e)||next.has(ownReactionKind(e)+':'+target))continue;next.set(ownReactionKind(e)+':'+target,e);
  }
  this.views=next;this.emit();
 }
 async accept(values:readonly unknown[],epoch=this.epoch,persist=true){
  const owner=this.owner;if(!owner||this.ended)return;
  let bytes=0;for(const value of values.slice(0,REACTION_CACHE_COUNT)){
   if(epoch!==this.epoch||owner!==this.owner||this.ended)return;const e=value as Note;
   if(!e||e.pubkey!==owner||![5,7].includes(e.kind))continue;
   bytes+=new TextEncoder().encode(JSON.stringify(e)).length;if(bytes>REACTION_CACHE_BYTES)break;
   if(!await verifiedEvent(e)||isExpired(e)||e.kind===7&&(!ownReactionTarget(e,owner)||!this.targetMatches(e)))continue;
   if(epoch!==this.epoch||owner!==this.owner||this.ended)return;
   if(!this.events.has(e.id))this.events.set(e.id,structuredClone(e));
  }
  if(epoch!==this.epoch||this.ended)return;this.rebuild();
  if(persist)try{this.storage?.save(owner,[...this.events.values()]);}catch{this.notice='リアクション状態を端末に保存できませんでした。リレーからの復元を利用します。';this.emit();}
 }
 restore=(ids:readonly string[])=>{
  if(!this.owner||!this.query||this.ended)return;
  for(const id of ids.filter(isEventId).slice(0,200))if(!this.inFlight.has(id)&&(this.checked.get(id)??0)<Date.now()){this.pending.add(id);if(this.pending.size>200)this.pending.delete(this.pending.values().next().value!);}
  if(!this.job)void this.pump();
 };
 private async pump(){
  if(!this.owner||!this.query||!this.pending.size||this.ended)return;
  const owner=this.owner,epoch=this.epoch,ids=[...this.pending].slice(0,50);ids.forEach(id=>{this.pending.delete(id);this.inFlight.add(id);});
  const job=new AbortController();this.job=job;
  const known=[...new Set(ids.flatMap(id=>[...this.known(id,1),...this.known(id,7),...this.known(id,8),...this.known(id,1068),...this.known(id,1111),...this.known(id,30023),...this.known(id,30030),...this.known(id,30078)].map(e=>e.id)))];
  try{const result=await this.query(owner,ids,known,job.signal);if(job.signal.aborted||epoch!==this.epoch)return;await this.accept(result.events,epoch);this.notice=result.notice;if(result.notice)this.emit();ids.forEach(id=>this.checked.set(id,Date.now()+(result.complete?300000:30000)));}
  catch{if(!job.signal.aborted&&epoch===this.epoch){this.notice='自分のリアクション状態を一部取得できませんでした。';this.emit();ids.forEach(id=>this.checked.set(id,Date.now()+30000));}}
  finally{if(this.job===job){this.job=undefined;this.inFlight.clear();while(this.checked.size>512)this.checked.delete(this.checked.keys().next().value!);if(this.pending.size)void this.pump();}}
 }
 dispose(){this.ended=true;this.epoch++;this.job?.abort();this.pending.clear();this.listeners.clear();this.events.clear();this.views.clear();}
}
