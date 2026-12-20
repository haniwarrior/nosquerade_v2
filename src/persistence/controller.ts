import {validateCache,packCache,type TimelineCache,type ScrollPosition} from './data';
import type {TimelineStorage} from './database';
import type {TimelineStore} from '../timeline/store';
import type {AccountController} from '../account/controller';
/** One throttled write lane outside React; account-keyed records never share payloads. */
export class TimelinePersistence{
 private timer?:ReturnType<typeof setTimeout>;private ended=false;private paused=false;private queue?:TimelineCache;private writing?:Promise<void>;private release:()=>void=()=>{};
 constructor(private storage:TimelineStorage,private intervalMs=2000){}
 load=async(owner:string,signal:AbortSignal)=>{
  const abort=new AbortController(),combined=AbortSignal.any([signal,abort.signal]);let timer:ReturnType<typeof setTimeout>|undefined;
  try{return await Promise.race([(async()=>{const raw=await this.storage.read(owner,combined);if(combined.aborted)return;const cache=await validateCache(raw,owner,combined);if(raw!==undefined&&!cache&&!combined.aborted)void this.storage.remove(owner).catch(()=>{});return cache;})(),new Promise<undefined>(resolve=>{timer=setTimeout(()=>{abort.abort();resolve(undefined);},1000);})]);}catch{return;}finally{clearTimeout(timer);}
 };
 bind(account:AccountController,store:TimelineStore,position:()=>ScrollPosition|undefined=()=>undefined){
  // Ignore the open stream for scheduling too. Only personal reactions from it persist.
  const homeKey=()=>{const s=store.getSnapshot();return s.yaminabe?s.notes.filter(n=>n.kind===7).map(n=>n.id).join(','):s.notes;};
  let inbox=store.inboxEvents().map(n=>n.id).join(','),notes=homeKey(),owner=account.getSnapshot().pubkey,event=account.getSnapshot().follow.event,verifiedAt=account.getSnapshot().follow.verifiedAt;
  const check=()=>{const a=account.getSnapshot(),nextHome=homeKey(),nextInbox=store.inboxEvents().map(n=>n.id).join(',');if(inbox!==nextInbox||notes!==nextHome||owner!==a.pubkey||event!==a.follow.event||verifiedAt!==a.follow.verifiedAt){inbox=nextInbox;notes=nextHome;owner=a.pubkey;event=a.follow.event;verifiedAt=a.follow.verifiedAt;this.schedule();}};
  this.capture=()=>{const a=account.getSnapshot(),s=store.getSnapshot();if(!a.pubkey||s.owner!==a.pubkey||!a.follow.event||!a.follow.verifiedAt||store.isRestoring())return;return packCache(a.pubkey,a.follow.event,a.follow.verifiedAt,store.cacheNotes(),s.yaminabe?undefined:position(),store.knownEvent,store.inboxEvents());};
  const a=account.subscribe(check),b=store.subscribe(check);this.release=()=>{a();b();};
 }
 private capture:()=>TimelineCache|undefined=()=>undefined;
 schedule=()=>{if(!this.ended&&!this.paused&&!this.timer)this.timer=setTimeout(()=>{this.timer=undefined;void this.flush();},this.intervalMs);};
 flush=():Promise<void>=>{
  clearTimeout(this.timer);this.timer=undefined;if(this.ended||this.paused)return this.writing??Promise.resolve();
  try{const value=this.capture();if(value)this.queue=value;}catch{/* Storage/capture must never block normal rendering. */}
  if(!this.writing)this.writing=(async()=>{while(this.queue){const value=this.queue;this.queue=undefined;try{await this.storage.write(value);}catch{/* quota/private mode: online UI remains live */}}})().finally(()=>{this.writing=undefined;});
  return this.writing;
 };
 suspend=()=>{void this.flush();this.paused=true;};
 resume=()=>{this.paused=false;this.schedule();};
 dispose=()=>{const pending=this.flush();this.ended=true;this.release();clearTimeout(this.timer);void pending.finally(()=>this.storage.close());};
}
