import {canonicalAddress} from './nip05';
import {safeProfileInfo,profileInfo,validProfileContent,type ProfileInfo} from './data';
import type {ProfileInfoLookup,ProfileLookup,ProfileOptions,ProfileFetch} from './query';
import type {ProfileReference} from '../post/body';
import type {Note} from '../timeline/store';
import type {ProfileStorage} from './database';
import {validKey} from '../account/preferences';
import {aborted} from '../nostr/repository';
import {verifiedEvent} from '../nostr/validation';
import {isExpired} from 'rx-nostr';
interface Entry {info?:ProfileInfo;event?:Note;checkedAt:number;failedAt:number;usedAt:number;bytes:number}
interface Job {fetch?:ProfileOptions['fetch'];reference:ProfileReference;controller:AbortController;users:Map<symbol,number>;promise:Promise<ProfileInfo|undefined>;resolve:(value:ProfileInfo|undefined)=>void;reject:(error:unknown)=>void;attempt:number}
const priority=(job:Job)=>Math.min(...job.users.values());
const newer=(a:Note,b:Note)=>a.created_at>b.created_at||a.created_at===b.created_at&&a.id<b.id;
/** One shared request at a time; only metadata events are persisted, never image bytes. */
export class ProfileRepository{
 private cache=new Map<string,Entry>();private bytes=0;private jobs=new Map<string,Job>();private waiting:Job[]=[];private active?:Job;private disposed=false;private epoch=0;
 private listeners=new Map<string,Set<()=>void>>();private hydration:Promise<void>;private timer?:ReturnType<typeof setTimeout>;private writes:Promise<void>=Promise.resolve();
 constructor(private lookup:(reference:ProfileReference,signal:AbortSignal)=>Promise<ProfileFetch|ProfileInfo|string|undefined>,private maxCount=256,private maxBytes=256*1024,private maxWaiting=32,private storage?:ProfileStorage){this.hydration=this.restore(this.epoch);}
 peekEvent=(key:string)=>{const event=this.cache.get(key)?.event;return event&&!isExpired(event)?structuredClone(event):undefined;};
 acceptPublished=async(event:Note)=>{const epoch=this.epoch;if(this.disposed||event.kind!==0||!validProfileContent(event)||isExpired(event)||!await verifiedEvent(event))return false;if(epoch!==this.epoch||this.disposed)return false;const old=this.cache.get(event.pubkey)?.event;if(old&&old.id!==event.id&&!newer(event,old))return false;this.remember(event.pubkey,profileInfo(event),event,true);return true;};
 subscribe=(key:string,fn:()=>void)=>{let set=this.listeners.get(key);if(!set)this.listeners.set(key,set=new Set());set.add(fn);return ()=>{set!.delete(fn);if(!set!.size)this.listeners.delete(key);};};
 private emit(key:string){this.listeners.get(key)?.forEach(fn=>fn());}
 peek=(key:string)=>{const entry=this.cache.get(key);return entry&&(!entry.event||!isExpired(entry.event))?entry.info:undefined;};
 peekVerified=(key:string)=>this.cache.get(key)?.event?this.peek(key):undefined;
 get:ProfileLookup=Object.assign(async(reference:ProfileReference,signal:AbortSignal)=>(await this.getInfo(reference,signal,{priority:2}))?.label,{peekInfo:this.peek,subscribe:this.subscribe});
 revision=()=>this.epoch;
 getInfo:ProfileInfoLookup=Object.assign((reference:ProfileReference,signal:AbortSignal,options?:ProfileOptions)=>this.request(reference,signal,options),{peek:this.peek,peekVerified:this.peekVerified,subscribe:this.subscribe,revision:this.revision});
 private async request(reference:ProfileReference,signal:AbortSignal,options:ProfileOptions={}){
  const epoch=this.epoch;if(this.disposed||signal.aborted)throw aborted();if(!validKey(reference.pubkey))return;
  await this.hydration;if(epoch!==this.epoch||signal.aborted||this.disposed)throw aborted();
  const key=reference.pubkey,cached=this.cache.get(key),now=Date.now(),info=this.peek(key);
  if(cached){this.cache.delete(key);this.cache.set(key,cached);cached.usedAt=now;
   const refresh=options.force||options.address&&(!cached.event||canonicalAddress(info?.nip05??'')!==options.address);
   if(!refresh&&cached.failedAt&&now-cached.failedAt<(options.refresh?15000:60000))return info;
   if(!refresh&&(!cached.event||!isExpired(cached.event))&&cached.checkedAt&&now-cached.checkedAt<(options.refresh?30000:info?300000:60000))return info;
  }
  const rank=options.priority??2;let job=this.jobs.get(key);
  if(job?.controller.signal.aborted){this.jobs.delete(key);job=undefined;}
  if(!job){
   if(this.waiting.length>=this.maxWaiting){const worst=[...this.waiting].sort((a,b)=>priority(b)-priority(a))[0];if(!worst||priority(worst)<=rank)return info;this.waiting=this.waiting.filter(j=>j!==worst);this.jobs.delete(worst.reference.pubkey);worst.controller.abort();worst.resolve(this.peek(worst.reference.pubkey));}
   let resolve!:(v:ProfileInfo|undefined)=>void,reject!:(e:unknown)=>void;const promise=new Promise<ProfileInfo|undefined>((a,b)=>{resolve=a;reject=b;});
   job={fetch:options.fetch,reference,controller:new AbortController(),users:new Map(),promise,resolve,reject,attempt:0};this.jobs.set(key,job);this.waiting.push(job);
  }
  const current=job,token=Symbol();current.users.set(token,rank);
  const result=new Promise<ProfileInfo|undefined>((resolve,reject)=>{
   let ended=false;const finish=(fn:()=>void)=>{if(ended)return;ended=true;signal.removeEventListener('abort',cancel);current.users.delete(token);if(!current.users.size){current.controller.abort();if(this.active!==current){this.waiting=this.waiting.filter(j=>j!==current);if(this.jobs.get(key)===current)this.jobs.delete(key);current.reject(aborted());}}fn();};
   const cancel=()=>finish(()=>reject(aborted()));signal.addEventListener('abort',cancel,{once:true});current.promise.then(value=>finish(()=>resolve(value)),error=>finish(()=>reject(error)));
  });
  // Cancel the lower-priority transport before beginning the foreground request, retaining its consumers.
  if(this.active&&this.active!==current&&priority(this.active)>rank){const old=this.active;old.attempt++;old.controller.abort();old.controller=new AbortController();this.active=undefined;this.waiting.push(old);}
  this.drain();return result;
 }
 private drain(){
  if(this.active||this.disposed)return;this.waiting.sort((a,b)=>priority(a)-priority(b));const job=this.waiting.shift();if(!job)return;this.active=job;const attempt=++job.attempt;
  const valid=()=>!this.disposed&&attempt===job.attempt&&!job.controller.signal.aborted;
  const accept=async(event:Note,complete:boolean,intermediate=false)=>{
   const key=job.reference.pubkey;
   if(!valid()||event.kind!==0||event.pubkey!==key||!validProfileContent(event)||isExpired(event))return false;
   const old=this.cache.get(key)?.event;
   if(!intermediate&&old?.id===event.id&&!isExpired(old)){
    this.confirm(key,complete);
    return true;
   }
   if(intermediate&&old&&!newer(event,old))return false;
   if(!await verifiedEvent(event)||!valid())return false;
   this.remember(key,profileInfo(event),event,complete,undefined,undefined,intermediate);
   return true;
  };
  const progress=(event:Note)=>{void accept(event,false,true);};
  Promise.resolve().then(()=>{
   if(!valid())throw aborted();
   return job.fetch?job.fetch(job.reference,job.controller.signal,progress):this.lookup(job.reference,job.controller.signal);
  }).then(async value=>{
   if(!valid())return;let result:ProfileInfo|undefined;
   if(value&&typeof value==='object'&&'complete' in value){
    const event=value.event;
    const accepted=event&&await accept(event,value.complete);
    if(!valid())return;
    if(!accepted)this.confirm(job.reference.pubkey,value.complete&&!event);
    result=this.peek(job.reference.pubkey);
   }else result=this.remember(job.reference.pubkey,value as ProfileInfo|string|undefined,undefined,true);
   if(valid())job.resolve(result);
  }).catch(()=>{if(attempt!==job.attempt)return;if(job.controller.signal.aborted)job.reject(aborted());else{this.confirm(job.reference.pubkey,false);job.resolve(this.peek(job.reference.pubkey));}}).finally(()=>{
   if(attempt!==job.attempt)return;if(this.jobs.get(job.reference.pubkey)===job)this.jobs.delete(job.reference.pubkey);if(this.active===job)this.active=undefined;this.drain();
  });
 }
 private confirm(key:string,complete:boolean){const entry=this.cache.get(key);if(entry){if(complete){entry.checkedAt=Date.now();entry.failedAt=0;}else entry.failedAt=Date.now();this.schedule();}else this.remember(key,undefined,undefined,complete);}
 private remember(key:string,value:ProfileInfo|string|undefined,event?:Note,complete=true,checkedAt=Date.now(),usedAt=Date.now(),intermediate=false){
  const old=this.cache.get(key);if(event&&old?.event&&!newer(event,old.event)){
   if(intermediate)return old.info;
   if(complete){old.checkedAt=checkedAt;old.failedAt=0;}else old.failedAt=Date.now();old.usedAt=usedAt;this.schedule();return old.info;
  }
  const info=safeProfileInfo(value),bytes=new TextEncoder().encode(JSON.stringify(event?{event,info}:info)??'').length+256;
  if(old)this.bytes-=old.bytes;this.cache.delete(key);this.cache.set(key,{info,event:event?structuredClone(event):undefined,checkedAt:complete?checkedAt:old?.checkedAt??0,failedAt:intermediate?old?.failedAt??0:complete?0:Date.now(),usedAt,bytes});this.bytes+=bytes;
  while(this.cache.size>this.maxCount||this.bytes>this.maxBytes){const oldest=this.cache.keys().next().value!;this.bytes-=this.cache.get(oldest)!.bytes;this.cache.delete(oldest);this.emit(oldest);}
  if(old?.info!==info)this.emit(key);if(event)this.schedule();return info;
 }
 private async restore(epoch:number){
  if(!this.storage)return;try{const value=await this.storage.read() as {version:number;entries:unknown[]};if(value?.version!==1||!Array.isArray(value.entries))return;
   let bytes=0;for(const raw of value.entries.slice(-this.maxCount)){
    if(epoch!==this.epoch||this.disposed)return;const row=raw as {pubkey:string;event:Note;checkedAt:number;usedAt:number};bytes+=new TextEncoder().encode(JSON.stringify(raw)).length;if(bytes>this.maxBytes)break;
    if(!validKey(row?.pubkey)||row.event?.kind!==0||row.event.pubkey!==row.pubkey||!validProfileContent(row.event)||isExpired(row.event)||!await verifiedEvent(row.event))continue;
    if(epoch!==this.epoch||this.disposed)return;
    const checked=Number.isFinite(row.checkedAt)&&row.checkedAt>0&&row.checkedAt<=Date.now()?row.checkedAt:0,used=Number.isFinite(row.usedAt)&&row.usedAt>0&&row.usedAt<=Date.now()?row.usedAt:0;
    const old=this.cache.get(row.pubkey);if(!old?.event||newer(row.event,old.event))this.remember(row.pubkey,profileInfo(row.event),structuredClone(row.event),true,checked,used);
   }
  }catch{/* IDB is optional; memory and transport remain available. */}
 }
 private schedule(){if(!this.storage||this.timer||this.disposed)return;this.timer=setTimeout(()=>{this.timer=undefined;void this.flush();},1000);}
 flush=async()=>{if(this.timer){clearTimeout(this.timer);this.timer=undefined;}if(!this.storage)return;const entries=[...this.cache].filter(([,v])=>v.event&&!isExpired(v.event)).map(([pubkey,v])=>({pubkey,event:v.event,checkedAt:v.checkedAt,usedAt:v.usedAt}));const snapshot={version:1,entries};this.writes=this.writes.catch(()=>{}).then(()=>this.storage!.write(snapshot)).catch(()=>{});await this.writes;};
 resetNetwork=()=>{
  this.epoch++;for(const job of this.jobs.values()){job.attempt++;job.controller.abort();job.reject(aborted());}this.jobs.clear();this.waiting=[];this.active=undefined;
  for(const entry of this.cache.values()){entry.checkedAt=0;entry.failedAt=0;}this.hydration=this.restore(this.epoch);
  for(const key of this.listeners.keys())this.emit(key);
 };
 clear=()=>{if(this.timer)void this.flush();this.epoch++;for(const job of this.jobs.values()){job.attempt++;job.controller.abort();job.reject(aborted());}this.jobs.clear();this.waiting=[];this.active=undefined;const keys=[...new Set([...this.cache.keys(),...this.listeners.keys()])];this.cache.clear();this.bytes=0;keys.forEach(key=>this.emit(key));if(!this.disposed)this.hydration=this.restore(this.epoch);};
 dispose=()=>{if(this.disposed)return;this.disposed=true;void this.flush().finally(()=>this.storage?.close());this.clear();this.listeners.clear();};
}
