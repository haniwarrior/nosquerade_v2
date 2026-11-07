import type {AccountController} from '../account/controller';
import type {Note} from '../timeline/store';
import {isExpired} from 'rx-nostr';
import {loadZapHistory,writeZapHistory,upsertZapRecord,type ZapHistoryPreferences,type ZapRecord} from './history';
import {verifySavedZap,verifyZapReceipt} from './receipt';
export interface ReceiptResult {events:Note[];complete:boolean}
export type ReceiptQuery=(owner:string,records:readonly ZapRecord[],signal:AbortSignal)=>Promise<ReceiptResult>;
export class ZapReceiptStore {
 private listeners=new Set<()=>void>();private proofs=new Map<string,ZapRecord>();private rows:ZapRecord[]=[];private checkRound=0;private owner?:string;private context='';private ready=false;private active=true;private ended=false;private epoch=0;private running=false;private loadRevision=0;private needLoad=false;private needCheck=false;private job?:AbortController;private timer?:ReturnType<typeof setTimeout>;private off:()=>void;
 private state:{owner?:string;checking:boolean;revision:number;complete?:boolean;error?:string}={checking:false,revision:0};
 constructor(private account:Pick<AccountController,'getSnapshot'|'subscribe'>,private preferences:ZapHistoryPreferences,private query:ReceiptQuery){this.sync();this.off=account.subscribe(this.sync);}
 subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>this.listeners.delete(fn);};getSnapshot=()=>this.state;
 confirmed=(target:string,kind:number)=>[...this.proofs.values()].some(r=>r.owner===this.owner&&r.target===target&&r.kind===kind&&r.deadline>Date.now()&&r.receipt&&!isExpired(r.receipt));
 private emit(value:Partial<typeof this.state>={}){this.state={...this.state,...value,owner:this.owner,revision:this.state.revision+1};this.listeners.forEach(fn=>fn());}
 private sync=()=>{const a=this.account.getSnapshot(),identity=JSON.stringify([a.pubkey,a.method,a.relaysReady,a.relays.filter(r=>r.read).map(r=>r.url).sort()]);if(identity===this.context)return;this.context=identity;const changed=this.owner!==a.pubkey;this.owner=a.pubkey;this.ready=!!this.owner&&a.relaysReady!==false;this.epoch++;this.job?.abort();clearTimeout(this.timer);if(changed){this.proofs.clear();this.rows=[];this.checkRound=0;}this.needLoad=this.ready;this.needCheck=this.ready;this.emit({checking:false,error:undefined});this.schedule();};
 changed=()=>{if(this.ended)return;this.loadRevision++;this.needLoad=true;this.schedule();};
 suspend=()=>{if(!this.active)return;this.active=false;this.epoch++;this.job?.abort();clearTimeout(this.timer);this.emit({checking:false});};
 resume=()=>{if(this.ended||this.active)return;this.active=true;this.needLoad=true;this.needCheck=true;this.emit();this.schedule();};
 private schedule(){queueMicrotask(()=>void this.drain());}
 private live(epoch:number,signal:AbortSignal){return !this.ended&&this.active&&this.ready&&epoch===this.epoch&&!signal.aborted;}
 private async restore(epoch:number,signal:AbortSignal){
  const owner=this.owner!,revision=this.loadRevision,source=JSON.stringify(this.preferences.zapHistory(owner)),valid:ZapRecord[]=[],proofs=new Map<string,ZapRecord>();
  for(const row of loadZapHistory(this.preferences,owner)){
   if(!this.live(epoch,signal))return;
   try{const checked=await verifySavedZap(row,owner);if(!this.live(epoch,signal))return;const record=checked.record;
    if(record.receipt){if(await verifyZapReceipt(record.receipt,record,owner)){proofs.set(record.request.id,record);}else{delete record.receipt;delete record.verifiedAt;}}
    valid.push(record);
   }catch{/* Malformed/tampered local records never become paid claims or network inputs. */}
  }
  if(!this.live(epoch,signal))return;
  if(revision!==this.loadRevision||source!==JSON.stringify(this.preferences.zapHistory(owner))){this.needLoad=true;return;}
  const kept=writeZapHistory(this.preferences,owner,valid);this.rows=kept;this.proofs=new Map(kept.filter(r=>proofs.has(r.request.id)).map(r=>[r.request.id,r]));this.arm();this.emit({error:undefined});
 }
 private arm(){clearTimeout(this.timer);const deadlines=this.rows.map(r=>r.deadline);for(const r of this.proofs.values()){const raw=r.receipt?.tags.find(t=>t[0]==='expiration')?.[1];if(raw&&/^\d+$/.test(raw))deadlines.push(Number(raw)*1000);}if(deadlines.length)this.timer=setTimeout(()=>this.changed(),Math.max(1,Math.min(2147483647,Math.min(...deadlines)-Date.now())));}
 private async drain(){
  if(this.running||this.ended||!this.active||!this.ready||!this.owner)return;
  this.running=true;const epoch=this.epoch,owner=this.owner,job=new AbortController();this.job=job;
  try{
   while(this.live(epoch,job.signal)&&(this.needLoad||this.needCheck)){
    if(this.needLoad){this.needLoad=false;await this.restore(epoch,job.signal);}
    if(!this.live(epoch,job.signal))return;
    if(this.needCheck){this.needCheck=false;const all=this.rows.filter(r=>r.invoice&&!this.proofs.has(r.request.id));if(!all.length)continue;const start=this.checkRound++%all.length,pending=[...all.slice(start),...all.slice(0,start)];
     this.emit({checking:true});const result=await this.query(owner,pending,job.signal);if(!this.live(epoch,job.signal))return;
     const indexed=new Map(pending.map(r=>[r.request.id,r]));let bytes=0;const seen=new Set<string>();
     for(const receipt of result.events.slice(0,100)){
      if(!this.live(epoch,job.signal))return;const size=new TextEncoder().encode(JSON.stringify(receipt)).length;bytes+=size;if(bytes>512*1024)break;if(seen.has(receipt.id))continue;seen.add(receipt.id);
      try{const id=JSON.parse(receipt.tags.find(t=>t[0]==='description')?.[1]??'null')?.id,record=indexed.get(id);if(!record||!await verifyZapReceipt(receipt,record,owner)||!this.live(epoch,job.signal))continue;
       upsertZapRecord(this.preferences,{...record,receipt:structuredClone(receipt),verifiedAt:Date.now()});indexed.delete(id);this.needLoad=true;
      }catch{/* A failed durable write is not a verified UI claim. */}
     }
     this.emit({checking:false,complete:result.complete});
    }
   }
  }catch(error){if(this.live(epoch,job.signal)){this.needLoad=false;this.needCheck=false;this.emit({checking:false,error:error instanceof Error?error.message:'receipt check failed'});}}
  finally{this.running=false;if(this.job===job)this.job=undefined;if(this.active&&this.ready&&(this.needLoad||this.needCheck))this.schedule();}
 }
 dispose=()=>{this.ended=true;this.epoch++;this.job?.abort();clearTimeout(this.timer);this.off();this.proofs.clear();this.listeners.clear();};
}
