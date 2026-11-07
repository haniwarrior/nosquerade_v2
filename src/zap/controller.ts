import type {AccountController} from '../account/controller';
import type {Preferences} from '../account/preferences';
import {validKey} from '../account/preferences';
import {signerCall} from '../account/signer';
import {verifiedEvent} from '../nostr/validation';
import {isExpired} from 'rx-nostr';
import type {Note} from '../timeline/store';
import type {ProfileReference} from '../post/body';
import type {ProfileFetch} from '../profile/query';
import {profileInfo,type ProfileInfo} from '../profile/data';
import {shortNpub} from '../post/body';
import {zapRecipient,zapEndpoint,type ZapInfo,type ZapResult} from './data';
import {DEFAULT_ZAP,zapSettings,type ZapSettings,sats} from './settings';
import {millisats,receiptRelays,zapRequest,invoiceRequest,type Invoice} from './payment';
export interface ZapPorts {
 peek?:(key:string)=>ProfileInfo|undefined;
 preferences:Pick<Preferences,'zap'|'saveZap'|'zapHistory'|'saveZapHistory'>;
 profile:(ref:ProfileReference,signal:AbortSignal)=>Promise<ProfileFetch>;
 confirm:(key:string,endpoint:string,signal:AbortSignal)=>Promise<ZapResult>;
 invoice?:typeof invoiceRequest;
}
export interface ZapRecord {owner:string;target:string;kind:number;recipient:string;request:Note;amount:number;endpoint:string;nostrPubkey:string;relays:string[];createdAt:number;deadline:number;invoice?:Invoice;state:'request-signed'|'invoice-issued'|'wallet-requested'|'copied'}
export interface ZapState {owner?:string;settings?:ZapSettings;settingsError?:string;phase:'idle'|'amount'|'warning'|'preparing'|'signing'|'callback'|'ready'|'error';amount:string;recipientName?:string;error?:string;invoice?:Invoice;record?:ZapRecord;notice?:string}
export class ZapController {
 private state:ZapState={phase:'idle',amount:'21'};private listeners=new Set<()=>void>();private context='';private off:()=>void;private job?:AbortController;private target?:Note;private expected?:ZapInfo;private ended=false;private signing=false;private releaseLater?:()=>void;
 constructor(private account:AccountController,private ports:ZapPorts){this.sync();this.off=account.subscribe(this.sync);}
 subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>this.listeners.delete(fn);};getSnapshot=()=>this.state;
 private set(value:Partial<ZapState>){this.state={...this.state,...value};this.listeners.forEach(fn=>fn());}
 private identity(){const a=this.account.getSnapshot();return JSON.stringify([a.pubkey,a.method,a.relaysReady,a.relays.filter(r=>r.read).map(r=>r.url).sort()]);}
 private sync=()=>{const key=this.identity();if(key===this.context)return;this.context=key;this.job?.abort();this.target=undefined;this.expected=undefined;const owner=this.account.getSnapshot().pubkey;const settings=owner?this.ports.preferences.zap(owner):{...DEFAULT_ZAP};if(owner)this.pruneHistory(owner);this.state={owner,settings,phase:'idle',amount:String(settings?.defaultSats??21),settingsError:settings?undefined:'保存済みZap設定が不正です。設定を保存し直してください。'};this.listeners.forEach(fn=>fn());};
 saveSettings=(value:ZapSettings)=>{const owner=this.state.owner;if(!owner||this.state.phase!=='idle')return;try{if(!zapSettings(value))throw Error('正の整数（上限100,000,000 sats）を指定してください。');this.ports.preferences.saveZap(owner,value);this.set({settings:{...value},settingsError:undefined});}catch(e){this.set({settingsError:message(e)});}};
 /** Capture a complete immutable target and expected endpoint at the original user gesture. */
 start=(note:Note,info:ZapInfo,custom=false)=>{
  if(this.ended||this.state.phase!=='idle'||this.signing)return false;
  const a=this.account.getSnapshot();if(!a.pubkey||a.busy||a.relaysReady===false||a.followWriting)return false;
  this.target=structuredClone(note);this.expected=structuredClone(info);const settings=this.state.settings;
  const recipient=zapRecipient(note),profile=recipient&&this.ports.peek?.(recipient.pubkey);
  this.set({recipientName:profile?.displayName??profile?.name??profile?.label??(recipient?shortNpub(recipient.pubkey):'不明'),amount:String(settings?.defaultSats??''),invoice:undefined,record:undefined,error:undefined,notice:undefined});
  if(!settings){this.set({phase:'error',error:'保存済みZap設定が不正です。設定を保存し直してください。'});return true;}
  this.set({phase:'amount'});if(!custom)this.submit();return true;
 };
 changeAmount=(value:string)=>{if(this.state.phase==='amount')this.set({amount:value,error:undefined});};
 submit=()=>{if(this.state.phase!=='amount')return;const n=sats(this.state.amount),settings=this.state.settings;if(n===undefined||!settings){this.set({error:'正の整数（上限100,000,000 sats）を入力してください。'});return;}
  if(n>settings.warningSats){this.set({phase:'warning'});return;}void this.execute(n);
 };
 continue=()=>{if(this.state.phase!=='warning')return;const n=sats(this.state.amount);if(n!==undefined)void this.execute(n);};
 private async execute(value:number){
  const owner=this.state.owner,target=this.target,expected=this.expected;if(!owner||!target||!expected)return;
  const job=new AbortController();this.job=job;const signal=job.signal,context=this.context;let lock:(()=>void)|undefined;
  const current=()=>!this.ended&&!signal.aborted&&context===this.context&&this.state.owner===owner;
  this.set({phase:'preparing',error:undefined});
  try{
   lock=this.account.acquireFollowWrite(owner);
   if(!await verifiedEvent(target)||isExpired(target))throw Error('Zap対象の投稿が無効・期限切れです。');
   const recipient=zapRecipient(target);if(!recipient)throw Error('Zap受取先を確定できません。');
   const response=await this.ports.profile(recipient,signal);signal.throwIfAborted();
   const event=response.event;if(!response.complete||!event||event.kind!==0||event.pubkey!==recipient.pubkey||isExpired(event)||!await verifiedEvent(event))throw Error('受取人の最新プロフィールを安全に確認できません。');
   const info=profileInfo(event),endpoint=info&&zapEndpoint(info);if(!endpoint||endpoint!==expected.endpoint)throw Error('Lightning受取先が変更されています。投稿を再表示して確認してください。');
   const result=await this.ports.confirm(recipient.pubkey,endpoint,signal);signal.throwIfAborted();if(result.state!=='supported')throw Error('現在のNIP-57対応を確認できません。');
   const fresh=result.info;if(fresh.endpoint!==expected.endpoint||fresh.callback!==expected.callback||fresh.nostrPubkey!==expected.nostrPubkey)throw Error('LNURL受取先情報が変更されています。再確認してください。');
   const amount=millisats(value,fresh),relays=receiptRelays(this.account.getSnapshot().relays.filter(r=>r.read).map(r=>r.url)),base=zapRequest(target,recipient.pubkey,amount,fresh,relays);
   const provider=this.account.getSigner();if(!provider?.signEvent||this.signing)throw Error('署名機能の準備ができていません。');
   if(await signerCall(provider,()=>provider.getPublicKey(),signal)!==owner||provider!==this.account.getSigner()||!current())throw Error('アカウントが変更されました。');
   this.set({phase:'signing'});this.signing=true;const pending=Promise.resolve().then(()=>provider.signEvent!(structuredClone(base)));void pending.then(()=>this.finishSigning(),()=>this.finishSigning());
   const signed=await signerCall(provider,()=>pending,signal) as Note;signal.throwIfAborted();
   if(signed?.pubkey!==owner||signed.kind!==base.kind||signed.created_at!==base.created_at||signed.content!==''||JSON.stringify(signed.tags)!==JSON.stringify(base.tags)||isExpired(signed)||!await verifiedEvent(signed))throw Error('Zap署名結果が要求内容と一致しません。');
   if(await signerCall(provider,()=>provider.getPublicKey(),signal)!==owner||provider!==this.account.getSigner()||!current())throw Error('署名アカウントが変更されました。');
   const record:ZapRecord={owner,target:target.id,kind:target.kind,recipient:recipient.pubkey,request:structuredClone(signed),amount,endpoint,nostrPubkey:fresh.nostrPubkey,relays,createdAt:Date.now(),deadline:Date.now()+7*86400000,state:'request-signed'};
   // Save before the irreversible callback. Storage failure prevents issuing an untracked invoice.
   this.saveRecord(record);this.set({phase:'callback',record});
   const invoice=await (this.ports.invoice??invoiceRequest)(fresh,signed,amount,signal);if(!current())return;
   record.invoice=invoice;record.state='invoice-issued';record.deadline=Math.min(record.deadline,invoice.expiresAt*1000);this.saveRecord(record);
   this.set({phase:'ready',invoice,record});
  }catch(error){if(current())this.set({phase:'error',error:message(error)+(this.state.phase==='callback'?' 請求書が発行されている可能性があります。自動再試行はしません。':'')});}
  finally{if(lock){if(this.signing)this.releaseLater=lock;else lock();}}
 }
 private finishSigning(){this.signing=false;this.releaseLater?.();this.releaseLater=undefined;}
 private history(owner:string):ZapRecord[]{const raw=this.ports.preferences.zapHistory(owner),now=Date.now();return Array.isArray(raw)?raw.filter(r=>r&&r.owner===owner&&validKey(r.target)&&validKey(r.request?.id)&&Number.isFinite(r.createdAt)&&r.createdAt>=now-7*86400000&&r.createdAt<=now&&Number.isFinite(r.deadline)&&r.deadline>now&&r.deadline<=r.createdAt+7*86400000):[];}
 private pruneHistory(owner:string){try{const rows=this.history(owner).slice(0,50);this.ports.preferences.saveZapHistory(owner,rows);}catch{/* A later explicit callback will stop if its evidence cannot be saved. */}}
 private saveRecord(record:ZapRecord){const rows=this.history(record.owner).filter(r=>r.request.id!==record.request.id);rows.unshift(structuredClone(record));const kept:ZapRecord[]=[];let bytes=2;for(const r of rows.slice(0,50)){const size=new TextEncoder().encode(JSON.stringify(r)).length+1;if(bytes+size>262144)continue;kept.push(r);bytes+=size;}if(!kept.some(r=>r.request.id===record.request.id))throw Error('Zap記録の容量上限を超えています。');this.ports.preferences.saveZapHistory(record.owner,kept);}
 mark=(state:'wallet-requested'|'copied',pr:string)=>{if(this.state.phase!=='ready'||!this.state.record||this.state.invoice?.pr!==pr)return;const record={...this.state.record,state};try{this.saveRecord(record);this.set({record,notice:state==='copied'?'請求書をコピーしました。支払いは外部ウォレットで確認してください。':'支払い完了はまだ確認していません。外部ウォレットで最終確認してください。'});}catch{this.set({notice:'操作記録を保存できませんでした。支払い完了は確認していません。'});}};
 close=()=>{this.job?.abort();this.job=undefined;this.target=undefined;this.expected=undefined;this.set({phase:'idle',invoice:undefined,record:undefined,error:undefined,notice:undefined});};
 dispose=()=>{this.ended=true;this.close();this.off();this.listeners.clear();};
}
function message(error:unknown){return error instanceof Error?error.message:'Zap処理に失敗しました。';}
