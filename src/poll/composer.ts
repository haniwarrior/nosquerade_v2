import type {AccountController} from '../account/controller';
import type {Extension} from '../account/nip07';
import {signerCall} from '../account/signer';
import type {Publish} from '../nostr/publish';
import {verifiedEvent} from '../nostr/validation';
import type {Note} from '../timeline/store';
import {bodyUrlOccurrences} from '../post/body';
import {attachmentTags,signMediaAuth,uploadDraftFiles} from '../upload/draft';
import {appendImageUrl,type ImageSettings} from '../upload/settings';
import type {UploadedMedia,UploadMedia} from '../upload/blossom';
import type {prepareImage} from '../upload/image';
import {newPollDraft,newPollOption,pollDeadline,pollPayload,type PollDraft} from './composeData';
import {parsePoll} from './data';
export interface PollComposerState {owner?:string;ready:boolean;draft:PollDraft;busy:boolean;uploading?:{current:number;total:number};uploadErrors?:string[];error?:string;completed:number}
type Account=Pick<AccountController,'getSnapshot'|'subscribe'>;
export class PollComposerController{
 private state:PollComposerState={ready:false,draft:newPollDraft(),busy:false,completed:0};private listeners=new Set<()=>void>();private off:()=>void;private ended=false;private config='';private epoch=0;private job?:AbortController;private uploadJob?:AbortController;private signing=false;private imageRunning=false;
 private media=new Map<string,UploadedMedia>();private cached?:{key:string;event:Note};
 constructor(private account:Account,private provider:()=>Extension|undefined,private publish:Publish,private ports:{settings:()=>ImageSettings;prepare?:typeof prepareImage;upload?:UploadMedia}){this.sync();this.off=account.subscribe(this.sync);}
 getSnapshot=()=>this.state;subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};};
 private set(value:Partial<PollComposerState>){this.state={...this.state,...value};this.listeners.forEach(fn=>fn());}
 private urls=()=>[...new Set(this.account.getSnapshot().relays.filter(r=>r.write).map(r=>r.url))].sort();
 private sync=()=>{const s=this.account.getSnapshot(),owner=s.pubkey,ready=!!owner&&!s.busy&&!s.followWriting&&s.relaysReady!==false,config=JSON.stringify([owner,s.method,this.urls(),s.relaysReady]);
  if(config===this.config){if(ready!==this.state.ready)this.set({ready});return;}this.config=config;this.epoch++;this.job?.abort();this.job=undefined;this.cached=undefined;
  if(owner!==this.state.owner){this.uploadJob?.abort();this.uploadJob=undefined;this.media.clear();this.set({owner,ready,draft:newPollDraft(),busy:false,uploading:undefined,error:undefined,uploadErrors:undefined});}
  else this.set({ready,busy:false,error:this.state.busy?'設定が変更されました。投稿が届いている可能性があります。':this.state.error});
 };
 private edit(draft:PollDraft){if(this.ended||this.state.busy||!this.state.owner)return;this.cached=undefined;this.set({draft,error:undefined});}
 setContent=(content:string)=>{if(this.state.busy)return;const urls=new Set(bodyUrlOccurrences(content));for(const url of this.media.keys())if(!urls.has(url))this.media.delete(url);this.edit({...this.state.draft,content});};
 setOption=(id:string,label:string)=>this.edit({...this.state.draft,options:this.state.draft.options.map(o=>o.id===id?{...o,label}:o)});
 addOption=()=>{if(this.state.draft.options.length<64)this.edit({...this.state.draft,options:[...this.state.draft.options,newPollOption()]});};
 removeOption=(id:string)=>{if(this.state.draft.options.length>2)this.edit({...this.state.draft,options:this.state.draft.options.filter(o=>o.id!==id)});};
 setMultiple=(multiple:boolean)=>this.edit({...this.state.draft,multiple});
 setDeadline=(value:Partial<Pick<PollDraft,'date'|'hour'|'minute'>>)=>this.edit({...this.state.draft,...value});
 endsAt=()=>{try{return pollDeadline(this.state.draft);}catch{return undefined;}};
 validation=()=>{try{pollPayload(this.state.draft,this.urls(),attachmentTags(this.state.draft.content,this.media.values()));return undefined;}catch(error){return error instanceof Error?error.message:'入力内容を確認してください。';}};
 send=async()=>{
  const s=this.state,owner=s.owner;if(this.ended||s.busy||s.uploading||this.imageRunning||!owner||!s.ready||this.signing)return;
  const job=new AbortController(),epoch=this.epoch,urls=this.urls(),draft=structuredClone(s.draft);this.job=job;this.set({busy:true,error:undefined});
  const current=()=>!this.ended&&!job.signal.aborted&&epoch===this.epoch&&this.state.owner===owner;
  try{const tags=attachmentTags(draft.content,this.media.values()),base=pollPayload(draft,urls,tags),key=JSON.stringify([owner,draft,tags,urls]),signer=this.provider();if(!signer?.signEvent)throw Error('署名機能が見つかりません。');
   let signed=this.cached?.key===key?this.cached.event:undefined;
   if(!signed){const before=await signerCall(signer,()=>signer.getPublicKey(),job.signal);if(!current())return;if(before!==owner||this.provider()!==signer)throw Error('署名アカウントが変更されました。');
    const value=await signerCall(signer,()=>{this.signing=true;const pending=Promise.resolve().then(()=>signer.signEvent!(structuredClone(base)));void pending.then(()=>{this.signing=false;},()=>{this.signing=false;});return pending;},job.signal) as Note;
    if(!current())return;if(value?.pubkey!==owner||value.kind!==1068||value.content!==base.content||value.created_at!==base.created_at||JSON.stringify(value.tags)!==JSON.stringify(base.tags)||!await verifiedEvent(value)||parsePoll(value).error)throw Error('アンケートの署名結果が一致しません。');
    if(!current())return;signed=structuredClone(value);this.cached={key,event:signed};
   }
   const identity=await signerCall(signer,()=>signer.getPublicKey(),job.signal);if(!current())return;if(identity!==owner||this.provider()!==signer)throw Error('署名アカウントが変更されました。');
   if((parsePoll(signed).endsAt??0)<=Math.floor(Date.now()/1000))throw Error('締切を過ぎているため投稿できません。');
   const result=await this.publish(structuredClone(signed),urls,job.signal);if(!current())return;if(!result.accepted)throw Error('投稿の受理を確認できませんでした。届いている可能性があります。同じ内容で再試行できます。');
   this.cached=undefined;this.media.clear();this.set({draft:newPollDraft(),uploadErrors:undefined,completed:this.state.completed+1});
  }catch(error){if(current())this.set({error:error instanceof Error?error.message:'アンケートを投稿できませんでした。'});}
  finally{if(this.job===job){this.job=undefined;if(current())this.set({busy:false});}}
 };
 imageSelectionError=()=>this.set({uploadErrors:['メディア選択を開けませんでした。ブラウザーの設定を確認してください。']});
 uploadFiles=async(files:readonly File[])=>{
  if(!files.length||this.ended||!this.state.owner||!this.state.ready||this.state.busy||this.state.uploading||this.imageRunning)return;
  if(this.signing){this.set({uploadErrors:['前の署名要求の終了を待ってください。']});return;}
  const owner=this.state.owner,job=new AbortController(),settings={...this.ports.settings()};this.uploadJob=job;this.imageRunning=true;this.set({uploading:{current:1,total:files.length},uploadErrors:[],error:undefined});
  const current=()=>!this.ended&&!job.signal.aborted&&this.state.owner===owner;
  try{await uploadDraftFiles(files,settings,owner,job.signal,{current,progress:uploading=>this.set({uploading}),errors:uploadErrors=>this.set({uploadErrors}),prepare:this.ports.prepare,upload:this.ports.upload,signing:()=>this.signing,sign:(base,signal)=>signMediaAuth(base,owner,signal,{provider:this.provider,owner:()=>this.state.owner,signing:()=>this.signing,setSigning:value=>{this.signing=value;}}),added:media=>{
   this.media.set(media.url,media);this.edit({...this.state.draft,content:appendImageUrl(this.state.draft.content,media.url)});
  }});}finally{this.imageRunning=false;if(this.uploadJob===job){this.uploadJob=undefined;this.set({uploading:undefined});}}
 };
 suspend=()=>{this.epoch++;this.job?.abort();this.job=undefined;this.uploadJob?.abort();this.uploadJob=undefined;this.set({busy:false,uploading:undefined,error:this.state.busy?'処理を中止しました。投稿が届いている可能性があります。同じ内容で再試行できます。':this.state.error});};
 dispose=()=>{this.ended=true;this.suspend();this.off();this.listeners.clear();};
}
