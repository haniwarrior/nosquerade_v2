import type {AccountController} from '../account/controller';
import {signerCall} from '../account/signer';
import type {BookmarkController} from '../bookmarks/controller';
import type {ComposerController} from '../compose/controller';
import type {ZapController} from '../zap/controller';
import type {AccountQuery} from '../nostr/replaceable';
import type {Publish} from '../nostr/publish';
import type {Note} from '../timeline/store';
import {MAX_EVENT_BYTES} from '../nostr/config';
import {PREFERENCE_ID,validPreference} from './event';
import {parseSettings,settingsSnapshot,type Settings} from './data';

export type Operation='save'|'restore';
const failed='設定の読み込みに失敗しました';
const partial='一部の設定を復元できませんでした';

export class PreferenceSync {
 private job?:AbortController;
 // Only the timestamp of the last observed coordinate, never the settings body.
 private last?:{owner:string;time:number};
 private listeners=new Set<()=>void>();
 constructor(private account:AccountController,private composer:ComposerController,
  private bookmarks:BookmarkController,private zap:ZapController,
  private query:AccountQuery,private publish:Publish){}
 busy=()=>!!this.job;
 subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};};
 cancel=()=>this.job?.abort();

 async run(operation:Operation){
  const a=this.account.getSnapshot(),owner=a.pubkey,emoji=this.composer.customEmojis;
  if(this.job||!owner)return;
  const job=new AbortController(),signal=job.signal;
  this.job=job;
  const off=this.account.subscribe(()=>{
   const next=this.account.getSnapshot();
   if(next.pubkey!==owner||next.method!==a.method)job.abort();
  });
  let release:(()=>void)|undefined;
  try{
   release=this.account.acquireFollowWrite(owner);
   this.listeners.forEach(fn=>fn());
   if(!emoji||emoji.getSnapshot().loading||this.bookmarks.getSnapshot().busy||this.zap.getSnapshot().phase!=='idle')throw Error();
   await emoji.ready();signal.throwIfAborted();
   if(operation==='save'){
    const urls=a.relays.filter(r=>r.write).map(r=>r.url);
    if([...a.relays,...(a.appRelays??[])].some(r=>r.url.includes('?')))return 'クエリ付きリレーURLがあるため保存を中止しました';
    if(!urls.length)throw Error();
    const values=settingsSnapshot(a,this.composer.getSnapshot(),this.bookmarks.getSnapshot().privateSave,this.zap.getSnapshot().settings,emoji.loaded());
    const now=Math.floor(Date.now()/1000);
    const created_at=this.last?.owner===owner?Math.max(now,this.last.time+1):now;
    if(created_at>now+600)return '端末の時刻を確認してから保存してください';
    const base={kind:30078,created_at,tags:[['d',PREFERENCE_ID]],content:JSON.stringify(values)};
    if(new TextEncoder().encode(JSON.stringify(base)).length>MAX_EVENT_BYTES-1024)return '設定のサイズが上限を超えています';
    const signer=this.account.getSigner();
    if(!signer?.signEvent||await signerCall(signer,()=>signer.getPublicKey(),signal)!==owner)throw Error();
    const event=await signerCall(signer,()=>signer.signEvent!(structuredClone(base)),signal) as Note;
    if(!await validPreference(event,owner)||event.content!==base.content||event.created_at!==base.created_at||
       JSON.stringify(event.tags)!==JSON.stringify(base.tags)||await signerCall(signer,()=>signer.getPublicKey(),signal)!==owner||
       this.account.getSigner()!==signer)throw Error();
    signal.throwIfAborted();
    const {id,pubkey,sig}=event;
    const result=await this.publish({...base,id,pubkey,sig},urls,signal);
    signal.throwIfAborted();
    if(result.accepted)this.last={owner,time:created_at};
    return result.accepted?'設定を保存しました':'設定の保存に失敗しました';
   }
   const response=await this.query(owner,30078,signal,PREFERENCE_ID);
   signal.throwIfAborted();
   const event=response.event;
   if(!event)return response.complete&&response.responded>0&&!response.invalidOnly&&!response.invalidReason&&!response.limited?'保存された設定が見つかりませんでした':failed;
   if(!await validPreference(event,owner))return failed;
   signal.throwIfAborted();
   this.last={owner,time:Math.max(event.created_at,this.last?.owner===owner?this.last.time:0)};
   const {result,invalid}=parseSettings(JSON.parse(event.content));
   if(!Object.keys(result).length)return failed;
   return await this.apply(owner,result,invalid,signal);
  }catch{
   if(!signal.aborted)return operation==='save'?'設定の保存に失敗しました':failed;
  }finally{
   off();release?.();this.job=undefined;this.listeners.forEach(fn=>fn());
  }
 }

 private async apply(owner:string,v:Partial<Settings>,incomplete:boolean,signal:AbortSignal){
  const c=this.composer,emoji=c.customEmojis!,a=this.account.getSnapshot();
  if(!c.canConfigureRelays()||emoji.getSnapshot().loading||this.bookmarks.getSnapshot().busy)return failed;
  const listChanged=v.appRelays!==undefined&&JSON.stringify(v.appRelays)!==JSON.stringify(a.appRelays);
  const modeChanged=v.relayMode!==undefined&&v.relayMode!==a.relayMode;
  if(listChanged||modeChanged){
   try{
    const app=v.appRelays??a.appRelays;
    if(!app||!await this.account.restoreRelaySettings(owner,v.relayMode??a.relayMode??'app',app,signal))incomplete=true;
   }catch{incomplete=true;}
  }
  signal.throwIfAborted();
  const state=c.getSnapshot();
  function put<T>(value:T|undefined,get:()=>T|undefined,set:(value:T)=>void){
   if(value===undefined||JSON.stringify(get())===JSON.stringify(value))return;
   try{set(value);if(JSON.stringify(get())!==JSON.stringify(value))incomplete=true;}
   catch{incomplete=true;}
  }
  put(v.privateSave,()=>this.bookmarks.getSnapshot().privateSave,this.bookmarks.setPrivate);
  put(v.includeClientTag,()=>c.getSnapshot().includeClientTag,c.setIncludeClientTag);
  put(v.emptyRepostContent,()=>c.getSnapshot().emptyRepostContent,c.setEmptyRepostContent);
  put(v.broadcast,()=>c.getSnapshot().broadcast,c.setBroadcast);
  put(v.replyWithComment,()=>c.getSnapshot().replyWithComment,c.setReplyWithComment);
  put(v.defaultReaction,()=>c.getSnapshot().defaultReaction??undefined,c.setDefaultReaction);
  const replies=()=>put({scope:v.replyScope??state.replyFilter.scope,includeOwn:v.replyIncludeOwn??state.replyFilter.includeOwn},()=>c.getSnapshot().replyFilter,c.setReplyFilter);
  const mentions=()=>put({scope:v.mentionScope??state.mentionFilter.scope,includeOwn:v.mentionIncludeOwn??state.mentionFilter.includeOwn},()=>c.getSnapshot().mentionFilter,c.setMentionFilter);
  // Enable the incoming filter first when transferring inbox coverage.
  if(v.mentionIncludeOwn){mentions();replies();}else{replies();mentions();}
  put({server:v.mediaServer??state.images.server,quality:v.imageQuality??state.images.quality},()=>c.getSnapshot().images,c.setImages);
  if(v.defaultSats!==undefined||v.warningSats!==undefined){
   const z=this.zap.getSnapshot().settings,defaultSats=v.defaultSats??z?.defaultSats,warningSats=v.warningSats??z?.warningSats;
   if(defaultSats===undefined||warningSats===undefined)incomplete=true;
   else put({defaultSats,warningSats},()=>this.zap.getSnapshot().settings,this.zap.saveSettings);
  }
  if(v.customEmojiLoaded!==undefined){
   try{
    if(v.customEmojiLoaded){
     signal.addEventListener('abort',emoji.cancel,{once:true});
     try{await emoji.load(true);}finally{signal.removeEventListener('abort',emoji.cancel);}
     if(!emoji.loaded()||emoji.getSnapshot().status!=='loaded')throw Error();
    }else if(!emoji.clearLocal(owner))throw Error();
   }catch{signal.throwIfAborted();return incomplete?partial:'カスタム絵文字を復元できませんでした';}
  }
  signal.throwIfAborted();
  return incomplete?partial:'設定を復元しました';
 }
}
