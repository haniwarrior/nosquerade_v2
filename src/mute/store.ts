import {sha256} from '@noble/hashes/sha2.js';
import {bytesToHex} from '@noble/hashes/utils.js';
import {isExpired} from 'rx-nostr';
import type {Extension} from '../account/nip07';
import {signerCryptoCall,SignerCryptoError} from '../account/signer';
import {latestEvent} from '../account/events';
import {validKey} from '../account/preferences';
import type {Note} from '../timeline/store';
import type {AccountQueryResult} from '../nostr/replaceable';
import type {MuteQuery} from '../nostr/mutes';
import type {MuteCache,MuteStorage} from './database';
import {validMute,privateTags,publicKeys,cipherScheme,freezeEvent,MuteDataError,UnsupportedMuteCipher,MUTE_LIMITS} from './data';
export type PrivateStatus='absent'|'pending'|'decrypting'|'ready'|'unsupported'|'rejected'|'timeout'|'invalid'|'limit'|'failed';
export interface MuteState {
 owner?:string;network:string;fetch:'idle'|'loading'|'current'|'legacy'|'missing'|'error';coverage:'none'|'partial'|'complete';
 event?:Note;publicKeys:readonly string[];privateKeys:readonly string[];keys:readonly string[];privateTags?:readonly (readonly string[])[];
 publicOnly:boolean;privateStatus:PrivateStatus;scheme?:'nip04'|'nip44';result?:AccountQueryResult;error?:'invalid'|'limit'|'network'|'expired';storageError?:boolean;source?:'cache'|'network';
}
const empty=(owner?:string,network=''):MuteState=>({owner,network,fetch:'idle',coverage:'none',publicKeys:[],privateKeys:[],keys:[],publicOnly:false,privateStatus:'pending',event:undefined,privateTags:undefined,scheme:undefined,result:undefined,error:undefined,storageError:undefined,source:undefined});
/** Read-only, account-isolated evidence. No TL filter and no signing/publishing path. */
export class MuteStore{
 private state:MuteState=empty();private listeners=new Set<()=>void>();private epoch=0;private job?:AbortController;private restoreJob?:AbortController;private cryptoJob?:{job:AbortController;promise:Promise<void>};private hydration=Promise.resolve();private loading?:Promise<void>;private timer?:ReturnType<typeof setTimeout>;private expiry?:ReturnType<typeof setTimeout>;private paused=false;private ended=false;private enabled=false;private approval?:Promise<string>;private sessionEpoch=0;private session='';private automatic=false;private attempted=new Set<string>();private decrypted=new Map<string,{tags:readonly (readonly string[])[];keys:readonly string[];bytes:number}>();
 constructor(private query:MuteQuery,private storage:MuteStorage,private provider:()=>Extension|undefined){}
 getSnapshot=()=>this.state;subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};};ready=()=>this.hydration;
 private set(value:Partial<MuteState>){this.state=Object.freeze({...this.state,...value});this.listeners.forEach(fn=>fn());this.autoDecrypt();}
 private current(epoch:number,owner:string){return !this.ended&&!this.paused&&epoch===this.epoch&&owner===this.state.owner;}
 private cancel(crypto=true){this.epoch++;clearTimeout(this.timer);this.restoreJob?.abort();this.restoreJob=undefined;this.job?.abort();this.job=undefined;this.loading=undefined;if(crypto){this.sessionEpoch++;this.cryptoJob?.job.abort();this.cryptoJob=undefined;}}
 configure=(owner?:string,network='',enabled=true,session='')=>{
  if(this.ended||owner===this.state.owner&&network===this.state.network&&enabled===this.enabled&&session===this.session)return;
  const changed=owner!==this.state.owner,sessionChanged=session!==this.session;this.cancel(changed||sessionChanged);this.session=session;if(changed||sessionChanged){this.attempted.clear();this.decrypted.clear();}this.enabled=enabled;const epoch=this.epoch;
  if(changed||sessionChanged){clearTimeout(this.expiry);this.set({...empty(validKey(owner??'')?owner:undefined,network)});}
  else this.set({network,coverage:this.state.event?this.state.coverage:'none',result:undefined,fetch:this.state.event?(this.state.event.kind===10000?'current':'legacy'):'idle'});
  if(!this.state.owner)return;const key=this.state.owner,restore=new AbortController();this.restoreJob=restore;
  this.hydration=(async()=>{if(changed||sessionChanged||!this.state.event){try{
   const raw=await this.storage.read(key,restore.signal) as MuteCache|undefined;
   if(!this.current(epoch,key))return;
   if(raw!==undefined){if(raw.version!==1||raw.owner!==key||!Number.isFinite(raw.savedAt)||raw.savedAt>Date.now()+600000||new TextEncoder().encode(JSON.stringify(raw)).length>MUTE_LIMITS.bytes+1024)throw new MuteDataError('invalid');const event=await validMute(raw.event,key);if(!event)throw new MuteDataError('invalid');if(this.current(epoch,key))this.adopt(event,'cache');}
  }catch{if(this.current(epoch,key))this.set({storageError:true});}}
  if(this.current(epoch,key)&&this.enabled)this.schedule();})().finally(()=>{if(this.restoreJob===restore)this.restoreJob=undefined;});
 };
 private schedule(){clearTimeout(this.timer);if(this.paused||this.ended||!this.enabled)return;this.timer=setTimeout(()=>{this.timer=undefined;void this.refresh();},250);}
 private adopt(event:Note,source:'cache'|'network'){
  const held=this.state.event;if(held&&!isExpired(held)){
   if(held.kind===10000&&event.kind!==10000)return;
   if(held.kind===event.kind&&latestEvent(held,event,event.pubkey,event.kind)?.id!==event.id)return;
   if(held.id===event.id){this.set({source});return;}
  }
  const cached=this.decrypted.get(this.cipherKey(event.content)),reuse=!!cached||held?.content===event.content&&this.state.privateStatus==='ready',sameCipher=held?.content===event.content;
  const privateKeys=cached?.keys??this.state.privateKeys,privateItems=cached?.tags??this.state.privateTags;
  if(!sameCipher){this.cryptoJob?.job.abort();this.cryptoJob=undefined;}const original=freezeEvent(structuredClone(event)),keys=Object.freeze(publicKeys(original.tags));
  this.set({event:original,publicKeys:keys,privateKeys:reuse?privateKeys:[],keys:reuse?Object.freeze([...new Set([...keys,...privateKeys])]):keys,privateTags:reuse?privateItems:undefined,privateStatus:!original.content?'absent':reuse?'ready':sameCipher?this.state.privateStatus:this.attempted.has(this.cipherKey(event.content))?'failed':'pending',publicOnly:false,scheme:sameCipher?this.state.scheme:undefined,source,error:undefined});this.armExpiry();
 }
 private armExpiry(){clearTimeout(this.expiry);const event=this.state.event;if(!event)return;const values=event.tags.filter(t=>t[0]==='expiration'&&/^\d+$/.test(t[1])).map(t=>Number(t[1])*1000-Date.now()+1).filter(ms=>Number.isFinite(ms)&&ms>0);if(!values.length)return;this.expiry=setTimeout(()=>{if(this.state.event&&isExpired(this.state.event)){this.cryptoJob?.job.abort();this.set({event:undefined,publicKeys:[],privateKeys:[],keys:[],privateTags:undefined,privateStatus:'pending',coverage:'none',fetch:'error',error:'expired'});}else this.armExpiry();},Math.min(...values,2147483647));this.expiry.unref?.();}
 refresh=():Promise<void>=>{
  if(this.loading)return this.loading;if(!this.state.owner||this.ended||this.paused||!this.enabled)return Promise.resolve();clearTimeout(this.timer);
  const owner=this.state.owner,epoch=this.epoch,job=new AbortController();this.job=job;this.set({fetch:'loading',error:undefined});
  const work=(async()=>{const started=Date.now();try{
   let result=await this.query(owner,10000,job.signal,8000);if(!this.current(epoch,owner)||job.signal.aborted)return;
   let event=result.event?await validMute(result.event,owner,10000):undefined;
   if(result.event&&!event)throw new MuteDataError('invalid');
   const modern=this.state.event?.kind===10000&&!isExpired(this.state.event)?this.state.event:undefined;
   if(!event&&!modern&&result.complete&&!result.invalidOnly&&!result.limited){
    const left=8000-(Date.now()-started);if(left<=0){result={...result,complete:false,reason:'timeout'};}
    else {result=await this.query(owner,30000,job.signal,left);event=result.event?await validMute(result.event,owner,30000):undefined;if(result.event&&!event)throw new MuteDataError('invalid');}
   }
   if(!this.current(epoch,owner)||job.signal.aborted)return;
   if(event)this.adopt(event,'network');
   const held=this.state.event&&!isExpired(this.state.event)?this.state.event:undefined;
   const complete=result.complete&&!result.limited&&!result.invalidOnly;
   this.set({result,coverage:complete?'complete':result.responded>0||event?'partial':'none',fetch:held?(held.kind===10000?'current':'legacy'):complete?'missing':'error',error:held||complete?undefined:result.invalidOnly?(result.invalidReason??'invalid'):'network',...(!held&&complete?{privateStatus:'absent' as const}: {})});
   if(event&&held){try{await this.storage.write({version:1,owner,event:structuredClone(held),savedAt:Date.now()});if(this.current(epoch,owner))this.set({storageError:false});}catch{if(this.current(epoch,owner))this.set({storageError:true});}}
  }catch(error){if(this.current(epoch,owner)&&!job.signal.aborted)this.set({fetch:'error',coverage:'none',error:error instanceof MuteDataError?error.code:'network'});}
  finally{if(this.job===job){this.job=undefined;this.loading=undefined;}}
  })();this.loading=work;return work;
 };
 /** Shared by explicit retry and the bounded session automatic driver. */
 decrypt=():Promise<void>=>{
  if(this.cryptoJob)return this.cryptoJob.promise;if(this.approval||this.state.privateStatus==='ready')return Promise.resolve();const event=this.state.event,owner=this.state.owner,provider=this.provider();
  if(!owner||!event||isExpired(event)||this.paused||this.ended)return Promise.resolve();if(!event.content){this.set({privateStatus:'absent'});return Promise.resolve();}
  const session=this.sessionEpoch,job=new AbortController();let scheme:'nip04'|'nip44';
  try{scheme=cipherScheme(event.content);}catch(error){this.set({privateStatus:error instanceof UnsupportedMuteCipher?'unsupported':error instanceof MuteDataError?error.code:'invalid'});return Promise.resolve();}
  if(!provider){this.set({privateStatus:'unsupported',scheme});return Promise.resolve();}
  this.set({privateStatus:'decrypting',scheme});
  const work=(async()=>{await Promise.resolve();try{
   const api=provider[scheme];if(!api?.decrypt)throw new SignerCryptoError('unsupported');
   const operation=Promise.resolve().then(()=>api.decrypt!(owner,event.content));this.approval=operation;
   const release=()=>{if(this.approval===operation)this.approval=undefined;};void operation.then(()=>{release();this.autoDecrypt();},()=>{release();this.autoDecrypt();});
   const plaintext=await signerCryptoCall(provider,()=>operation,job.signal);
   if(this.ended||this.paused||session!==this.sessionEpoch||owner!==this.state.owner||job.signal.aborted||this.state.event?.content!==event.content)return;
   if(this.provider()!==provider){this.set({privateStatus:'failed'});return;}
   const tags=privateTags(plaintext);tags.forEach(Object.freeze);Object.freeze(tags);const keys=Object.freeze(publicKeys(tags));const key=this.cipherKey(event.content);this.decrypted.delete(key);this.decrypted.set(key,{tags,keys,bytes:new TextEncoder().encode(plaintext).length});while(this.decrypted.size>2||[...this.decrypted.values()].reduce((n,e)=>n+e.bytes,0)>128*1024)this.decrypted.delete(this.decrypted.keys().next().value!);this.set({privateStatus:'ready',privateTags:tags,privateKeys:keys,keys:Object.freeze([...new Set([...this.state.publicKeys,...keys])])});
  }catch(error){if(!this.ended&&!this.paused&&session===this.sessionEpoch&&owner===this.state.owner&&!job.signal.aborted&&this.state.event?.content===event.content)this.set({privateStatus:error instanceof MuteDataError?error.code:error instanceof SignerCryptoError&&['unsupported','rejected','timeout'].includes(error.code)?error.code as PrivateStatus:'failed'});}
  finally{if(this.cryptoJob?.job===job)this.cryptoJob=undefined;this.autoDecrypt();}
  })();this.cryptoJob={job,promise:work};return work;
 };
 enableAutomatic=()=>{this.automatic=true;this.autoDecrypt();};
 private cipherKey(content=this.state.event?.content??''){return bytesToHex(sha256(new TextEncoder().encode(content)));}
 private autoDecrypt(){
  if(!this.automatic||this.paused||this.ended||!this.enabled||!this.state.owner||!this.state.event?.content||this.state.privateStatus!=='pending'||this.cryptoJob||this.approval)return;
  const key=this.cipherKey();if(this.attempted.has(key))return;if(this.attempted.size>=16){this.set({privateStatus:'failed'});return;}
  this.attempted.add(key);const owner=this.state.owner,session=this.sessionEpoch;
  queueMicrotask(()=>{if(!this.paused&&!this.ended&&session===this.sessionEpoch&&owner===this.state.owner&&key===this.cipherKey())void this.decrypt();});
 }
 failure=()=>{
  const s=this.state;if(!s.owner)return false;
  return !['pending','decrypting'].includes(s.privateStatus)&&!['ready','absent'].includes(s.privateStatus)||s.fetch!=='loading'&&(s.fetch==='error'||s.coverage!=='complete'&&!!s.result);
 };
 displayReady=()=>!this.state.owner||this.state.publicOnly||this.state.coverage==='complete'&&(this.state.fetch==='missing'||!!this.state.event&&['absent','ready'].includes(this.state.privateStatus));
 display=(key:string,viewer:string|null=this.state.owner??null):'show'|'hold'|'muted'=>{
  if(!viewer)return 'show';if(viewer!==this.state.owner)return 'hold';const check=this.check(key);
  return check.muted===true?'muted':check.muted===false||this.state.publicOnly?'show':'hold';
 };
 continuePublic=()=>{if(this.failure())this.set({publicOnly:true});};
 retry=async()=>{this.set({publicOnly:false});if(this.state.event?.content&&!['ready','absent'].includes(this.state.privateStatus))await this.decrypt();else await this.refresh();};
 /** false only when observed coverage and both domains are known; otherwise unknown. */
 check=(key:string):{muted:true;origin:'public'|'private'|'mixed'}|{muted:false}|{muted:undefined}=>{
  const s=this.state;if(s.event&&isExpired(s.event))return {muted:undefined};const pub=s.publicKeys.includes(key),priv=s.privateKeys.includes(key);
  if(pub||priv)return {muted:true,origin:pub&&priv?'mixed':pub?'public':'private'};
  return s.coverage==='complete'&&(s.fetch==='missing'||!!s.event&&['absent','ready'].includes(s.privateStatus))?{muted:false}:{muted:undefined};
 };
 suspend=()=>{const status=this.state.privateStatus;if(this.state.event?.content&&['pending','ready','decrypting'].includes(status))this.attempted.delete(this.cipherKey());this.paused=true;this.cancel();this.decrypted.clear();clearTimeout(this.expiry);this.set({privateKeys:[],privateTags:undefined,keys:this.state.publicKeys,privateStatus:['ready','decrypting'].includes(status)?'pending':status,fetch:this.state.event?(this.state.event.kind===10000?'current':'legacy'):'idle'});};
 resume=()=>{if(!this.paused||this.ended)return;this.paused=false;this.armExpiry();this.schedule();};
 dispose=()=>{this.suspend();this.ended=true;this.listeners.clear();this.storage.close();};
}
