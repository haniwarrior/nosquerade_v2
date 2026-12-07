import type {Diagnostic} from '../diagnostics';
import {aborted,LookupError} from './repository';
import type {LookupContext} from './coordinateResult';
/** A state notification, not a connection wait, timer, cache or retry loop. */
export class CoordinateReadiness {
 private listeners=new Set<()=>void>();private ended=false;private epoch=0;
 constructor(public ready=true,private diagnostic?:Diagnostic){}
 set(ready:boolean,reason:string){if(this.ended||ready===this.ready)return;this.ready=ready;this.diagnostic?.('coordinate.readiness',{ready,reason});for(const fn of [...this.listeners])fn();}
 wait(signal:AbortSignal,context:LookupContext):Promise<void>{
  if(this.ended||signal.aborted)return Promise.reject(aborted());if(this.ready)return Promise.resolve();
  if(this.listeners.size>=32)return Promise.reject(new LookupError('busy'));
  const epoch=this.epoch;this.diagnostic?.('coordinate.wait.start',{...context});
  return new Promise((resolve,reject)=>{let done=false;const end=(cancel=false)=>{if(done)return;done=true;this.listeners.delete(change);signal.removeEventListener('abort',abort);this.diagnostic?.('coordinate.wait.end',{...context,canceled:cancel});cancel?reject(aborted()):resolve();};const abort=()=>end(true),change=()=>{if(this.ended||signal.aborted||epoch!==this.epoch)end(true);else if(this.ready)end();};this.listeners.add(change);signal.addEventListener('abort',abort,{once:true});change();});
 }
 invalidate(){this.epoch++;for(const fn of [...this.listeners])fn();}
 dispose(){this.ended=true;for(const fn of [...this.listeners])fn();this.listeners.clear();}
}
