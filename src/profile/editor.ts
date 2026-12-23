import {isExpired} from 'rx-nostr';
import type {AccountController} from '../account/controller';
import {signerCall,type UnsignedEvent} from '../account/signer';
import type {Note} from '../timeline/store';
import type {Publish} from '../nostr/publish';
import {verifiedEvent} from '../nostr/validation';
import {MAX_EVENT_BYTES} from '../nostr/config';
import type {ProfileFetch} from './query';
import {latestEvent} from '../account/events';
import {mergeProfile,profileDraft,type ProfileDraft,type ProfileField} from './editing';
import {prepareImage} from '../upload/image';
import {blossomUploader,type UploadMedia} from '../upload/blossom';
import type {ImageSettings} from '../upload/settings';
export interface ProfileEditPorts {query:(key:string,signal:AbortSignal)=>Promise<ProfileFetch>;peek:(key:string)=>Note|undefined;accept:(event:Note)=>Promise<boolean>;publish:Publish;settings:()=>ImageSettings;prepare?:typeof prepareImage;upload?:UploadMedia}
export interface ProfileEditState {phase:'loading'|'ready'|'saving'|'uploading'|'error'|'saved'|'invalid';draft:ProfileDraft;loaded:boolean;missing:boolean;pending:boolean;error?:string}
/** Page-scoped draft; network context changes cancel and erase it. Signed retries never rebuild. */
export class ProfileEditorController{
 private state:ProfileEditState={phase:'loading',draft:profileDraft(),loaded:false,missing:false,pending:false};private listeners=new Set<()=>void>();private job?:AbortController;private base?:Note;private retry?:Note;private ended=false;private epoch=0;private stop:()=>void;private context:string;private signing=false;private deferredRelease?:()=>void;
 constructor(readonly owner:string,private account:AccountController,private ports:ProfileEditPorts){this.context=this.identity();this.stop=account.subscribe(()=>{if(this.identity()!==this.context){this.epoch++;this.job?.abort();this.retry=undefined;this.base=undefined;this.set({phase:'invalid',draft:profileDraft(),loaded:false,missing:false,pending:false,error:'アカウントまたはリレー設定が変更されました。戻って再度開いてください。'});}});}
 private identity(){const s=this.account.getSnapshot();return JSON.stringify([s.pubkey,s.method,s.relaysReady,s.relays.map(r=>[r.url,r.read,r.write]).sort()]);}
 getSnapshot=()=>this.state;subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};};
 private set(patch:Partial<ProfileEditState>){this.state={...this.state,...patch};this.listeners.forEach(fn=>fn());}
 private current(epoch:number,signal:AbortSignal){return !this.ended&&!signal.aborted&&epoch===this.epoch&&this.account.getSnapshot().pubkey===this.owner&&this.identity()===this.context;}
 private async fetch(signal:AbortSignal){const result=await this.ports.query(this.owner,signal);signal.throwIfAborted();if(!result.complete&&!result.event)throw Error('プロフィールの原本または未登録を確認できません。既存情報を守るため保存できません。');if(result.event){if(result.event.kind!==0||result.event.pubkey!==this.owner||isExpired(result.event)||!await verifiedEvent(result.event))throw Error('プロフィールの署名・ID・期限を検証できません。');profileDraft(result.event);}return result.event;}
 load=async()=>{if(this.ended||this.account.getSnapshot().pubkey!==this.owner)return;const job=new AbortController(),epoch=this.epoch;this.job?.abort();this.job=job;this.retry=undefined;this.set({phase:'loading',loaded:false,pending:false,error:undefined});
  try{const cached=this.ports.peek(this.owner);if(cached)this.set({draft:profileDraft(cached)});const remote=await this.fetch(job.signal);if(!this.current(epoch,job.signal))return;if(cached&&(!remote||latestEvent(cached,remote,this.owner,0)?.id!==remote.id))throw Error('保持済みより古いプロフィールしか確認できません。上書きを防ぐため編集を停止しました。');this.base=remote;this.set({phase:'ready',draft:profileDraft(remote),loaded:true,missing:!remote});}
  catch(error){if(this.current(epoch,job.signal))this.set({phase:'error',error:error instanceof Error?error.message:'プロフィールを取得できません。'});}
 };
 change=(key:ProfileField,value:string)=>{if(this.state.loaded&&!this.retry&&!this.signing&&['ready','error'].includes(this.state.phase))this.set({draft:{...this.state.draft,[key]:value},error:undefined});};
 private async sign(base:UnsignedEvent,signal:AbortSignal){const provider=this.account.getSigner();if(!provider?.signEvent||this.signing)throw Error('前の署名要求の完了を待ってください。');const before=await signerCall(provider,()=>provider.getPublicKey(),signal);signal.throwIfAborted();if(before!==this.owner||provider!==this.account.getSigner())throw Error('署名アカウントが変更されました。');
  this.signing=true;const promise=Promise.resolve().then(()=>provider.signEvent!(structuredClone(base)));void promise.then(()=>this.releaseSigning(),()=>this.releaseSigning());const signed=await signerCall(provider,()=>promise,signal) as Note;signal.throwIfAborted();
  if(signed.pubkey!==this.owner||signed.kind!==base.kind||signed.content!==base.content||signed.created_at!==base.created_at||JSON.stringify(signed.tags)!==JSON.stringify(base.tags)||isExpired(signed)||!await verifiedEvent(signed))throw Error('署名結果がプロフィールの要求内容と一致しません。');const after=await signerCall(provider,()=>provider.getPublicKey(),signal);signal.throwIfAborted();if(after!==this.owner||provider!==this.account.getSigner())throw Error('署名中にアカウントが変更されました。');return structuredClone(signed);
 }
 private releaseSigning(){this.signing=false;this.deferredRelease?.();this.deferredRelease=undefined;}
 private release(lock:()=>void){if(this.signing)this.deferredRelease=lock;else lock();}
 save=async()=>{if(this.ended||!this.state.loaded||this.signing||!['ready','error'].includes(this.state.phase))return;const job=new AbortController(),epoch=this.epoch;this.job=job;let lock:(()=>void)|undefined;this.set({phase:'saving',error:undefined});
  try{lock=this.account.acquireFollowWrite(this.owner);const urls=this.account.getSnapshot().relays.filter(r=>r.write).map(r=>r.url);if(!urls.length)throw Error('write有効リレーがありません。');let signed=this.retry;
   if(!signed){const latest=await this.fetch(job.signal);if(!this.current(epoch,job.signal))return;const cached=this.ports.peek(this.owner);for(const held of [this.base,cached])if(held&&(!latest||latestEvent(held,latest,this.owner,0)?.id!==latest.id))throw Error('最新プロフィールの原本を確認できません。保存を停止しました。');const payload=mergeProfile(this.base,latest,this.state.draft),created_at=Math.max(Math.floor(Date.now()/1000),(latest?.created_at??0)+1);const template={kind:0,created_at,...payload};if(new TextEncoder().encode(JSON.stringify(template)).length>MAX_EVENT_BYTES-1024)throw Error('プロフィールが送信サイズ上限を超えています。');signed=await this.sign(template,job.signal);if(!this.current(epoch,job.signal))return;this.retry=signed;this.set({pending:true});}
   const provider=this.account.getSigner();if(!provider||await signerCall(provider,()=>provider.getPublicKey(),job.signal)!==this.owner||provider!==this.account.getSigner())throw Error('署名アカウントが変更されました。');if(!this.current(epoch,job.signal))return;
   const result=await this.ports.publish(signed,urls,job.signal);if(!this.current(epoch,job.signal))return;if(!result.accepted)throw Error('受理を確認できませんでした。届いている可能性があります。同じIDで再試行してください。');
   const accepted=await this.ports.accept(signed);if(!this.current(epoch,job.signal))return;if(!accepted)throw Error('公開は受理されましたが、より新しいプロフィールがあります。戻って確認してください。');this.retry=undefined;this.set({phase:'saved',pending:false});
  }catch(error){if(this.current(epoch,job.signal))this.set({phase:'error',error:error instanceof Error?error.message:'保存できませんでした。'});}finally{if(lock)this.release(lock);}
 };
 upload=async(file?:File)=>{if(!file||this.ended||!this.state.loaded||this.retry||this.signing||!['ready','error'].includes(this.state.phase))return;const job=new AbortController(),epoch=this.epoch;this.job=job;let lock:(()=>void)|undefined;this.set({phase:'uploading',error:undefined});
  try{lock=this.account.acquireFollowWrite(this.owner);const settings={...this.ports.settings()},blob=await (this.ports.prepare??prepareImage)(file,settings.quality,job.signal),image=await (this.ports.upload??blossomUploader())(blob,settings.server,this.owner,(base,signal)=>this.sign(base,signal),job.signal);if(this.current(epoch,job.signal))this.set({phase:'ready',draft:{...this.state.draft,picture:image.url}});}
  catch(error){if(this.current(epoch,job.signal))this.set({phase:'error',error:error instanceof Error?error.message:'画像をアップロードできませんでした。'});}finally{if(lock)this.release(lock);}
 };
 dispose=()=>{this.ended=true;this.epoch++;this.job?.abort();this.stop();this.retry=undefined;this.base=undefined;this.state={...this.state,draft:profileDraft()};this.listeners.clear();};
}
