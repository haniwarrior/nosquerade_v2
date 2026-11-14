import type {ArticleMode} from '../article/data';
import {signerCall} from '../account/signer';
import {replyFilterSettings,type ReplyFilterSettings} from '../replyFilter/data';
import {commentPayload} from './comment';
import type {Diagnostic} from '../diagnostics';
import {postClientTags} from './clientTag';
import {OwnReactionStore,type ReactionQuery} from '../reaction/store';
import {DEFAULT_REACTION,unicodeEmoji,reactionChoice,type ReactionSelection,reactionPayload,deletionPayload} from '../reaction/events';
import {isExpired} from 'rx-nostr';
import {resolveComposeTarget,resolveRepostTarget} from './resolve';
import {repostPayload,protectedEvent} from './repost';
import type {Lookup} from '../nostr/repository';
import {composePayload,type ComposeTarget} from './target';
import type {Preferences} from '../account/preferences';
import {DEFAULT_IMAGES,imageSettings,appendImageUrl,type ImageSettings} from '../upload/settings';
import {prepareImage} from '../upload/image';
import {prepareMedia} from '../upload/media';
import {bodyUrlOccurrences,emojiTags} from '../post/body';
import {blossomUploader,type UploadMedia,type AuthTemplate,type UploadedMedia} from '../upload/blossom';
import type {AccountController} from '../account/controller';
import {type Extension} from '../account/nip07';
import type {Note} from '../timeline/store';
import {verifiedEvent} from '../nostr/validation';
import type {Publish,PublishResult} from '../nostr/publish';
import {MAX_EVENT_BYTES} from '../nostr/config';
type ReactionPhase='pointer-down'|'click'|'click-suppressed'|'picker-open'|'default'|'start'|'blocked'|'same'|'sign'|'signed'|'publish'|'accepted'|'failure'|'cancelled';
export interface DraftEvent {kind:1|1111;created_at:number;tags:string[][];content:string}
export interface ComposerState {replyFilter:ReplyFilterSettings;replyFilterError?:string;replyWithComment:boolean;replySettingError?:string;writeReady?:boolean;includeClientTag:boolean;clientTagError?:string;kotatsu:boolean;kotatsuError?:string;defaultReaction:string;reactionAccepted?:boolean;reacting?:string;reactionOrigin?:string;reactionError?:string;broadcast:boolean;reposting?:string;repostOrigin?:string;repostError?:string;target?:ComposeTarget;images:ImageSettings;uploading?:{current:number;total:number};uploadErrors?:readonly string[];owner?:string;draft:string;busy:boolean;error?:string;completed:number}
export class ComposerController{
 private state:ComposerState={replyFilter:replyFilterSettings(null),replyWithComment:false,includeClientTag:true,kotatsu:false,defaultReaction:DEFAULT_REACTION,broadcast:false,draft:'',busy:false,completed:0,images:{...DEFAULT_IMAGES}};private listeners=new Set<()=>void>();private job?:AbortController;private generation=0;private ended=false;private sending=false;private signing=false;
 readonly ownReactions:OwnReactionStore;
 private reactionCache?:{owner:string;target:string;content:string;tags:string;event:Note};
 private repostCache?:{owner:string;target:string;kind:number;content:string;tags:string;event:Note};
 private cached?:{owner:string;draft:string;content:string;tags:string;event:Note};private config='';private unsubscribe:()=>void;
 private uploadJob?:AbortController;private imageRunning=false;private attachments=new Map<string,UploadedMedia>();
 lastResult?:PublishResult;
 constructor(private account:Pick<AccountController,'getSnapshot'|'subscribe'>,private provider:()=>Extension|undefined,private publish:Publish,private imagePorts:{diagnostic?:Diagnostic;preferences?:Pick<Preferences,'images'|'saveImages'> & Partial<Pick<Preferences,'replyFilter'|'saveReplyFilter'|'replyWithComment'|'saveReplyWithComment'|'includeClientTag'|'saveIncludeClientTag'|'kotatsu'|'saveKotatsu'|'broadcast'|'saveBroadcast'|'defaultReaction'|'saveDefaultReaction'|'ownReactions'|'saveOwnReactions'>>;prepare?:typeof prepareImage;upload?:UploadMedia;queryReactions?:ReactionQuery;knownEvent?:(id:string)=>Note|undefined;lookup?:Lookup}={}){this.ownReactions=new OwnReactionStore({load:owner=>this.imagePorts.preferences?.ownReactions?.(owner),save:(owner,events)=>this.imagePorts.preferences?.saveOwnReactions?.(owner,events)},imagePorts.queryReactions,imagePorts.knownEvent);this.sync();this.unsubscribe=account.subscribe(()=>this.sync());}
 canConfigureRelays=()=>!this.signing&&!this.imageRunning&&!this.state.busy&&!this.state.uploading;
 getSnapshot=()=>this.state;subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};};
 private update(value:Partial<ComposerState>){this.state={...this.state,...value};this.listeners.forEach(fn=>fn());}
 private urls=()=>this.account.getSnapshot().relays.filter(r=>r.write).map(r=>r.url).sort();
 private sync(){const owner=this.account.getSnapshot().pubkey,config=JSON.stringify([owner,this.account.getSnapshot().method,this.urls(),this.account.getSnapshot().relaysReady!==false]);this.ownReactions.configure(owner,JSON.stringify(this.account.getSnapshot().relays.filter(r=>r.read).map(r=>r.url).sort()));if(config===this.config){const ready=!!owner&&this.account.getSnapshot().relaysReady!==false&&!this.account.getSnapshot().busy&&!this.account.getSnapshot().followWriting;if(this.state.writeReady!==ready)this.update({writeReady:ready});return;}this.config=config;const changed=owner!==this.state.owner;if(changed){this.uploadJob?.abort();this.attachments.clear();}this.generation++;this.job?.abort();this.job=undefined;this.cached=undefined;this.reactionCache=undefined;this.lastDeletionResult=undefined;this.repostCache=undefined;this.lastBroadcastResult=undefined;this.update({writeReady:!!owner&&this.account.getSnapshot().relaysReady!==false&&!this.account.getSnapshot().busy&&!this.account.getSnapshot().followWriting,reactionAccepted:undefined,reacting:undefined,reactionOrigin:undefined,reactionError:undefined,reposting:undefined,repostOrigin:undefined,repostError:undefined,owner,...(changed?{images:owner?this.imagePorts.preferences?.images(owner)??{...DEFAULT_IMAGES}:{...DEFAULT_IMAGES},uploading:undefined,uploadErrors:undefined}:{}),...(changed?{target:undefined,replyFilter:owner?this.imagePorts.preferences?.replyFilter?.(owner)??replyFilterSettings(null):replyFilterSettings(null),replyFilterError:undefined,replyWithComment:owner?this.imagePorts.preferences?.replyWithComment?.(owner)??false:false,replySettingError:undefined,includeClientTag:owner?this.imagePorts.preferences?.includeClientTag?.(owner)??true:true,clientTagError:undefined,kotatsu:owner?this.imagePorts.preferences?.kotatsu?.(owner)??false:false,kotatsuError:undefined,defaultReaction:owner?this.imagePorts.preferences?.defaultReaction?.(owner)??DEFAULT_REACTION:DEFAULT_REACTION,broadcast:owner?this.imagePorts.preferences?.broadcast?.(owner)??false:false}:{}),draft:changed?'':this.state.draft,busy:false,error:this.state.busy&&!changed&&!this.state.reactionAccepted?(this.sending?'設定が変更されました。投稿が届いている可能性があります。':'設定が変更されたため投稿を中止しました。'):undefined});}
 setDraft=(draft:string)=>{if(!this.state.busy&&!this.ended){if(draft!==this.state.draft)this.cached=undefined;const urls=new Set(bodyUrlOccurrences(draft));for(const url of this.attachments.keys())if(!urls.has(url))this.attachments.delete(url);this.update({draft,error:undefined});}};
 clearTarget=()=>{if(!this.ended){this.cached=undefined;this.update({target:undefined});}};
 setTarget=(target?:ComposeTarget)=>{if(this.state.busy||this.ended)return;this.cached=undefined;this.update({target,error:undefined});};
 reportError=(error:string)=>this.update({error});
 send=async()=>{
  if(this.state.busy||this.state.uploading||this.ended)return;
  if(this.account.getSnapshot().relaysReady===false||this.account.getSnapshot().busy||this.account.getSnapshot().followWriting){this.update({error:'リレー設定を確認しています。準備完了後に送信してください。'});return;}
  const owner=this.state.owner,draft=this.state.draft,target=this.state.target,urls=this.urls(),generation=this.generation;
  // Snapshot preference now; neither pending signing nor a signed retry changes format.
  const useComment=target?.mode==='reply'&&(target.event.kind===1111||target.event.kind===7||this.state.replyWithComment),includeClient=this.state.includeClientTag;
  if(!owner){this.update({error:'投稿にはログインが必要です。'});return;}if(!draft.trim()){this.update({error:'本文を入力してください。'});return;}if(!urls.length){this.update({error:'write有効リレーがありません。'});return;}
  if(this.signing){this.update({error:'拡張側の署名要求への応答を待ってから再試行してください。'});return;}
  const controller=new AbortController();this.job=controller;const signal=controller.signal;this.sending=false;this.update({busy:true,error:undefined});
  const current=()=>!this.ended&&!signal.aborted&&generation===this.generation&&this.account.getSnapshot().pubkey===owner;
  try{
   const extension=this.provider();if(!extension||typeof extension.signEvent!=='function')throw Error('NIP-07の署名機能が見つかりません。');
   let signed=this.cached?.owner===owner&&this.cached.draft===draft?this.cached.event:undefined;
   if(!signed){
    const payload=useComment&&target?await commentPayload(draft,target,this.imagePorts.lookup,signal):{kind:1 as const,...composePayload(draft,owner,target)};
    if(!current())return;
    const tags=[...payload.tags,...this.attachmentTags(draft)];
    // Both posting formats share attribution before signing; signed retries bypass this.
    const eventTags=postClientTags(tags,includeClient);
    const base:DraftEvent={kind:payload.kind,created_at:Math.floor(Date.now()/1000),tags:eventTags,content:payload.content};
    if(new TextEncoder().encode(JSON.stringify(base)).length>MAX_EVENT_BYTES-1024)throw Error('本文が送信サイズの上限を超えています。');
    const value=await signerCall(extension,()=>{this.signing=true;const promise=Promise.resolve().then(()=>extension.signEvent!(structuredClone(base)));void promise.then(()=>{this.signing=false;},()=>{this.signing=false;});return promise;},signal);
    if(!current())return;const event=value as Note;
    if(event?.pubkey!==owner||event.kind!==base.kind||event.content!==base.content||event.created_at!==base.created_at||JSON.stringify(event.tags)!==JSON.stringify(base.tags)||isExpired(event)||!await verifiedEvent(event))throw Error('署名結果の公開鍵・本文・ID・署名が一致しません。');
    if(!current())return;signed={id:event.id,pubkey:event.pubkey,sig:event.sig,kind:base.kind,content:base.content,tags:structuredClone(base.tags),created_at:base.created_at};this.cached={owner,draft,content:base.content,tags:JSON.stringify(tags),event:signed};
   }
   if(target&&isExpired(target.event))throw Error('返信・引用対象の有効期限が切れました。');
   const key=await signerCall(extension,()=>extension.getPublicKey(),signal);if(!current())return;if(key!==owner||this.provider()!==extension)throw Error('拡張のアカウントが変更されました。ログインし直してください。');
   this.sending=true;const result=await this.publish(signed,urls,signal);if(!current())return;this.lastResult=result;
   if(!result.accepted)throw Error('すべてのwriteリレーで投稿の受理を確認できませんでした。届いている可能性もあります。同じ投稿を再試行できます。');
   this.cached=undefined;this.attachments.clear();this.update({draft:'',target:undefined,completed:this.state.completed+1});
  }catch(error){if(current())this.update({error:error instanceof Error?error.message:'投稿できませんでした。'});}
  finally{if(this.job===controller){if(current())this.update({busy:false});this.job=undefined;this.sending=false;}}
 };
 private signProtocol=async(base:{kind:number;created_at:number;content:string;tags:string[][]},owner:string,signal:AbortSignal)=>{
  if(this.signing)throw Error('拡張側の署名要求への応答を待ってください。');
  const extension=this.provider();if(!extension?.signEvent)throw Error('NIP-07の署名機能が見つかりません。');
  const before=await signerCall(extension,()=>extension.getPublicKey(),signal);if(before!==owner||this.provider()!==extension)throw Error('拡張のアカウントが変更されました。');
  const value=await signerCall(extension,()=>{this.signing=true;const pending=Promise.resolve().then(()=>extension.signEvent!(structuredClone(base)));void pending.then(()=>{this.signing=false;},()=>{this.signing=false;});return pending;},signal) as Note;
  signal.throwIfAborted();if(value?.pubkey!==owner||value.kind!==base.kind||value.content!==base.content||value.created_at!==base.created_at||JSON.stringify(value.tags)!==JSON.stringify(base.tags)||!await verifiedEvent(value))throw Error('署名結果の公開鍵・本文・ID・署名が一致しません。');
  const after=await signerCall(extension,()=>extension.getPublicKey(),signal);signal.throwIfAborted();if(after!==owner||this.provider()!==extension)throw Error('拡張のアカウントが変更されました。');return structuredClone(value);
 };
 setDefaultReaction=(emoji:string)=>{const owner=this.state.owner;if(!owner||!unicodeEmoji(emoji)||this.ended)return;try{this.imagePorts.preferences?.saveDefaultReaction?.(owner,emoji);this.update({defaultReaction:emoji,error:undefined});}catch{this.update({error:'デフォルトのリアクションを保存できませんでした。'});}};
 reactionTrace=(phase:ReactionPhase,reason?:string)=>this.imagePorts.diagnostic?.('reaction.'+phase,{reason});
 reactDefault=(event:Note,lookup:Lookup)=>{
  const value=this.state.defaultReaction,valid=unicodeEmoji(value);this.reactionTrace('default',valid?'valid':'fallback');
  return this.react(event,valid?value:DEFAULT_REACTION,lookup);
 };
 react=async(event:Note,emoji:ReactionSelection,lookup:Lookup)=>{
  this.reactionTrace('start');
  if(this.ended||this.state.busy||this.state.uploading){this.reactionTrace('blocked',this.ended?'disposed':this.state.busy?'busy':'uploading');return;}if(this.account.getSnapshot().relaysReady===false||this.account.getSnapshot().busy||this.account.getSnapshot().followWriting){this.reactionTrace('blocked','relay-settings');this.update({reactionOrigin:event.id,reactionError:'リレー設定を確認しています。準備完了後に送信してください。'});return;}
  const owner=this.state.owner,urls=this.urls(),generation=this.generation;
  const choice=reactionChoice(emoji);
  if(!owner||!urls.length||!choice){this.reactionTrace('blocked',!owner?'logged-out':!urls.length?'no-write-relay':'invalid-emoji');this.update({reactionOrigin:event.id,reactionError:!owner?'リアクションにはログインが必要です。':!urls.length?'write有効リレーがありません。':'Unicode絵文字を1つ選択してください。'});return;}
  if(this.signing){this.reactionTrace('blocked','signing');this.update({reactionOrigin:event.id,reactionError:'拡張の署名要求への応答を待ってください。'});return;}
  this.lastDeletionResult=undefined;const job=new AbortController();this.job=job;const signal=job.signal;
  this.update({busy:true,reactionAccepted:false,reacting:event.id,reactionOrigin:event.id,reactionError:undefined});
  const current=()=>!this.ended&&!signal.aborted&&generation===this.generation&&this.state.owner===owner;
  let accepted=false,phase='resolve';
  try{
   const target=await resolveComposeTarget(event,lookup,signal,'self');if(!current())return;
   await this.ownReactions.ready();if(!current())return;
   const latest=this.ownReactions.latest(target.event.id,target.event.kind as 1|7|1111);
   if(latest&&(latest.content===choice.content&&(typeof emoji==='string'||emojiTags(latest.tags).get(emoji.shortcode)===choice.tags[0]?.[2])||(latest.content==='+'||latest.content==='')&&choice.content===DEFAULT_REACTION||latest.content==='-'&&choice.content==='👎')){this.reactionTrace('same');return;}
   const old=this.ownReactions.known(target.event.id,target.event.kind as 1|7|1111),base=reactionPayload(target.event,emoji,target.relayHint,Math.max(0,...old.map(e=>e.created_at))),tags=JSON.stringify(base.tags);
   let signed=this.reactionCache?.owner===owner&&this.reactionCache.target===target.event.id&&this.reactionCache.content===choice.content&&this.reactionCache.tags===tags&&this.reactionCache.event.created_at>Math.max(0,...old.map(e=>e.created_at))?this.reactionCache.event:undefined;
   if(!signed){phase='sign';this.reactionTrace('sign');signed=await this.signProtocol(base,owner,signal);if(!current())return;this.reactionTrace('signed');this.reactionCache={owner,target:target.event.id,content:choice.content,tags,event:signed};}
   if(isExpired(target.event))throw Error('リアクション対象の有効期限が切れました。');
   phase='publish';this.reactionTrace('publish');this.sending=true;const result=await this.publish(signed,urls,signal);if(!current())return;
   if(!result.accepted)throw Error('すべてのwriteリレーでリアクションの受理を確認できませんでした。同じ操作を再試行できます。');
   accepted=true;this.reactionTrace('accepted');this.reactionCache=undefined;await this.ownReactions.accept([signed]);if(!current())return;this.update({reactionAccepted:true});
   const deletion=deletionPayload(old,owner,signed.id);
   if(deletion)try{const event=await this.signProtocol(deletion,owner,signal);if(!current())return;const result=await this.publish(event,urls,signal);if(!current())return;this.lastDeletionResult=result;if(result.accepted)await this.ownReactions.accept([event]);}catch(error){if(current())this.lastDeletionResult=error;}
  }catch(error){if(current()&&!accepted){this.reactionTrace('failure',phase);this.update({reactionError:error instanceof Error?error.message:'リアクションを送信できませんでした。'});}}
  finally{if(!current())this.reactionTrace('cancelled');if(this.job===job){this.job=undefined;this.sending=false;if(current())this.update({busy:false,reacting:undefined,reactionAccepted:undefined});}}
 };
 lastDeletionResult?:unknown;
 // Changing opt-in affects the next signature, never an already-signed retry.
 setIncludeClientTag=(value:boolean)=>{const owner=this.state.owner;if(!owner||this.ended)return;try{this.imagePorts.preferences?.saveIncludeClientTag?.(owner,value);this.update({includeClientTag:value,clientTagError:undefined});}catch{this.update({clientTagError:'クライアント名の設定を保存できませんでした。'});}};
 setReplyFilter=(value:ReplyFilterSettings)=>{const owner=this.state.owner;if(!owner||this.ended)return;const settings=replyFilterSettings(value);try{this.imagePorts.preferences?.saveReplyFilter?.(owner,settings);this.update({replyFilter:settings,replyFilterError:undefined});}catch{this.update({replyFilterError:'返信の表示設定を保存できませんでした。'});}};
 setReplyWithComment=(value:boolean)=>{const owner=this.state.owner;if(!owner||this.ended)return;try{this.imagePorts.preferences?.saveReplyWithComment?.(owner,value);this.update({replyWithComment:value,replySettingError:undefined});}catch{this.update({replySettingError:'返信形式の設定を保存できませんでした。'});}};
 setKotatsu=(value:boolean)=>{const owner=this.state.owner;if(!owner||this.ended)return;try{this.imagePorts.preferences?.saveKotatsu?.(owner,value);this.update({kotatsu:value,kotatsuError:undefined});}catch{this.update({kotatsuError:'こたつ設定を保存できませんでした。'});}};
 setBroadcast=(broadcast:boolean)=>{const owner=this.state.owner;if(!owner||this.ended)return;try{this.imagePorts.preferences?.saveBroadcast?.(owner,broadcast);this.update({broadcast,error:undefined});}catch{this.update({error:'ブロードキャスト設定を保存できませんでした。'});}};
 repost=async(event:Note,lookup:Lookup,articleMode?:ArticleMode)=>{
  if(this.ended||this.state.busy||this.state.uploading)return;if(this.account.getSnapshot().relaysReady===false||this.account.getSnapshot().busy||this.account.getSnapshot().followWriting){this.update({error:'リレー設定を確認しています。準備完了後に送信してください。'});return;}
  const owner=this.state.owner,urls=this.urls(),generation=this.generation,broadcast=this.state.broadcast;
  if(!owner||!urls.length){this.update({repostOrigin:event.id,repostError:!owner?'リポストにはログインが必要です。':'write有効リレーがありません。'});return;}
  if(this.signing){this.update({repostOrigin:event.id,repostError:'拡張側の署名要求への応答を待ってください。'});return;}
  if(this.state.repostOrigin!==event.id)this.repostCache=undefined;this.lastBroadcastResult=undefined;
  const job=new AbortController();this.job=job;const signal=job.signal;
  this.update({busy:true,reposting:event.id,repostOrigin:event.id,repostError:undefined});
  const current=()=>!this.ended&&!signal.aborted&&generation===this.generation&&this.account.getSnapshot().pubkey===owner;
  try{
   const target=await resolveRepostTarget(event,lookup,signal,articleMode);if(!current())return;
   if(this.repostCache?.target!==target.event.id)this.repostCache=undefined;
   const original=structuredClone(target.event),base=repostPayload(original,target.relayHint,target.articleMode),tags=JSON.stringify(base.tags);
   if(new TextEncoder().encode(JSON.stringify(base)).length>MAX_EVENT_BYTES-1024)throw Error('リポストが送信サイズの上限を超えています。');
   const extension=this.provider();if(!extension?.signEvent)throw Error('NIP-07の署名機能が見つかりません。');
   let signed=this.repostCache?.owner===owner&&this.repostCache.target===original.id&&this.repostCache.kind===base.kind&&this.repostCache.content===base.content&&this.repostCache.tags===tags?this.repostCache.event:undefined;
   if(!signed){
    signed=await this.signProtocol(base,owner,signal);if(!current())return;
    this.repostCache={owner,target:original.id,kind:base.kind,content:base.content,tags,event:signed};
   }
   const key=await signerCall(extension,()=>extension.getPublicKey(),signal);if(!current())return;if(key!==owner||this.provider()!==extension)throw Error('拡張のアカウントが変更されました。ログインし直してください。');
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
  const key=await signerCall(extension,()=>extension.getPublicKey(),signal);signal.throwIfAborted();if(key!==owner||this.state.owner!==owner)throw Error('拡張のアカウントが変更されました。ログインし直してください。');
  const value=await signerCall(extension,()=>{this.signing=true;const pending=Promise.resolve().then(()=>extension.signEvent!(base));void pending.then(()=>{this.signing=false;},()=>{this.signing=false;});return pending;},signal);
  signal.throwIfAborted();const after=await signerCall(extension,()=>extension.getPublicKey(),signal);signal.throwIfAborted();if(after!==owner||this.state.owner!==owner||this.provider()!==extension)throw Error('拡張のアカウントが変更されました。');return value;
 };
 imageSelectionError=()=>this.update({uploadErrors:['メディア選択を開けませんでした。ブラウザーの設定を確認してください。']});
 uploadFiles=async(files:readonly File[])=>{
  if(!files.length||this.ended||!this.state.owner||this.state.busy||this.state.uploading||this.account.getSnapshot().relaysReady===false||this.account.getSnapshot().busy)return;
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
 suspend=()=>{this.reactionCache=undefined;this.update({reacting:undefined});this.repostCache=undefined;this.update({reposting:undefined});this.uploadJob?.abort();this.uploadJob=undefined;this.update({uploading:undefined});this.generation++;this.job?.abort();this.job=undefined;this.cached=undefined;this.update({busy:false,error:this.state.busy&&!this.state.reactionAccepted?'処理を終了しました。すでに投稿が届いている可能性があります。':this.state.error});};
 dispose=()=>{this.ended=true;this.suspend();this.unsubscribe();this.ownReactions.dispose();this.listeners.clear();};
}
