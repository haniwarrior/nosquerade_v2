import {isExpired} from 'rx-nostr';
import type {Extension} from '../account/nip07';
import {signerCryptoCall,SignerCryptoError} from '../account/signer';
import {latestEvent} from '../account/events';
import {validKey} from '../account/preferences';
import type {Note} from '../timeline/store';
import type {AccountQueryResult} from '../nostr/replaceable';
import type {MuteQuery} from '../nostr/mutes';
import type {MuteCache,MuteStorage} from './database';
import {muteCipherHash,decryptedMuteCache,readDecryptedMuteCache,validMute,privateTags,publicKeys,cipherScheme,freezeEvent,MuteDataError,UnsupportedMuteCipher,MUTE_LIMITS} from './data';
export type PrivateStatus='absent'|'pending'|'decrypting'|'ready'|'unsupported'|'rejected'|'timeout'|'invalid'|'limit'|'failed';
export interface MuteState {
 owner?:string;network:string;fetch:'idle'|'loading'|'current'|'legacy'|'missing'|'error';coverage:'none'|'partial'|'complete';
 event?:Note;publicKeys:readonly string[];privateKeys:readonly string[];keys:readonly string[];privateTags?:readonly (readonly string[])[];
 privateStatus:PrivateStatus;scheme?:'nip04'|'nip44';result?:AccountQueryResult;error?:'invalid'|'limit'|'network'|'expired';storageError?:boolean;source?:'cache'|'network';
}
const empty=(owner?:string,network=''):MuteState=>({owner,network,fetch:'idle',coverage:'none',publicKeys:[],privateKeys:[],keys:[],privateStatus:'pending',event:undefined,privateTags:undefined,scheme:undefined,result:undefined,error:undefined,storageError:undefined,source:undefined});
/** Account-isolated evidence; signed updates are accepted only through the update controller. */
export class MuteStore{
 private state:MuteState=empty();private listeners=new Set<()=>void>();private epoch=0;private job?:AbortController;private restoreJob?:AbortController;private cryptoJob?:{job:AbortController;promise:Promise<void>};private hydration=Promise.resolve();private restoring=false;private loading?:Promise<void>;private timer?:ReturnType<typeof setTimeout>;private expiry?:ReturnType<typeof setTimeout>;private paused=false;private ended=false;private enabled=false;private approval?:Promise<string>;private writeToken?:symbol;private writes:Promise<void>=Promise.resolve();private sessionEpoch=0;private session='';private automatic=false;private attempted=new Set<string>();private decrypted=new Map<string,{tags:readonly (readonly string[])[];keys:readonly string[];bytes:number}>();
 constructor(private query:MuteQuery,private storage:MuteStorage,private provider:()=>Extension|undefined){}
 getSnapshot=()=>this.state;subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};};ready=()=>this.hydration;
 private set(value:Partial<MuteState>){this.state=Object.freeze({...this.state,...value});this.listeners.forEach(fn=>fn());this.autoDecrypt();}
 private current(epoch:number,owner:string){return !this.ended&&!this.paused&&epoch===this.epoch&&owner===this.state.owner;}
 private cancel(crypto=true){this.restoring=false;this.epoch++;clearTimeout(this.timer);this.restoreJob?.abort();this.restoreJob=undefined;this.job?.abort();this.job=undefined;this.loading=undefined;if(crypto){this.sessionEpoch++;this.cryptoJob?.job.abort();this.cryptoJob=undefined;}}
 configure=(owner?:string,network='',enabled=true,session='')=>{
  if(this.ended||owner===this.state.owner&&network===this.state.network&&enabled===this.enabled&&session===this.session)return;
  const changed=owner!==this.state.owner,sessionChanged=session!==this.session;this.cancel(changed||sessionChanged);this.restoring=true;this.session=session;if(changed||sessionChanged){this.writeToken=undefined;this.attempted.clear();if(changed)this.decrypted.clear();}this.enabled=enabled;const epoch=this.epoch;
  if(changed){clearTimeout(this.expiry);this.set({...empty(validKey(owner??'')?owner:undefined,network)});}
  else this.set({...(sessionChanged&&this.state.privateStatus==='decrypting'?{privateStatus:'pending' as const}:{}),network,coverage:this.state.event?this.state.coverage:'none',result:undefined,fetch:this.state.event?(this.state.event.kind===10000?'current':'legacy'):'idle'});
  if(!this.state.owner){this.restoring=false;return;}this.restore(this.state.owner,epoch);
 };
 /** Restore before the automatic driver, but never gate timeline rendering. */
 private restore(owner:string,epoch:number){
  const job=new AbortController();this.restoreJob=job;this.restoring=true;
  this.hydration=(async()=>{try{
   await this.writes;job.signal.throwIfAborted();const raw=await this.storage.read(owner,job.signal) as MuteCache|undefined;
   if(!this.current(epoch,owner))return;
   if(raw!==undefined){
    if(!raw||raw.version!==1||raw.owner!==owner||!Number.isFinite(raw.savedAt)||raw.savedAt>Date.now()+600000||new TextEncoder().encode(JSON.stringify({version:raw.version,owner:raw.owner,event:raw.event,savedAt:raw.savedAt})).length>MUTE_LIMITS.bytes+1024)throw new MuteDataError('invalid');
    const event=await validMute(raw.event,owner);if(!event)throw new MuteDataError('invalid');if(!this.current(epoch,owner))return;
    // A malformed private cache must not discard the valid signed original.
    if(raw.decrypted!==undefined){try{const tags=readDecryptedMuteCache(raw.decrypted,event);if(!this.decrypted.has(this.cipherKey(event.content)))this.remember(event.content,tags);}catch{this.set({storageError:true});}}
    this.adopt(event,'cache');
   }
  }catch{if(this.current(epoch,owner))this.set({storageError:true});}
  finally{if(this.restoreJob===job){this.restoreJob=undefined;this.restoring=false;this.autoDecrypt();if(this.current(epoch,owner)&&this.enabled)this.schedule();}}})();
 }
 private remember(content:string,items:readonly (readonly string[])[]){
  const tags=privateTags(JSON.stringify(items));tags.forEach(Object.freeze);Object.freeze(tags);const key=this.cipherKey(content);this.decrypted.delete(key);this.decrypted.set(key,{tags,keys:Object.freeze(publicKeys(tags)),bytes:new TextEncoder().encode(JSON.stringify(tags)).length});
  while(this.decrypted.size>2||[...this.decrypted.values()].reduce((n,e)=>n+e.bytes,0)>128*1024)this.decrypted.delete(this.decrypted.keys().next().value!);
 }
 private schedule(){clearTimeout(this.timer);if(this.paused||this.ended||!this.enabled)return;this.timer=setTimeout(()=>{this.timer=undefined;void this.refresh();},250);}
 private adopt(event:Note,source:'cache'|'network'){
  const held=this.state.event;if(held&&!isExpired(held)){
   if(held.kind===10000&&event.kind!==10000)return;
   if(held.kind===event.kind&&latestEvent(held,event,event.pubkey,event.kind)?.id!==event.id)return;
   if(held.id===event.id&&!this.decrypted.has(this.cipherKey(event.content))){this.set({source});return;}
  }
  const cached=this.decrypted.get(this.cipherKey(event.content)),reuse=!!cached||held?.content===event.content&&this.state.privateStatus==='ready',sameCipher=held?.content===event.content;
  const privateKeys=cached?.keys??this.state.privateKeys,privateItems=cached?.tags??this.state.privateTags;
  if(!sameCipher){this.cryptoJob?.job.abort();this.cryptoJob=undefined;}const original=freezeEvent(structuredClone(event)),keys=Object.freeze(publicKeys(original.tags));
  this.set({event:original,publicKeys:keys,privateKeys:reuse?privateKeys:[],keys:reuse?Object.freeze([...new Set([...keys,...privateKeys])]):keys,privateTags:reuse?privateItems:undefined,privateStatus:!original.content?'absent':reuse?'ready':sameCipher?this.state.privateStatus:this.attempted.has(this.cipherKey(event.content))?'failed':'pending',scheme:sameCipher?this.state.scheme:undefined,source,error:undefined});this.armExpiry();
 }
 private armExpiry(){clearTimeout(this.expiry);const event=this.state.event;if(!event)return;const values=event.tags.filter(t=>t[0]==='expiration'&&/^\d+$/.test(t[1])).map(t=>Number(t[1])*1000-Date.now()+1).filter(ms=>Number.isFinite(ms)&&ms>0);if(!values.length)return;this.expiry=setTimeout(()=>{if(this.state.event&&isExpired(this.state.event)){this.cryptoJob?.job.abort();this.set({event:undefined,publicKeys:[],privateKeys:[],keys:[],privateTags:undefined,privateStatus:'pending',coverage:'none',fetch:'error',error:'expired'});}else this.armExpiry();},Math.min(...values,2147483647));this.expiry.unref?.();}
 refresh=():Promise<void>=>{
  if(this.writeToken)return Promise.resolve();if(this.loading)return this.loading;if(!this.state.owner||this.ended||this.paused||!this.enabled)return Promise.resolve();clearTimeout(this.timer);
  const owner=this.state.owner,epoch=this.epoch,job=new AbortController();this.job=job;this.set({fetch:'loading',error:undefined});
  const work=(async()=>{await this.hydration;if(!this.current(epoch,owner)||job.signal.aborted)return;clearTimeout(this.timer);const started=Date.now();try{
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
   if(event&&held)await this.persist(held,owner,()=>this.current(epoch,owner));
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
   this.remember(event.content,privateTags(plaintext));this.adopt(this.state.event!,'network');const original=this.state.event!;await this.persist(original,owner,()=>!this.ended&&!this.paused&&session===this.sessionEpoch&&owner===this.state.owner&&this.state.event?.id===original.id);
  }catch(error){if(!this.ended&&!this.paused&&session===this.sessionEpoch&&owner===this.state.owner&&!job.signal.aborted&&this.state.event?.content===event.content)this.set({privateStatus:error instanceof MuteDataError?error.code:error instanceof SignerCryptoError&&['unsupported','rejected','timeout'].includes(error.code)?error.code as PrivateStatus:'failed'});}
  finally{if(this.cryptoJob?.job===job)this.cryptoJob=undefined;this.autoDecrypt();}
  })();this.cryptoJob={job,promise:work};return work;
 };
 enableAutomatic=()=>{this.automatic=true;this.autoDecrypt();};
 private cipherKey(content=this.state.event?.content??''){return muteCipherHash(content);}
 private autoDecrypt(){
  if(this.restoring||this.writeToken||!this.automatic||this.paused||this.ended||!this.enabled||!this.state.owner||!this.state.event?.content||this.state.privateStatus!=='pending'||this.cryptoJob||this.approval)return;
  const key=this.cipherKey();if(this.attempted.has(key))return;if(this.attempted.size>=16){this.set({privateStatus:'failed'});return;}
  this.attempted.add(key);const owner=this.state.owner,session=this.sessionEpoch;
  queueMicrotask(()=>{if(!this.restoring&&!this.writeToken&&!this.paused&&!this.ended&&session===this.sessionEpoch&&owner===this.state.owner&&key===this.cipherKey())void this.decrypt();});
 }
 display=(key:string,viewer:string|null=this.state.owner??null):'show'|'muted'=>{
  if(!viewer||viewer!==this.state.owner)return 'show';return this.check(key).muted===true?'muted':'show';
 };
 /** false only when observed coverage and both domains are known; otherwise unknown. */
 check=(key:string):{muted:true;origin:'public'|'private'|'mixed'}|{muted:false}|{muted:undefined}=>{
  const s=this.state;if(s.event&&isExpired(s.event))return {muted:undefined};const pub=s.publicKeys.includes(key),priv=s.privateKeys.includes(key);
  if(pub||priv)return {muted:true,origin:pub&&priv?'mixed':pub?'public':'private'};
  return s.coverage==='complete'&&(s.fetch==='missing'||!!s.event&&['absent','ready'].includes(s.privateStatus))?{muted:false}:{muted:undefined};
 };
 /** Write lease pauses background reads, not display or receipt retention. */
 acquireUpdate=(owner:string)=>{
  if(this.ended||this.paused||owner!==this.state.owner||this.writeToken)throw Error('ミュート設定の処理中です。終了後に再試行してください。');
  this.cancel(false);const token=Symbol();this.writeToken=token;
  return ()=>{if(this.writeToken===token){this.writeToken=undefined;this.autoDecrypt();}};
 };
 cryptoIdle=()=>this.approval?.then(()=>{},()=>{})??Promise.resolve();
 latest=async(owner:string,signal:AbortSignal)=>{
  let remote:Note|undefined;try{const result=await this.query(owner,10000,signal,8000);signal.throwIfAborted();if(result.event){remote=await validMute(result.event,owner,10000);if(!remote)throw Error('取得したミュート原本が不正です。');}}
  catch(error){signal.throwIfAborted();if(!this.state.event||this.state.event.kind!==10000)throw error;}
  const held=await validMute(this.state.owner===owner?this.state.event:undefined,owner,10000);signal.throwIfAborted();
  const latest=remote?latestEvent(held,remote,owner,10000):held;if(!latest)throw Error('更新できるkind:10000の原本がありません。旧形式のみの場合も解除できません。');return latest;
 };
 /** Creation requires a complete, valid absence result; never fabricate a signed base. */
 latestOrMissing=async(owner:string,signal:AbortSignal):Promise<Note|undefined>=>{
  const result=await this.query(owner,10000,signal,8000);signal.throwIfAborted();
  if(result.event||this.state.event?.kind===10000)return this.latest(owner,signal);
  if(!result.complete||result.responded<1||result.invalidOnly||this.state.event)throw Error('ミュートリストが存在しないことを確認できません。');
  const legacy=await this.query(owner,30000,signal,8000);signal.throwIfAborted();if(legacy.event||legacy.invalidOnly||!legacy.complete||legacy.responded<1)throw Error('旧形式のミュートリストを安全に確認できません。');
  return undefined;
 };
 tagsFor=async(event:Note,provider:Extension,signal:AbortSignal):Promise<string[][]>=>{
  signal.throwIfAborted();if(!await validMute(event,event.pubkey,10000))throw Error('ミュート原本が不正です。');
  if(!event.content)return [];const cached=this.decrypted.get(this.cipherKey(event.content));if(cached)return structuredClone(cached.tags) as string[][];
  if(this.state.event?.id===event.id&&this.state.privateStatus==='ready'&&this.state.privateTags)return structuredClone(this.state.privateTags) as string[][];
  if(this.approval)throw Error('前の復号承認を終了してから再試行してください。');const scheme=cipherScheme(event.content),api=provider[scheme];if(!api?.decrypt)throw Error('非公開ミュートを復号できないため解除できません。');
  const operation=Promise.resolve().then(()=>api.decrypt!(event.pubkey,event.content));this.approval=operation;const release=()=>{if(this.approval===operation)this.approval=undefined;};void operation.then(release,release);
  const plain=await signerCryptoCall(provider,()=>operation,signal);signal.throwIfAborted();return privateTags(plain);
 };
 private async persist(event:Note,owner:string,current:()=>boolean){
  const cached=event.kind===10000&&event.content?this.decrypted.get(this.cipherKey(event.content)):undefined;
  const value:MuteCache={version:1,owner,event:structuredClone(event),savedAt:Date.now(),...(cached?{decrypted:decryptedMuteCache(event,cached.tags)}:{})},write=this.writes.then(()=>this.storage.write(value));this.writes=write.catch(()=>{});
  try{await write;if(current())this.set({storageError:false});return true;}catch{if(current())this.set({storageError:true});return false;}
 }
 acceptPublished=async(event:Note,owner:string,tags:readonly (readonly string[])[])=>{
  const epoch=this.epoch;if(this.state.owner!==owner||!await validMute(event,owner,10000)||!this.current(epoch,owner))return false;
  const held=await validMute(this.state.event,owner,10000);if(!this.current(epoch,owner)||held&&latestEvent(held,event,owner,10000)?.id!==event.id)return false;
  if(event.content)this.remember(event.content,tags);
  this.adopt(event,'network');this.set({fetch:'current',error:undefined});await this.persist(event,owner,()=>this.current(epoch,owner));return this.current(epoch,owner)&&this.state.event?.id===event.id;
 };
 suspend=()=>{const status=this.state.privateStatus;if(this.state.event?.content&&['pending','ready','decrypting'].includes(status))this.attempted.delete(this.cipherKey());this.paused=true;this.cancel();this.decrypted.clear();clearTimeout(this.expiry);this.set({privateKeys:[],privateTags:undefined,keys:this.state.publicKeys,privateStatus:['ready','decrypting'].includes(status)?'pending':status,fetch:this.state.event?(this.state.event.kind===10000?'current':'legacy'):'idle'});};
 resume=()=>{if(!this.paused||this.ended)return;this.paused=false;this.armExpiry();if(this.state.owner)this.restore(this.state.owner,this.epoch);};
 dispose=()=>{this.suspend();this.ended=true;this.listeners.clear();this.storage.close();};
}
