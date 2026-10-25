import {safeProfileInfo,type ProfileInfo} from './data';
import type {ProfileInfoLookup,ProfileLookup} from './query';
import type {ProfileReference} from '../post/body';
import {validKey} from '../account/preferences';
import {aborted} from '../nostr/repository';
interface Job{reference:ProfileReference;controller:AbortController;users:number;promise:Promise<ProfileInfo|undefined>;resolve:(value:ProfileInfo|undefined)=>void;reject:(error:unknown)=>void}
/** Public-key cache with one active lookup, bounded waiters, and shared cancellation. */
export class ProfileRepository{
  private cache=new Map<string,{info:ProfileInfo|undefined;expires:number;bytes:number}>();private bytes=0;
  private jobs=new Map<string,Job>();private waiting:Job[]=[];private active?:Job;private disposed=false;
  constructor(private lookup:(reference:ProfileReference,signal:AbortSignal)=>Promise<ProfileInfo|string|undefined>,private maxCount=256,private maxBytes=128*1024,private maxWaiting=32){}
  get:ProfileLookup=async(reference,signal)=>(await this.getInfo(reference,signal))?.label;
  getInfo:ProfileInfoLookup=(reference,signal)=>{
    if(this.disposed||signal.aborted)return Promise.reject(aborted());
    if(!validKey(reference.pubkey))return Promise.resolve(undefined);
    const cached=this.cache.get(reference.pubkey);
    if(cached&&cached.expires>Date.now()){this.cache.delete(reference.pubkey);this.cache.set(reference.pubkey,cached);return Promise.resolve(cached.info);}
    if(cached){this.bytes-=cached.bytes;this.cache.delete(reference.pubkey);}
    let job=this.jobs.get(reference.pubkey);
    if(job?.controller.signal.aborted){this.jobs.delete(reference.pubkey);job=undefined;}
    if(!job){
      if(this.waiting.length>=this.maxWaiting)return Promise.resolve(undefined);
      let resolve!:(v:ProfileInfo|undefined)=>void,reject!:(e:unknown)=>void;
      const promise=new Promise<ProfileInfo|undefined>((a,b)=>{resolve=a;reject=b;});
      job={reference,controller:new AbortController(),users:0,promise,resolve,reject};this.jobs.set(reference.pubkey,job);this.waiting.push(job);
    }
    const current=job;current.users++;
    const result=new Promise<ProfileInfo|undefined>((resolve,reject)=>{
      let ended=false;
      const finish=(fn:()=>void)=>{if(ended)return;ended=true;signal.removeEventListener('abort',cancel);current.users--;if(!current.users){current.controller.abort();if(this.active!==current){this.waiting=this.waiting.filter(j=>j!==current);if(this.jobs.get(reference.pubkey)===current)this.jobs.delete(reference.pubkey);current.reject(aborted());}}fn();};
      const cancel=()=>finish(()=>reject(aborted()));signal.addEventListener('abort',cancel,{once:true});current.promise.then(name=>finish(()=>resolve(name)),e=>finish(()=>reject(e)));
    });this.drain();return result;
  };
  private drain(){
    if(this.active||this.disposed)return;const job=this.waiting.shift();if(!job)return;this.active=job;
    Promise.resolve().then(()=>{if(job.controller.signal.aborted)throw aborted();return this.lookup(job.reference,job.controller.signal);}).then(name=>{
      if(job.controller.signal.aborted)throw aborted();
      const safe=this.remember(job.reference.pubkey,name);
      job.resolve(safe);
    }).catch(()=>{if(job.controller.signal.aborted)job.reject(aborted());else {this.remember(job.reference.pubkey,undefined);job.resolve(undefined);}}).finally(()=>{if(this.jobs.get(job.reference.pubkey)===job)this.jobs.delete(job.reference.pubkey);if(this.active===job)this.active=undefined;this.drain();});
  }
  private remember(key:string,value:ProfileInfo|string|undefined){
    const info=safeProfileInfo(value),bytes=new TextEncoder().encode(JSON.stringify(info)??'').length+128,old=this.cache.get(key);
    if(old)this.bytes-=old.bytes;this.cache.delete(key);
    this.cache.set(key,{info,expires:Date.now()+(info&&Object.values(info).some(Boolean)?5*60_000:60_000),bytes});this.bytes+=bytes;
    while(this.cache.size>this.maxCount||this.bytes>this.maxBytes){const oldest=this.cache.keys().next().value!;this.bytes-=this.cache.get(oldest)!.bytes;this.cache.delete(oldest);}
    return info;
  }
  clear=()=>{for(const job of this.jobs.values()){job.controller.abort();job.reject(aborted());}this.jobs.clear();this.waiting=[];this.active=undefined;this.cache.clear();this.bytes=0;};
  dispose=()=>{this.disposed=true;this.clear();};
}
