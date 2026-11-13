import {inspectPublicReceipt,checkPublicProof,type PublicZapProof,type PublicZapPorts} from './publicReceipt';
import {boundedPublicProofs,PUBLIC_ZAP_LIMITS,type PublicZapStorage} from './publicDatabase';
import {validKey} from '../account/preferences';
import type {AccountController} from '../account/controller';
import type {Note} from '../timeline/store';
import {isExpired} from 'rx-nostr';
import {loadZapHistory,writeZapHistory,upsertZapRecord,type ZapHistoryPreferences,type ZapRecord} from './history';
import {verifySavedZap,verifyZapReceipt} from './receipt';
export interface ReceiptResult {events:Note[];complete:boolean}
export interface ReceiptDiscovery {cycle:number;sender?:boolean;targets?:readonly string[]}
export type ReceiptQuery=(owner:string,records:readonly ZapRecord[],signal:AbortSignal,discovery?:ReceiptDiscovery)=>Promise<ReceiptResult>;
export interface PublicReceiptOptions extends PublicZapPorts {storage:PublicZapStorage}
export class ZapReceiptStore {
 private publicProofs=new Map<string,PublicZapProof>();private localIds=new Set<string>();private publicHydrated=false;private cycle=0;private lastDiscovery=0;private discoveryAllowed=true;private targets=new Set<string>();private targetsQueried=false;private needTargets=false;private inspected=0;private examined=new Set<string>();private verificationDeadline?:AbortSignal;
 private listeners=new Set<()=>void>();private proofs=new Map<string,ZapRecord>();private rows:ZapRecord[]=[];private checkRound=0;private owner?:string;private context='';private ready=false;private active=true;private ended=false;private epoch=0;private running=false;private loadRevision=0;private needLoad=false;private needCheck=false;private job?:AbortController;private timer?:ReturnType<typeof setTimeout>;private off:()=>void;
 private state:{owner?:string;checking:boolean;revision:number;complete?:boolean;error?:string}={checking:false,revision:0};
 constructor(private account:Pick<AccountController,'getSnapshot'|'subscribe'>,private preferences:ZapHistoryPreferences,private query:ReceiptQuery,private publicOptions?:PublicReceiptOptions){this.sync();this.off=account.subscribe(this.sync);}
 subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>this.listeners.delete(fn);};getSnapshot=()=>this.state;
 confirmed=(target:string,kind:number)=>[...this.proofs.values()].some(r=>r.owner===this.owner&&r.target===target&&r.kind===kind&&r.deadline>Date.now()&&r.receipt&&!isExpired(r.receipt))||[...this.publicProofs.values()].some(p=>p.owner===this.owner&&p.target.id===target&&p.target.kind===kind&&!this.localIds.has(this.requestId(p.receipt))&&this.publicLive(p));
 private publicLive(p:PublicZapProof){try{return !isExpired(p.receipt)&&!isExpired(p.target)&&!isExpired(p.profile)&&!isExpired(JSON.parse(p.receipt.tags.find(t=>t[0]==='description')![1]));}catch{return false;}}
 private requestId(receipt:Note){try{return JSON.parse(receipt.tags.find(t=>t[0]==='description')?.[1]??'null')?.id as string;}catch{return '';}}
 seeTarget=(id:string)=>{if(!this.publicOptions||!this.discoveryAllowed||!this.active||!this.ready||!validKey(id)||this.targetsQueried||this.targets.size>=10)return;this.targets.add(id);this.needTargets=true;this.schedule();};
 private newCycle(){this.cycle++;this.discoveryAllowed=!this.lastDiscovery||Date.now()-this.lastDiscovery>=30000;this.targets.clear();this.targetsQueried=false;this.needTargets=false;this.inspected=0;this.examined.clear();this.verificationDeadline=undefined;}
 private emit(value:Partial<typeof this.state>={}){this.state={...this.state,...value,owner:this.owner,revision:this.state.revision+1};this.listeners.forEach(fn=>fn());}
 private sync=()=>{const a=this.account.getSnapshot(),identity=JSON.stringify([a.pubkey,a.method,a.relaysReady,a.relays.filter(r=>r.read).map(r=>r.url).sort()]);if(identity===this.context)return;this.context=identity;const changed=this.owner!==a.pubkey;this.owner=a.pubkey;this.ready=!!this.owner&&a.relaysReady!==false;this.epoch++;this.job?.abort();clearTimeout(this.timer);if(changed){this.proofs.clear();this.publicProofs.clear();this.localIds.clear();this.rows=[];this.checkRound=0;this.lastDiscovery=0;}this.publicHydrated=false;this.newCycle();this.needLoad=this.ready;this.needCheck=this.ready;this.emit({checking:false,error:undefined});this.schedule();};
 changed=()=>{if(this.ended)return;this.loadRevision++;this.needLoad=true;this.schedule();};
 suspend=()=>{if(!this.active)return;this.active=false;this.epoch++;this.job?.abort();clearTimeout(this.timer);this.emit({checking:false});};
 resume=()=>{if(this.ended||this.active)return;this.active=true;this.publicHydrated=false;this.newCycle();this.needLoad=true;this.needCheck=true;this.emit();this.schedule();};
 private schedule(){queueMicrotask(()=>void this.drain());}
 private live(epoch:number,signal:AbortSignal){return !this.ended&&this.active&&this.ready&&epoch===this.epoch&&!signal.aborted;}
 private async restore(epoch:number,signal:AbortSignal){
  const owner=this.owner!,revision=this.loadRevision,source=JSON.stringify(this.preferences.zapHistory(owner)),valid:ZapRecord[]=[],proofs=new Map<string,ZapRecord>();
  const loaded=loadZapHistory(this.preferences,owner);this.localIds=new Set(loaded.map(r=>r.request.id));
  for(const row of loaded){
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
 private arm(){clearTimeout(this.timer);const deadlines=this.rows.map(r=>r.deadline);for(const r of this.proofs.values()){const raw=r.receipt?.tags.find(t=>t[0]==='expiration')?.[1];if(raw&&/^\d+$/.test(raw))deadlines.push(Number(raw)*1000);}for(const p of this.publicProofs.values()){const request=JSON.parse(p.receipt.tags.find(t=>t[0]==='description')![1]);for(const e of [p.receipt,p.target,p.profile,request]){const raw=e.tags.find((t:string[])=>t[0]==='expiration')?.[1];if(raw&&/^\d+$/.test(raw)&&Number(raw)*1000>Date.now())deadlines.push(Number(raw)*1000);}}if(deadlines.length)this.timer=setTimeout(()=>this.changed(),Math.max(1,Math.min(2147483647,Math.min(...deadlines)-Date.now())));}
 private async restorePublic(epoch:number,signal:AbortSignal){
  if(!this.publicOptions||this.publicHydrated)return;this.publicHydrated=true;
  try{const rows=await this.publicOptions.storage.read(this.owner!);if(!Array.isArray(rows))return;
   const valid=new Map<string,PublicZapProof>();let bytes=0,checked=0;
   for(const row of rows.slice(0,PUBLIC_ZAP_LIMITS.count)){if(!this.live(epoch,signal))return;const n=new TextEncoder().encode(JSON.stringify(row)).length;bytes+=n;if(bytes>PUBLIC_ZAP_LIMITS.bytes)break;if(n>PUBLIC_ZAP_LIMITS.proofBytes)continue;if(++checked%4===0){await new Promise<void>(r=>setTimeout(r,0));if(!this.live(epoch,signal))return;}try{await checkPublicProof(row,this.owner!);if(!this.live(epoch,signal))return;valid.set(row.receipt.id,row);}catch{}}
   if(this.live(epoch,signal)){this.publicProofs=valid;this.arm();this.emit();}
  }catch{/* Optional evidence storage never blocks the local-history path. */}
 }
 private async consume(events:Note[],owner:string,epoch:number,signal:AbortSignal){
  let bytes=0;const seen=new Set<string>();
  for(const receipt of events.slice(0,100)){
   if(!this.live(epoch,signal))return;bytes+=new TextEncoder().encode(JSON.stringify(receipt)).length;if(bytes>512*1024)break;if(seen.has(receipt.id))continue;seen.add(receipt.id);
   const id=this.requestId(receipt);if(!id)continue;
   if(this.localIds.has(id)){
    const record=this.rows.find(r=>r.request.id===id);if(!record)continue;
    try{if(await verifyZapReceipt(receipt,record,owner)&&this.live(epoch,signal)){upsertZapRecord(this.preferences,{...record,receipt:structuredClone(receipt),verifiedAt:Date.now()});this.needLoad=true;}}catch{}
    continue; // A local mismatch must never fall back to the public path.
   }
   if(!this.publicOptions||this.publicProofs.has(receipt.id)||this.examined.has(receipt.id)||this.inspected>=8)continue;
   this.examined.add(receipt.id);this.inspected++;
   try{this.verificationDeadline??=AbortSignal.timeout(10000);const lowPriority=AbortSignal.any([signal,this.verificationDeadline]);if(lowPriority.aborted)break;const proof=await inspectPublicReceipt(receipt,owner,this.publicOptions,lowPriority);if(!this.live(epoch,signal))return;
    const candidates=boundedPublicProofs([proof,...this.publicProofs.values()]);
    const kept=await this.publicOptions.storage.write(owner,candidates);if(!this.live(epoch,signal))return;
    // No boolean from storage is trusted; only records already checked in this operation are indexed.
    const ids=new Set(kept.map(p=>p.receipt.id));this.publicProofs=new Map(candidates.filter(p=>ids.has(p.receipt.id)).map(p=>[p.receipt.id,p]));this.arm();this.emit();
   }catch{/* Missing, changed, invalid or unsaved evidence remains unconfirmed. */}
  }
 }
 private async drain(){
  if(this.running||this.ended||!this.active||!this.ready||!this.owner)return;
  this.running=true;const epoch=this.epoch,owner=this.owner,job=new AbortController();this.job=job;
  try{
   while(this.live(epoch,job.signal)&&(this.needLoad||this.needCheck||this.needTargets)){
    if(this.needLoad){this.needLoad=false;await this.restore(epoch,job.signal);}
    if(!this.live(epoch,job.signal))return;await this.restorePublic(epoch,job.signal);if(!this.live(epoch,job.signal))return;
    if(this.needCheck){this.needCheck=false;const all=this.rows.filter(r=>r.invoice&&!this.proofs.has(r.request.id)),start=all.length?this.checkRound++%all.length:0,pending=[...all.slice(start),...all.slice(0,start)];
     const sender=!!this.publicOptions&&(!this.lastDiscovery||Date.now()-this.lastDiscovery>=30000);if(sender)this.lastDiscovery=Date.now();
     if(pending.length||sender){this.emit({checking:true});const result=await this.query(owner,pending,job.signal,this.publicOptions?{cycle:this.cycle,sender}:undefined);if(!this.live(epoch,job.signal))return;await this.consume(result.events,owner,epoch,job.signal);if(!this.live(epoch,job.signal))return;this.emit({checking:false,complete:result.complete});}
    }
    if(this.needTargets){this.needTargets=false;this.targetsQueried=true;const targets=[...this.targets];if(targets.length&&this.publicOptions){this.emit({checking:true});const result=await this.query(owner,[],job.signal,{cycle:this.cycle,targets});if(!this.live(epoch,job.signal))return;await this.consume(result.events,owner,epoch,job.signal);if(!this.live(epoch,job.signal))return;this.emit({checking:false,complete:result.complete});}}
   }
  }catch(error){if(this.live(epoch,job.signal)){this.needLoad=false;this.needCheck=false;this.needTargets=false;this.emit({checking:false,error:error instanceof Error?error.message:'receipt check failed'});}}
  finally{this.running=false;if(this.job===job)this.job=undefined;if(this.active&&this.ready&&(this.needLoad||this.needCheck||this.needTargets))this.schedule();}
 }
 dispose=()=>{this.ended=true;this.epoch++;this.job?.abort();clearTimeout(this.timer);this.off();this.proofs.clear();this.publicProofs.clear();this.publicOptions?.storage.close?.();this.listeners.clear();};
}
