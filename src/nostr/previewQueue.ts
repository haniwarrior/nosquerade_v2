import type {Diagnostic} from '../diagnostics';
import {lookupContext,type LookupContext} from './coordinateResult';
import {coordinateOf} from '../post/coordinate';
import {referenceMatches} from '../post/comment';
import {aborted,LookupError,lookupKey,type Lookup} from './repository';
import type {DisplayReference} from '../post/coordinate';
import type {Note} from '../timeline/store';
interface Job {waitingForReady:boolean;context:LookupContext;reference:DisplayReference;controller:AbortController;users:number;promise:Promise<Note>;resolve:(n:Note)=>void;reject:(e:unknown)=>void}
/** One background operation, bounded waiting IDs, shared consumers, no retry loop. */
export class PreviewQueue {
  private jobs=new Map<string,Job>();private waiting:Job[]=[];private active?:Job;private disposed=false;
  constructor(private lookup:Lookup,private maxWaiting=32,private diagnostic?:Diagnostic,private canRun:(r:DisplayReference)=>boolean=()=>true){}
  get:Lookup=(reference,signal,context=lookupContext('preview'))=>{
    if(this.disposed||signal.aborted)return Promise.reject(aborted());
    const key=lookupKey(reference);let job=this.jobs.get(key);
    if(!job){
      if(this.waiting.length>=this.maxWaiting)return Promise.reject(new LookupError('busy'));
      let resolve!:(n:Note)=>void,reject!:(e:unknown)=>void;
      const promise=new Promise<Note>((a,b)=>{resolve=a;reject=b;});
      job={waitingForReady:!this.canRun(reference),context,reference,controller:new AbortController(),users:0,promise,resolve,reject};this.jobs.set(key,job);this.waiting.push(job);if(coordinateOf(reference))this.diagnostic?.('coordinate.queue',{requestId:context.requestId,usage:context.usage,waiting:this.waiting.length});if(job.waitingForReady)this.diagnostic?.('coordinate.wait.start',{...context});
    }
    if(!reference.lowPriority&&job.reference.lowPriority)job.reference={...job.reference,lowPriority:false};
    const operation=job;operation.users++;
    const result=new Promise<Note>((resolve,reject)=>{
      let done=false;
      const finish=(fn:()=>void)=>{if(done)return;done=true;signal.removeEventListener('abort',cancel);operation.users--;if(!operation.users){operation.controller.abort();if(operation.waitingForReady){operation.waitingForReady=false;this.diagnostic?.('coordinate.wait.end',{...operation.context,canceled:true});}if(this.active!==operation){this.waiting=this.waiting.filter(j=>j!==operation);this.jobs.delete(key);operation.reject(aborted());}}fn();};
      const cancel=()=>finish(()=>reject(aborted()));signal.addEventListener('abort',cancel,{once:true});
      operation.promise.then(note=>finish(()=>referenceMatches(reference,note)?resolve(note):reject(new LookupError('invalid'))),error=>finish(()=>reject(error)));
    });
    this.drain();return result;
  };
  private drain(){
    if(this.active||this.disposed)return;this.waiting.sort((a,b)=>Number(!!a.reference.lowPriority)-Number(!!b.reference.lowPriority));const index=this.waiting.findIndex(job=>this.canRun(job.reference));if(index<0)return;const [job]=this.waiting.splice(index,1);this.active=job;if(job.waitingForReady){job.waitingForReady=false;this.diagnostic?.('coordinate.wait.end',{...job.context,canceled:false});}if(coordinateOf(job.reference))this.diagnostic?.('coordinate.execute',{requestId:job.context.requestId,usage:job.context.usage,waiting:this.waiting.length});
    Promise.resolve().then(()=>{if(job.controller.signal.aborted)throw aborted();return this.lookup(job.reference,job.controller.signal,job.context);}).then(job.resolve,job.reject).finally(()=>{if(this.jobs.get(lookupKey(job.reference))===job)this.jobs.delete(lookupKey(job.reference));if(this.active===job)this.active=undefined;this.drain();});
  }
  resume=()=>this.drain();
  clearCoordinates(preserveWaiting=false){for(const [key,job] of this.jobs)if(key.startsWith('a:')&&!(preserveWaiting&&job.waitingForReady)){job.controller.abort();if(job.waitingForReady){job.waitingForReady=false;this.diagnostic?.('coordinate.wait.end',{...job.context,canceled:true});}job.reject(aborted());this.jobs.delete(key);this.waiting=this.waiting.filter(j=>j!==job);}}
  clear(){for(const job of this.jobs.values()){job.controller.abort();if(job.waitingForReady){job.waitingForReady=false;this.diagnostic?.('coordinate.wait.end',{...job.context,canceled:true});}job.reject(aborted());}this.waiting=[];this.jobs.clear();}
  dispose(){this.disposed=true;this.clear();}
}
