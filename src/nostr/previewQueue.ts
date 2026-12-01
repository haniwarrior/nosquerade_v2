import {referenceMatches} from '../post/comment';
import {aborted,LookupError,lookupKey,type Lookup} from './repository';
import type {DisplayReference} from '../post/coordinate';
import type {Note} from '../timeline/store';
interface Job {reference:DisplayReference;controller:AbortController;users:number;promise:Promise<Note>;resolve:(n:Note)=>void;reject:(e:unknown)=>void}
/** One background operation, bounded waiting IDs, shared consumers, no retry loop. */
export class PreviewQueue {
  private jobs=new Map<string,Job>();private waiting:Job[]=[];private active?:Job;private disposed=false;
  constructor(private lookup:Lookup,private maxWaiting=32){}
  get:Lookup=(reference,signal)=>{
    if(this.disposed||signal.aborted)return Promise.reject(aborted());
    const key=lookupKey(reference);let job=this.jobs.get(key);
    if(!job){
      if(this.waiting.length>=this.maxWaiting)return Promise.reject(new LookupError('busy'));
      let resolve!:(n:Note)=>void,reject!:(e:unknown)=>void;
      const promise=new Promise<Note>((a,b)=>{resolve=a;reject=b;});
      job={reference,controller:new AbortController(),users:0,promise,resolve,reject};this.jobs.set(key,job);this.waiting.push(job);
    }
    if(!reference.lowPriority&&job.reference.lowPriority)job.reference={...job.reference,lowPriority:false};
    const operation=job;operation.users++;
    const result=new Promise<Note>((resolve,reject)=>{
      let done=false;
      const finish=(fn:()=>void)=>{if(done)return;done=true;signal.removeEventListener('abort',cancel);operation.users--;if(!operation.users){operation.controller.abort();if(this.active!==operation){this.waiting=this.waiting.filter(j=>j!==operation);this.jobs.delete(key);operation.reject(aborted());}}fn();};
      const cancel=()=>finish(()=>reject(aborted()));signal.addEventListener('abort',cancel,{once:true});
      operation.promise.then(note=>finish(()=>referenceMatches(reference,note)?resolve(note):reject(new LookupError('invalid'))),error=>finish(()=>reject(error)));
    });
    this.drain();return result;
  };
  private drain(){
    if(this.active||this.disposed)return;this.waiting.sort((a,b)=>Number(!!a.reference.lowPriority)-Number(!!b.reference.lowPriority));const job=this.waiting.shift();if(!job)return;this.active=job;
    Promise.resolve().then(()=>{if(job.controller.signal.aborted)throw aborted();return this.lookup(job.reference,job.controller.signal);}).then(job.resolve,job.reject).finally(()=>{if(this.jobs.get(lookupKey(job.reference))===job)this.jobs.delete(lookupKey(job.reference));if(this.active===job)this.active=undefined;this.drain();});
  }
  clearCoordinates(){for(const [key,job] of this.jobs)if(key.startsWith('a:')){job.controller.abort();job.reject(aborted());this.jobs.delete(key);this.waiting=this.waiting.filter(j=>j!==job);}}
  clear(){for(const job of this.jobs.values()){job.controller.abort();job.reject(aborted());}this.waiting=[];this.jobs.clear();}
  dispose(){this.disposed=true;this.clear();}
}
