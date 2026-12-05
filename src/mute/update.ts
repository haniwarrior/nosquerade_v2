import type {AccountController} from '../account/controller';
import {signerCall,signerCryptoCall,SignerCryptoError} from '../account/signer';
import type {Extension} from '../account/nip07';
import type {Publish} from '../nostr/publish';
import type {Note} from '../timeline/store';
import {validPublicKey} from '../profile/nip05';
import {validMute,privateTags,cipherScheme,MUTE_LIMITS} from './data';
import type {MuteStore} from './store';
export interface MuteUpdateState {phase:'idle'|'fetching'|'decrypting'|'encrypting'|'checking'|'signing'|'publishing'|'saved'|'error';target?:string;error?:string;notice?:string}
interface Retry {owner:string;target:string;add:boolean;base?:Note;signed:Note;tags:string[][]}
/** Updates p tags while preserving every other item; latest whole original is the transaction boundary. */
export class MuteUpdateController{
 private state:MuteUpdateState={phase:'idle'};private listeners=new Set<()=>void>();private job?:AbortController;private epoch=0;private ended=false;private fingerprint:string;private off:()=>void;private retry?:Retry;private pending=new Set<Promise<unknown>>();
 constructor(private account:AccountController,private store:MuteStore,private publish:Publish){this.fingerprint=this.context();this.off=account.subscribe(()=>{const next=this.context();if(next!==this.fingerprint){this.fingerprint=next;this.cancel();this.retry=undefined;}});}
 private context(){const s=this.account.getSnapshot();return JSON.stringify([s.pubkey,s.method,s.relaysReady,s.relays.map(r=>[r.url,r.read,r.write]).sort()]);}
 subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};};getSnapshot=()=>this.state;
 private set(value:MuteUpdateState){this.state=value;this.listeners.forEach(fn=>fn());}
 busy=()=>!['idle','saved','error'].includes(this.state.phase);
 cancel=()=>{this.epoch++;this.job?.abort();this.job=undefined;this.retry=undefined;this.set({phase:'idle'});};
 private current(epoch:number,owner:string,provider:Extension,signal:AbortSignal){return !this.ended&&!signal.aborted&&epoch===this.epoch&&this.account.getSnapshot().pubkey===owner&&this.account.getSigner()===provider;}
 private track<T>(call:()=>Promise<T>){const promise=Promise.resolve().then(call);this.pending.add(promise);void promise.then(()=>this.pending.delete(promise),()=>this.pending.delete(promise));return promise;}
 remove=(target:string)=>this.update(target,false);
 addPrivate=(target:string)=>this.update(target,true);
 private update=async(target:string,add:boolean)=>{
  if(this.ended||this.busy()||this.pending.size||!validPublicKey(target))return false;const a=this.account.getSnapshot(),owner=a.pubkey,provider=this.account.getSigner();
  if(!owner||add&&owner===target||!provider?.signEvent){this.set({phase:'error',target,error:'ログインと署名機能を確認してください。'});return false;}
  const epoch=++this.epoch,job=new AbortController();this.job=job;const signal=job.signal;let releaseAccount:(()=>void)|undefined,releaseStore:(()=>void)|undefined;
  const check=()=>{if(!this.current(epoch,owner,provider,signal))throw new DOMException('Aborted','AbortError');};
  const identity=async()=>{if(await signerCall(provider,()=>provider.getPublicKey(),signal)!==owner)throw Error('署名アカウントが変更されました。');check();};
  try{
   this.set({phase:'fetching',target});releaseAccount=this.account.acquireFollowWrite(owner);releaseStore=this.store.acquireUpdate(owner);await this.store.ready();check();
   const urls=a.relays.filter(r=>r.write).map(r=>r.url);if(!urls.length)throw Error('write有効リレーがありません。');await identity();
   const latest=()=>add?this.store.latestOrMissing(owner,signal):this.store.latest(owner,signal);let base=await latest();check();let cached=this.retry?.owner===owner&&this.retry.target===target&&this.retry.add===add?this.retry:undefined;
   if(cached&&base?.id!==cached.base?.id&&base?.id!==cached.signed.id){this.retry=undefined;throw Error('ミュートリストに新しい版があります。再取得して確認してください。');}
   if(cached&&base?.id===cached.signed.id){if(!await this.store.acceptPublished(cached.signed,owner,cached.tags))throw Error('より新しいミュート設定があります。');check();this.retry=undefined;this.set({phase:'saved',target,notice:this.store.getSnapshot().storageError?(add?'ミュートは受理済みですが端末へ保存できませんでした。':'解除は受理済みですが端末へ保存できませんでした。'):undefined});return true;}
   let signed=cached?.signed,remaining=cached?.tags;
   if(!signed){
    this.set({phase:'decrypting',target});const tags=base?await this.store.tagsFor(base,provider,signal):[];check();
    const publicTags=add?[...(base?.tags??[]) ]:(base?.tags??[]).filter(t=>!(t[0]==='p'&&t[1]===target)),already=[...publicTags,...tags].some(t=>t[0]==='p'&&t[1]===target),privateResult=add?(already?tags:[...tags,['p',target]]):tags.filter(t=>!(t[0]==='p'&&t[1]===target));let content=base?.content??'';
    if(tags.length!==privateResult.length){this.set({phase:'encrypting',target});if(!provider.nip44?.encrypt)throw Error('NIP-44暗号化に対応していないため解除できません。');const plain=JSON.stringify(privateResult);privateTags(plain);content=await signerCryptoCall(provider,()=>this.track(()=>provider.nip44!.encrypt!(owner,plain)),signal);check();if(cipherScheme(content)!=='nip44'||content===base?.content)throw Error('非公開データの暗号化結果を確認できません。');}
    remaining=privateResult;
    this.set({phase:'checking',target});const fresh=await latest();check();if(fresh?.id!==base?.id)throw Error('署名前にミュートリストが変更されました。再度確認してください。');
    if(publicTags.length===(base?.tags.length??0)&&tags.length===privateResult.length){if(!await this.store.acceptPublished(base!,owner,remaining))throw Error('新しいミュート設定があります。');check();this.set({phase:'saved',target});return true;}
    const now=Math.floor(Date.now()/1000),created_at=Math.max(now,(base?.created_at??0)+1);if(created_at>now+600)throw Error('ミュートリストの時刻を確認してください。');
    const template={kind:10000,created_at,content,tags:publicTags};if(new TextEncoder().encode(JSON.stringify(template)).length>MUTE_LIMITS.bytes-1024)throw Error('ミュートリストが送信上限を超えています。');
    await identity();this.set({phase:'signing',target});const value=await signerCall(provider,()=>this.track(()=>provider.signEvent!(structuredClone(template))),signal) as Note;check();
    if(!await validMute(value,owner,10000)||value.created_at!==created_at||value.content!==content||JSON.stringify(value.tags)!==JSON.stringify(publicTags))throw Error('署名結果が要求したミュートリストと一致しません。');check();
    signed=structuredClone(value);this.retry={owner,target,add,base:base?structuredClone(base):undefined,signed,tags:structuredClone(remaining)};
   }
   await identity();this.set({phase:'checking',target});const fresh=await latest();check();
   if(fresh?.id!==base?.id&&fresh?.id!==signed.id){this.retry=undefined;throw Error('署名中にミュートリストが更新されました。古いイベントは送信しません。');}
   this.set({phase:'publishing',target});const result=await this.publish(signed,urls,signal);check();if(!result.accepted)throw Error('受理を確認できませんでした。同じイベントIDで再試行できます。');
   if(!await this.store.acceptPublished(signed,owner,remaining!))throw Error('公開は受理されましたが、より新しいミュート設定があります。');check();this.retry=undefined;
   this.set({phase:'saved',target,notice:this.store.getSnapshot().storageError?(add?'ミュートは受理されましたが端末へ保存できませんでした。':'解除は受理されましたが端末へ保存できませんでした。'):undefined});return true;
  }catch(error){if(!this.ended&&!signal.aborted&&epoch===this.epoch&&this.account.getSnapshot().pubkey===owner)this.set({phase:'error',target,error:add?(error instanceof Error?error.message.replace(/解除/g,'追加'):'非公開ミュートに失敗しました。'):error instanceof SignerCryptoError?(error.code==='unsupported'?'暗号化・復号機能に対応していないため解除できません。':error.code==='rejected'?'承認が拒否されました。ミュートは解除していません。':error.code==='timeout'?'承認がタイムアウトしました。前の要求を終了してから再試行してください。':'暗号化・復号に失敗しました。'):error instanceof Error?error.message:'ミュート解除に失敗しました。'});return false;}
  finally{const release=()=>{releaseStore?.();releaseAccount?.();};if(this.pending.size)void Promise.allSettled([...this.pending,this.store.cryptoIdle()]).then(release);else void this.store.cryptoIdle().then(release);if(this.job===job)this.job=undefined;}
 };
 dispose=()=>{this.ended=true;this.cancel();this.retry=undefined;this.off();this.listeners.clear();};
}
