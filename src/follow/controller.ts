import {signerCall} from '../account/signer';
import type {AccountController} from '../account/controller';import type {AccountQueryResult} from '../nostr/replaceable';import type {Publish} from '../nostr/publish';import {type Extension} from '../account/nip07';import {followKeys,latestEvent} from '../account/events';import type {Note} from '../timeline/store';import {validKey} from '../account/preferences';import {validFollow,sameFollows,followDifferences,followTemplate,wants,type FollowDifference} from './events';
export interface FollowActionState {confirming?:boolean;phase:'idle'|'login'|'fetching'|'confirm'|'signing'|'publishing'|'fetch-error'|'error';target?:string;wanted?:boolean;differences?:FollowDifference[];error?:string}
interface Ports {account:AccountController;query:(owner:string,signal:AbortSignal)=>Promise<AccountQueryResult>;provider:()=>Extension|undefined;publish:Publish}
export class FollowController{
 private state:FollowActionState={phase:'idle'};private listeners=new Set<()=>void>();private job?:AbortController;private epoch=0;private stop:()=>void;private signature='';private ended=false;
 private operation?:{owner:string;target:string;wanted:boolean;a:readonly string[];base?:Note};private retry?:{key:string;event:Note};
 private uiOwners=0;
 get externalUi(){return this.uiOwners>0;}
 acquireUi=()=>{this.uiOwners++;let active=true;return ()=>{if(active){active=false;this.uiOwners--;}};};
 readonly account:AccountController;
 constructor(private ports:Ports){this.account=ports.account;this.signature=this.context();this.stop=this.account.subscribe(()=>{const next=this.context();if(next!==this.signature){this.signature=next;this.retry=undefined;this.cancel();}});}
 private context(){const s=this.account.getSnapshot();return JSON.stringify([s.pubkey,s.method,s.relaysReady,s.relays.map(r=>[r.url,r.read,r.write]).sort()]);}
 getSnapshot=()=>this.state;subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};};
 private set(state:FollowActionState){this.state=state;this.listeners.forEach(fn=>fn());}
 cancel=()=>{this.epoch++;this.job?.abort();this.job=undefined;this.operation=undefined;this.set({phase:'idle'});};
 login=async()=>{this.cancel();await this.account.login();};
 start=async(target:string,wanted?:boolean)=>{
  if(this.ended||this.state.phase!=='idle'||!validKey(target))return;const s=this.account.getSnapshot();if(!s.pubkey){this.set({phase:'login',target});return;}if(s.pubkey===target)return;
  const op={owner:s.pubkey,target,wanted:wanted??!s.follow.keys.includes(target),a:[...s.follow.keys],base:undefined as Note|undefined};this.operation=op;
  const job=new AbortController();this.job=job;const signal=job.signal,epoch=++this.epoch;this.set({phase:'fetching',target,wanted:op.wanted});
  try{
   if(s.busy||s.relaysReady===false)throw Error('リレー設定の確認後に再試行してください。');
   const result=await this.ports.query(op.owner,signal);if(!this.current(epoch,op.owner))return;
   if(!result.event&&(!result.complete||result.responded<1)){this.set({phase:'fetch-error',target,wanted:op.wanted});return;}
   const remote=await validFollow(result.event,op.owner),local=await validFollow(this.account.getSnapshot().follow.event,op.owner);if(!this.current(epoch,op.owner))return;
   if((result.event||result.invalidOnly)&&!remote&&!local)throw Error('取得したフォローリストを検証できませんでした。');
   if(!remote&&!local&&op.a.length)throw Error('保持済みフォローリストの原本を確認できません。空のリストで上書きしません。');
   op.base=remote?latestEvent(local,remote,op.owner,3):local;
   await this.prepare(epoch);
  }catch(error){if(this.current(epoch,op.owner))this.set({phase:this.getSnapshot().phase==='fetching'?'fetch-error':'error',target,wanted:op.wanted,error:error instanceof Error?error.message:'フォローを更新できませんでした。'});}
 };
 retryOperation=()=>{if(!['fetch-error','error'].includes(this.state.phase))return;const {target,wanted}=this.state;if(!target)return;this.cancel();void this.start(target,wanted);};
 private current(epoch:number,owner:string){return !this.ended&&epoch===this.epoch&&!this.job?.signal.aborted&&this.account.getSnapshot().pubkey===owner;}
 private async prepare(epoch:number){const op=this.operation;if(!op||!this.current(epoch,op.owner))return;
  const local=await validFollow(this.account.getSnapshot().follow.event,op.owner);if(!this.current(epoch,op.owner))return;
  if(local)op.base=latestEvent(op.base,local,op.owner,3);
  const b=op.base?followKeys(op.base):[];
  if(!sameFollows(op.a,b)){this.set({phase:'confirm',target:op.target,wanted:op.wanted,differences:followDifferences(op.a,b,op.target,op.wanted)});return;}
  await this.commit(epoch);
 }
 continue=async()=>{if(this.state.phase!=='confirm'||this.state.confirming||!this.operation)return;const op=this.operation,epoch=this.epoch;this.set({...this.state,confirming:true});
  const latest=await validFollow(this.account.getSnapshot().follow.event,op.owner);if(!this.current(epoch,op.owner))return;
  if(latest&&latestEvent(op.base,latest,op.owner,3)?.id!==op.base?.id){op.base=latest;this.set({phase:'confirm',target:op.target,wanted:op.wanted,differences:followDifferences(op.a,followKeys(latest),op.target,op.wanted)});return;}
  await this.commit(epoch);
 };
 private async commit(epoch:number){const op=this.operation;if(!op||!this.current(epoch,op.owner))return;const signal=this.job!.signal;let release:(()=>void)|undefined,signaturePending=false,deferRelease=false;
  try{
   this.set({phase:'signing',target:op.target,wanted:op.wanted});
   if(op.base&&!await validFollow(op.base,op.owner))throw Error('基準のフォローリストの期限・検証を確認できません。再取得してください。');
   if(!this.current(epoch,op.owner))return;
   if(wants(op.base,op.target)===op.wanted){if(op.base){if(!await this.account.acceptFollowEvent(op.base,op.owner))throw Error('新しいフォローリストがあります。再取得してください。');}else if(!this.account.acceptMissingFollows(op.owner))throw Error('新しいフォローリストがあります。再取得してください。');if(this.current(epoch,op.owner))this.cancel();return;}
   const urls=this.account.getSnapshot().relays.filter(r=>r.write).map(r=>r.url);if(!urls.length)throw Error('write有効リレーがありません。');
   release=this.account.acquireFollowWrite(op.owner);
   const provider=this.ports.provider();if(!provider?.signEvent)throw Error('NIP-07の署名機能が見つかりません。');
   const before=await signerCall(provider,()=>provider.getPublicKey(),signal);if(before!==op.owner||this.ports.provider()!==provider)throw Error('拡張のアカウントが変更されました。ログインし直してください。');
   const newer=await validFollow(this.account.getSnapshot().follow.event,op.owner);if(newer&&latestEvent(op.base,newer,op.owner,3)?.id!==op.base?.id)throw Error('フォローリストが更新されました。再取得して確認してください。');
   const key=JSON.stringify([op.owner,op.target,op.wanted,op.base?.id]);let signed=this.retry?.key===key?this.retry.event:undefined;
   if(!signed){const template=followTemplate(op.base,op.target,op.wanted);
    signaturePending=true;const signing=Promise.resolve().then(()=>provider.signEvent!(structuredClone(template)));
    void signing.then(()=>{signaturePending=false;if(deferRelease)release?.();},()=>{signaturePending=false;if(deferRelease)release?.();});
    const value=await signerCall(provider,()=>signing,signal) as Note;
    if(!this.current(epoch,op.owner))return;
    if(!await validFollow(value,op.owner)||value.created_at!==template.created_at||value.content!==template.content||JSON.stringify(value.tags)!==JSON.stringify(template.tags))throw Error('署名結果が要求したフォローリストと一致しません。');
    signed=structuredClone(value);this.retry={key,event:signed};
   }
   const after=await signerCall(provider,()=>provider.getPublicKey(),signal);if(after!==op.owner||this.ports.provider()!==provider)throw Error('拡張のアカウントが変更されました。ログインし直してください。');if(!this.current(epoch,op.owner))return;
   const fresh=await validFollow(this.account.getSnapshot().follow.event,op.owner);if(fresh&&latestEvent(op.base,fresh,op.owner,3)?.id!==op.base?.id)throw Error('署名中にフォローリストが更新されました。再取得してください。');
   this.set({phase:'publishing',target:op.target,wanted:op.wanted});const result=await this.ports.publish(signed,urls,signal);if(!this.current(epoch,op.owner))return;
   if(!result.accepted)throw Error('writeリレーで受理を確認できませんでした。再取得して再試行できます。');
   if(!await this.account.acceptFollowEvent(signed,op.owner))throw Error('より新しいフォローリストがあります。再取得して確認してください。');
   this.retry=undefined;if(this.current(epoch,op.owner))this.cancel();
  }catch(error){if(this.current(epoch,op.owner))this.set({phase:'error',target:op.target,wanted:op.wanted,error:error instanceof Error?error.message:'フォローを更新できませんでした。'});}
  finally{if(signaturePending)deferRelease=true;else release?.();}
 }
 dispose=()=>{this.ended=true;this.cancel();this.stop();this.listeners.clear();};
}
