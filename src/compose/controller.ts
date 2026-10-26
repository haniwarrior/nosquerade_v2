import {isExpired} from 'rx-nostr';
import {resolveComposeTarget} from './resolve';
import {repostPayload,protectedEvent} from './repost';
import type {Lookup} from '../nostr/repository';
import {composePayload,type ComposeTarget} from './target';
import type {Preferences} from '../account/preferences';
import {DEFAULT_IMAGES,imageSettings,appendImageUrl,type ImageSettings} from '../upload/settings';
import {prepareImage} from '../upload/image';
import {prepareMedia} from '../upload/media';
import {bodyUrlOccurrences} from '../post/body';
import {blossomUploader,type UploadMedia,type AuthTemplate,type UploadedMedia} from '../upload/blossom';
import type {AccountController} from '../account/controller';
import {extensionCall,type Extension} from '../account/nip07';
import type {Note} from '../timeline/store';
import {verifiedEvent} from '../nostr/validation';
import type {Publish,PublishResult} from '../nostr/publish';
import {MAX_EVENT_BYTES} from '../nostr/config';
export interface DraftEvent {kind:1;created_at:number;tags:string[][];content:string}
export interface ComposerState {broadcast:boolean;reposting?:string;repostOrigin?:string;repostError?:string;target?:ComposeTarget;images:ImageSettings;uploading?:{current:number;total:number};uploadErrors?:readonly string[];owner?:string;draft:string;busy:boolean;error?:string;completed:number}
export class ComposerController{
 private state:ComposerState={broadcast:false,draft:'',busy:false,completed:0,images:{...DEFAULT_IMAGES}};private listeners=new Set<()=>void>();private job?:AbortController;private generation=0;private ended=false;private sending=false;private signing=false;
 private repostCache?:{owner:string;target:string;content:string;tags:string;event:Note};
 private cached?:{owner:string;content:string;tags:string;event:Note};private config='';private unsubscribe:()=>void;
 private uploadJob?:AbortController;private imageRunning=false;private attachments=new Map<string,UploadedMedia>();
 lastResult?:PublishResult;
 constructor(private account:Pick<AccountController,'getSnapshot'|'subscribe'>,private provider:()=>Extension|undefined,private publish:Publish,private imagePorts:{preferences?:Pick<Preferences,'images'|'saveImages'> & Partial<Pick<Preferences,'broadcast'|'saveBroadcast'>>;prepare?:typeof prepareImage;upload?:UploadMedia}={}){this.sync();this.unsubscribe=account.subscribe(()=>this.sync());}
 getSnapshot=()=>this.state;subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};};
 private update(value:Partial<ComposerState>){this.state={...this.state,...value};this.listeners.forEach(fn=>fn());}
 private urls=()=>this.account.getSnapshot().relays.filter(r=>r.write).map(r=>r.url).sort();
 private sync(){const owner=this.account.getSnapshot().pubkey,config=JSON.stringify([owner,this.urls()]);if(config===this.config)return;this.config=config;const changed=owner!==this.state.owner;if(changed){this.uploadJob?.abort();this.attachments.clear();}this.generation++;this.job?.abort();this.job=undefined;this.cached=undefined;this.repostCache=undefined;this.lastBroadcastResult=undefined;this.update({reposting:undefined,repostOrigin:undefined,repostError:undefined,owner,...(changed?{images:owner?this.imagePorts.preferences?.images(owner)??{...DEFAULT_IMAGES}:{...DEFAULT_IMAGES},uploading:undefined,uploadErrors:undefined}:{}),...(changed?{target:undefined,broadcast:owner?this.imagePorts.preferences?.broadcast?.(owner)??false:false}:{}),draft:changed?'':this.state.draft,busy:false,error:this.state.busy&&!changed?(this.sending?'設定が変更されました。投稿が届いている可能性があります。':'設定が変更されたため投稿を中止しました。'):undefined});}
 setDraft=(draft:string)=>{if(!this.state.busy&&!this.ended){if(draft!==this.state.draft)this.cached=undefined;const urls=new Set(bodyUrlOccurrences(draft));for(const url of this.attachments.keys())if(!urls.has(url))this.attachments.delete(url);this.update({draft,error:undefined});}};
 setTarget=(target?:ComposeTarget)=>{if(this.state.busy||this.ended)return;this.cached=undefined;this.update({target,error:undefined});};
 reportError=(error:string)=>this.update({error});
 send=async()=>{
  if(this.state.busy||this.state.uploading||this.ended)return;const owner=this.state.owner,draft=this.state.draft,payload=composePayload(draft,this.state.owner??'',this.state.target),content=payload.content,tags=[...payload.tags,...this.attachmentTags(draft)],urls=this.urls(),generation=this.generation;
  if(!owner){this.update({error:'投稿にはログインが必要です。'});return;}if(!draft.trim()){this.update({error:'本文を入力してください。'});return;}if(!urls.length){this.update({error:'write有効リレーがありません。'});return;}
  if(new TextEncoder().encode(JSON.stringify({content,tags})).length>MAX_EVENT_BYTES-1024){this.update({error:'本文が送信サイズの上限を超えています。'});return;}
  if(this.signing){this.update({error:'拡張側の署名要求への応答を待ってから再試行してください。'});return;}
  const controller=new AbortController();this.job=controller;const signal=controller.signal;this.sending=false;this.update({busy:true,error:undefined});
  const current=()=>!this.ended&&!signal.aborted&&generation===this.generation&&this.account.getSnapshot().pubkey===owner;
  try{
   const extension=this.provider();if(!extension||typeof extension.signEvent!=='function')throw Error('NIP-07の署名機能が見つかりません。');
   let signed=this.cached?.owner===owner&&this.cached.content===content&&this.cached.tags===JSON.stringify(tags)?this.cached.event:undefined;
   if(!signed){
    const base:DraftEvent={kind:1,created_at:Math.floor(Date.now()/1000),tags,content};
    const value=await extensionCall(()=>{this.signing=true;const promise=Promise.resolve().then(()=>extension.signEvent!(structuredClone(base)));void promise.then(()=>{this.signing=false;},()=>{this.signing=false;});return promise;},signal);
    if(!current())return;const event=value as Note;
    if(event?.pubkey!==owner||event.kind!==1||event.content!==content||event.created_at!==base.created_at||JSON.stringify(event.tags)!==JSON.stringify(base.tags)||!await verifiedEvent(event))throw Error('署名結果の公開鍵・本文・ID・署名が一致しません。');
    if(!current())return;signed={id:event.id,pubkey:event.pubkey,sig:event.sig,kind:1,content,tags:structuredClone(base.tags),created_at:base.created_at};this.cached={owner,content,tags:JSON.stringify(tags),event:signed};
   }
   const key=await extensionCall(()=>extension.getPublicKey(),signal);if(!current())return;if(key!==owner||this.provider()!==extension)throw Error('拡張のアカウントが変更されました。ログインし直してください。');
   this.sending=true;const result=await this.publish(signed,urls,signal);if(!current())return;this.lastResult=result;
   if(!result.accepted)throw Error('すべてのwriteリレーで投稿の受理を確認できませんでした。届いている可能性もあります。同じ投稿を再試行できます。');
   this.cached=undefined;this.attachments.clear();this.update({draft:'',target:undefined,completed:this.state.completed+1});
  }catch(error){if(current())this.update({error:error instanceof Error?error.message:'投稿できませんでした。'});}
  finally{if(this.job===controller){if(current())this.update({busy:false});this.job=undefined;this.sending=false;}}
 };
 setBroadcast=(broadcast:boolean)=>{const owner=this.state.owner;if(!owner||this.ended)return;try{this.imagePorts.preferences?.saveBroadcast?.(owner,broadcast);this.update({broadcast,error:undefined});}catch{this.update({error:'ブロードキャスト設定を保存できませんでした。'});}};
 repost=async(event:Note,lookup:Lookup)=>{
  if(this.ended||this.state.busy||this.state.uploading)return;
  const owner=this.state.owner,urls=this.urls(),generation=this.generation,broadcast=this.state.broadcast;
  if(!owner||!urls.length){this.update({repostOrigin:event.id,repostError:!owner?'リポストにはログインが必要です。':'write有効リレーがありません。'});return;}
  if(this.signing){this.update({repostOrigin:event.id,repostError:'拡張側の署名要求への応答を待ってください。'});return;}
  if(this.state.repostOrigin!==event.id)this.repostCache=undefined;this.lastBroadcastResult=undefined;
  const job=new AbortController();this.job=job;const signal=job.signal;
  this.update({busy:true,reposting:event.id,repostOrigin:event.id,repostError:undefined});
  const current=()=>!this.ended&&!signal.aborted&&generation===this.generation&&this.account.getSnapshot().pubkey===owner;
  try{
   const target=await resolveComposeTarget(event,lookup,signal);if(!current())return;
   if(this.repostCache?.target!==target.event.id)this.repostCache=undefined;
   const original=structuredClone(target.event),base=repostPayload(original,target.relayHint),tags=JSON.stringify(base.tags);
   if(new TextEncoder().encode(JSON.stringify(base)).length>MAX_EVENT_BYTES-1024)throw Error('リポストが送信サイズの上限を超えています。');
   const extension=this.provider();if(!extension?.signEvent)throw Error('NIP-07の署名機能が見つかりません。');
   let signed=this.repostCache?.owner===owner&&this.repostCache.target===original.id&&this.repostCache.content===base.content&&this.repostCache.tags===tags?this.repostCache.event:undefined;
   if(!signed){
    const value=await extensionCall(()=>{this.signing=true;const promise=Promise.resolve().then(()=>extension.signEvent!(structuredClone(base)));void promise.then(()=>{this.signing=false;},()=>{this.signing=false;});return promise;},signal);if(!current())return;
    const result=value as Note;
    if(result?.pubkey!==owner||result.kind!==6||result.content!==base.content||result.created_at!==base.created_at||JSON.stringify(result.tags)!==tags||!await verifiedEvent(result))throw Error('署名結果の公開鍵・本文・ID・署名が一致しません。');
    if(!current())return;signed=structuredClone(result);this.repostCache={owner,target:original.id,content:base.content,tags,event:signed};
   }
   const key=await extensionCall(()=>extension.getPublicKey(),signal);if(!current())return;if(key!==owner||this.provider()!==extension)throw Error('拡張のアカウントが変更されました。ログインし直してください。');
   if(isExpired(original))throw Error('リポスト元の有効期限が切れました。');
   this.sending=true;const result=await this.publish(signed,urls,signal);if(!current())return;this.lastResult=result;
   if(!result.accepted)throw Error('すべてのwriteリレーでリポストの受理を確認できませんでした。同じ投稿を再試行できます。');
   this.repostCache=undefined;
   if(broadcast&&!protectedEvent(original)){
    try{const result=await this.publish(original,urls,signal);if(current())this.lastBroadcastResult=result;}catch(error){if(current())this.lastBroadcastResult=error;}
   }
  }catch(error){if(current())this.update({repostError:error instanceof Error?error.message:'リポストできませんでした。'});}
  finally{if(this.job===job){this.job=undefined;this.sending=false;if(current())this.update({busy:false,reposting:undefined});}}
 };
 lastBroadcastResult?:unknown;
 private attachmentTags(content:string){const urls=new Set(bodyUrlOccurrences(content));return [...this.attachments.values()].filter(image=>urls.has(image.url)).map(image=>['imeta','url '+image.url,'m '+image.type,'x '+image.hash]);}
 setImages=(value:ImageSettings)=>{
  const owner=this.state.owner;if(!owner||this.ended)return;
  const images=imageSettings(value);try{this.imagePorts.preferences?.saveImages(owner,images);this.update({images,error:undefined});}catch{this.update({error:'メディア設定を保存できませんでした。'});}
 };
 private signUpload=async(base:AuthTemplate,owner:string,signal:AbortSignal)=>{
  if(this.signing)throw Error('拡張側の署名要求への応答を待ってください。');
  const extension=this.provider();if(!extension?.signEvent)throw Error('NIP-07の署名機能が見つかりません。');
  const key=await extensionCall(()=>extension.getPublicKey(),signal);signal.throwIfAborted();if(key!==owner||this.state.owner!==owner)throw Error('拡張のアカウントが変更されました。ログインし直してください。');
  const value=await extensionCall(()=>{this.signing=true;const pending=Promise.resolve().then(()=>extension.signEvent!(base));void pending.then(()=>{this.signing=false;},()=>{this.signing=false;});return pending;},signal);
  signal.throwIfAborted();const after=await extensionCall(()=>extension.getPublicKey(),signal);signal.throwIfAborted();if(after!==owner||this.state.owner!==owner||this.provider()!==extension)throw Error('拡張のアカウントが変更されました。');return value;
 };
 imageSelectionError=()=>this.update({uploadErrors:['メディア選択を開けませんでした。ブラウザーの設定を確認してください。']});
 uploadFiles=async(files:readonly File[])=>{
  if(!files.length||this.ended||!this.state.owner||this.state.busy||this.state.uploading)return;
  if(this.imageRunning||this.signing){this.update({uploadErrors:['前のメディア処理・署名要求の終了を待ってください。']});return;}
  const owner=this.state.owner,settings={...this.state.images},job=new AbortController(),signal=job.signal;this.uploadJob=job;this.imageRunning=true;
  const errors:string[]=[];this.update({uploading:{current:1,total:files.length},uploadErrors:[],error:undefined});
  const current=()=>!this.ended&&!signal.aborted&&this.state.owner===owner;
  try{for(let index=0;index<files.length;index++){
   if(!current())break;this.update({uploading:{current:index+1,total:files.length}});
   try{
    const blob=await prepareMedia(files[index],settings.quality,signal,this.imagePorts.prepare??prepareImage);if(!current())break;
    const image=await (this.imagePorts.upload??blossomUploader())(blob,settings.server,owner,(base,s)=>this.signUpload(base,owner,s),signal);if(!current())break;
    const draft=appendImageUrl(this.state.draft,image.url);this.attachments.set(image.url,image);this.cached=undefined;this.update({draft});
    if(new TextEncoder().encode(JSON.stringify({content:draft,tags:this.attachmentTags(draft)})).length>MAX_EVENT_BYTES-1024)this.update({error:'メディアURLを追加した本文が投稿サイズ上限を超えています。内容を整理してから投稿してください。'});
   }catch(error){if(!current())break;errors.push(`${files[index].name.slice(0,150)}：${error instanceof Error?error.message:'メディアをアップロードできませんでした。'}`);this.update({uploadErrors:[...errors]});if(this.signing){errors.push('未決の署名要求があるため、残りのメディア処理を停止しました。');this.update({uploadErrors:[...errors]});break;}}
  }}finally{this.imageRunning=false;if(this.uploadJob===job){this.uploadJob=undefined;this.update({uploading:undefined});}}
 };
 suspend=()=>{this.repostCache=undefined;this.update({reposting:undefined});this.uploadJob?.abort();this.uploadJob=undefined;this.update({uploading:undefined});this.generation++;this.job?.abort();this.job=undefined;this.cached=undefined;this.update({busy:false,error:this.state.busy?'処理を終了しました。すでに投稿が届いている可能性があります。':this.state.error});};
 dispose=()=>{this.ended=true;this.suspend();this.unsubscribe();this.listeners.clear();};
}
