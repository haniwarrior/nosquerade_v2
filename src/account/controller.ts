import {createSigner,signerCall,type LoginMethod,type Signer} from './signer';
import {CommunicationHistory} from '../communication/history';
import {editableRelays,relayFingerprint,readRelayFingerprint,relayTemplate,relayPublishTargets,validRelayEvent,type RelayMode} from './relayPolicy';
import {verifiedEvent} from '../nostr/validation';
import {isExpired} from 'rx-nostr';
import type {Publish,PublishResult} from '../nostr/publish';
import {FOLLOW_MAX_AGE,type TimelineCache} from '../persistence/data';
import {measured,type Diagnostic} from '../diagnostics';
import {Preferences,validKey} from './preferences';
import {defaultSettings,extensionSettings,validateSettings,type RelaySetting,type RelaySource} from './relays';
import {extensionCall,type Extension} from './nip07';
import {followKeys,serverRelays,latestEvent} from './events';
import type {Note} from '../timeline/store';
import type {AccountQuery} from '../nostr/replaceable';
type ResourceStatus='idle'|'loading'|'ready'|'missing'|'error';
export interface FollowState {provisional?:boolean;streamExpired?:boolean;verifiedAt?:number;status:ResourceStatus;keys:readonly string[];event?:Note;partial?:boolean;error?:string}
export interface ServerState {status:ResourceStatus;relays?:RelaySetting[];event?:Note;excluded?:number;partial?:boolean;error?:string}
export interface AccountState {yaminabe?:boolean;yaminabeError?:string;method?:LoginMethod;pendingMethod?:LoginMethod;showNosskeyLink?:boolean;followWriting?:boolean;relayMode?:RelayMode;appRelays?:RelaySetting[];relaySaveError?:string;relaySaveResult?:PublishResult;relaySaved?:number;relaysReady?:boolean;pubkey?:string;busy:boolean;relays:RelaySetting[];source:RelaySource;notice?:string;error?:string;follow:FollowState;server:ServerState}
const initial=():AccountState=>({relayMode:'app',busy:false,relaysReady:false,relays:defaultSettings(),source:'default',follow:{status:'idle',keys:[]},server:{status:'idle'}});
interface Ports {nosskey?:()=>Promise<Extension>;canConfigureRelays?:()=>boolean;publishRelays?:Publish;restoreTimeline?:(owner:string,signal:AbortSignal)=>Promise<TimelineCache|undefined>;applyTimeline?:(cache:TimelineCache)=>void;diagnostic?:Diagnostic;provider:()=>Extension|undefined;preferences:Preferences;setRelays:(value:RelaySetting[])=>void;query:AccountQuery}
export class AccountController {
  private state=initial();private listeners=new Set<()=>void>();private epoch=0;
  private signer?:Signer;private signerProvider?:Extension;private nosskeyPending=false;
  private cacheTimer?:ReturnType<typeof setTimeout>;
  private lifetime=new AbortController();private followAbort?:AbortController;private serverAbort?:AbortController;
  readonly errors:CommunicationHistory;
  private relayRetry?:{owner:string;tags:string;event:Note;result?:PublishResult};
  constructor(private ports:Ports){this.errors=new CommunicationHistory({load:key=>ports.preferences.communicationErrors(key),save:(key,rows)=>ports.preferences.saveCommunicationErrors(key,rows)});}
  getSnapshot=()=>this.state;
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};};
  private publish(update:Partial<AccountState>){this.state={...this.state,...update};this.listeners.forEach(fn=>fn());}
  private reset(){this.signer=undefined;this.signerProvider=undefined;this.relayRetry=undefined;clearTimeout(this.cacheTimer);this.epoch++;this.lifetime.abort();this.lifetime=new AbortController();this.followAbort?.abort();this.serverAbort?.abort();}
  private armCacheExpiry(){
    clearTimeout(this.cacheTimer);const follow=this.state.follow;if(!follow.provisional||!follow.verifiedAt||follow.streamExpired)return;
    const epoch=this.epoch;this.cacheTimer=setTimeout(()=>{if(epoch===this.epoch&&this.state.follow.provisional)this.publish({follow:{...this.state.follow,status:'error',streamExpired:true,error:'保存済みフォローリストの暫定購読期限を過ぎました。表示済み投稿は閲覧できます。'}});},Math.max(0,follow.verifiedAt+FOLLOW_MAX_AGE-Date.now()));this.cacheTimer.unref?.();
  }
  private provider(){const provider=this.ports.provider();if(!provider||typeof provider.getPublicKey!=='function')throw Error('NIP-07対応のブラウザー拡張が見つかりません。');return provider;}
  getSigner=():Extension|undefined=>{
    const {pubkey,method='nip07'}=this.state;if(!pubkey)return;
    const raw=method==='nip07'?this.ports.provider():undefined;
    if(method==='nip07'&&!raw)return;
    if(!this.signer||raw!==this.signerProvider){
      const epoch=this.epoch;this.signerProvider=raw;
      this.signer=createSigner({method,pubkey},async()=>{if(method==='nip07')return raw!;if(!this.ports.nosskey)throw Error('NossKeyを利用できません。');return this.ports.nosskey();},()=>epoch===this.epoch&&this.state.pubkey===pubkey&&(this.state.method??'nip07')===method&&(method!=='nip07'||this.ports.provider()===raw));
    }return this.signer;
  };
  private signingProvider(){const p=this.getSigner();if(!p)throw Error('署名機能が見つかりません。');return p;}
  private clearMarker(){try{this.ports.preferences.clearSession();return undefined;}catch{return 'ログイン情報を削除できませんでした。再読み込み時に復元される可能性があります。';}}
  restore=async()=>{const expected=this.ports.preferences.sessionInfo();if(expected&&!this.state.pubkey&&!this.state.busy)await this.authenticate(expected.pubkey,expected.method,true);};
  login=async()=>{if(this.state.busy)return;await this.authenticate();};
  loginNosskey=async()=>{if(this.state.busy)return;if(this.nosskeyPending){this.publish({error:'前のNossKey承認要求を終了してから再試行してください。'});return;}await this.authenticate(undefined,'nosskey');};
  private async authenticate(expected?:string,method:LoginMethod='nip07',restoring=false){
    this.ports.diagnostic?.('auth.start',{mode:expected?'restore':'login'});
    this.reset();const epoch=this.epoch,signal=this.lifetime.signal;
    this.errors.configure(undefined);this.state=initial();this.publish({busy:true,pendingMethod:method});this.ports.setRelays(this.state.relays);
    try{
      let provider:Extension|undefined=method==='nip07'?this.provider():undefined;
      const key=method==='nosskey'?restoring?expected!:await signerCall({method:'nosskey',getPublicKey:async()=>''},async()=>{if(!this.ports.nosskey)throw Error('NossKeyを利用できません。');this.nosskeyPending=true;try{provider=await this.ports.nosskey();signal.throwIfAborted();return await provider.getPublicKey();}finally{this.nosskeyPending=false;}},signal):await measured(this.ports.diagnostic,'auth.getPublicKey',()=>extensionCall(()=>provider!.getPublicKey(),signal));
      if(!validKey(key))throw Error('認証先から返された公開鍵が不正です。');
      if(expected&&key!==expected)throw Error('保存時と拡張のアカウントが異なります。ログインし直してください。');
      // Identity is confirmed; cached reading can proceed while relay selection is pending.
      this.errors.configure(key);this.publish({pubkey:key,method,relaysReady:false,yaminabe:this.ports.preferences.yaminabe(key)});
      const restored=(async()=>{try{const cache=await this.ports.restoreTimeline?.(key,signal);if(cache&&cache.owner===key&&cache.follow.pubkey===key&&epoch===this.epoch&&!signal.aborted){this.publish({follow:{status:'ready',event:cache.follow,keys:cache.keys,verifiedAt:cache.followVerifiedAt,provisional:true}});this.armCacheExpiry();this.ports.applyTimeline?.(cache);}}catch{/* Cache is optional; online login must still work. */}})();
      const policy=this.ports.preferences.relayPolicy(key);const manual=this.ports.preferences.manual(key);let relays=manual.relays,source:RelaySource='manual',notice=manual.notice;
      if(relays===null){
        let extension:RelaySetting[]=[];
        try{if(method==='nip07'&&typeof provider?.getRelays==='function')extension=extensionSettings(await measured(this.ports.diagnostic,'auth.getRelays',()=>extensionCall(()=>provider!.getRelays!(),signal)));}
        catch{notice='拡張のリレー設定を取得できないため、デフォルトを使用します。';}
        if(signal.aborted)return;
        if(extension.length){relays=extension;source='extension';}
        else{relays=defaultSettings();source='default';}
      }
      if(epoch!==this.epoch||signal.aborted)return;
      try{this.ports.preferences.saveSession(key,method);}catch{notice='ログイン情報を保存できません。このページ内だけでログインを維持します。';}
      this.ports.diagnostic?.('auth.relays.selected',{source,relays:relays.length,read:relays.filter(r=>r.read).length});
      await restored;if(epoch!==this.epoch||signal.aborted)return;
      const appRelays=relays;const cached=await validRelayEvent(policy?.event,key);if(epoch!==this.epoch||signal.aborted)return;
      const relayMode=policy?.mode??'app';if(relayMode==='nip65'){relays=cached?serverRelays(cached).relays:[];source='nip65';}
      this.ports.setRelays(relays);this.ports.diagnostic?.('auth.relays.applied',{source,mode:relayMode,relays:relays.length,read:relays.filter(r=>r.read).length});this.publish({pubkey:key,relays,appRelays,relayMode,source,method,pendingMethod:undefined,busy:false,relaysReady:true,notice,server:cached?{status:'ready',event:cached,...serverRelays(cached)}:{status:'idle'}});
      if(relayMode==='nip65')void this.readServer(false,true);
      void this.reloadFollows(false);
    }catch(error){if(epoch!==this.epoch||signal.aborted)return;const notice=this.clearMarker();this.publish({pubkey:undefined,yaminabe:false,method:undefined,busy:false,pendingMethod:undefined,error:error instanceof Error?error.message:'ログインできませんでした。',showNosskeyLink:!!(error as {showNosskeyLink?:boolean})?.showNosskeyLink,notice});}
  }
  setYaminabe=(value:boolean)=>{
    const key=this.state.pubkey;if(!key)return;
    try{this.ports.preferences.saveYaminabe(key,value);}
    catch{this.publish({yaminabeError:'闇鍋の設定を保存できませんでした。'});return;}
    this.publish({yaminabe:value,yaminabeError:undefined});
  };
  logout=()=>{this.errors.configure(undefined);this.reset();const notice=this.clearMarker();this.state=initial();this.publish({notice});this.ports.setRelays(this.state.relays);};
  private async checkAccount(signal:AbortSignal,key:string){
    const current=this.state.method==='nosskey'?key:await extensionCall(()=>this.provider().getPublicKey(),signal);
    if(signal.aborted||this.state.pubkey!==key)throw new DOMException('Aborted','AbortError');
    if(current!==key){this.logout();this.publish({error:'拡張のアカウントが変わりました。ログインし直してください。'});throw Error('アカウントが変更されました。');}
  }
  /** Shared signing slot: metadata reads remain independent of composer busy. */
  acquireFollowWrite=(owner:string)=>{
    if(this.state.pubkey!==owner||this.state.busy||this.state.followWriting||this.state.relaysReady===false||this.ports.canConfigureRelays&&!this.ports.canConfigureRelays())throw Error('ほかの署名・送信・設定処理の終了後に再試行してください。');
    const epoch=this.epoch;this.publish({followWriting:true});return ()=>{if(this.epoch===epoch&&this.state.pubkey===owner)this.publish({followWriting:false});};
  };
  acceptFollowEvent=async(event:Note,owner:string)=>{
    const epoch=this.epoch;if(this.state.pubkey!==owner||event.kind!==3||event.pubkey!==owner||!await verifiedEvent(event)||isExpired(event))return false;
    if(epoch!==this.epoch||this.state.pubkey!==owner)return false;
    if(latestEvent(this.state.follow.event,event,owner,3)?.id!==event.id)return false;
    this.followAbort?.abort();this.publish({follow:{status:'ready',event:structuredClone(event),keys:followKeys(event),verifiedAt:Date.now()}});this.armCacheExpiry();return true;
  };
  acceptMissingFollows=(owner:string)=>{if(this.state.pubkey===owner&&!this.state.follow.event){this.followAbort?.abort();this.publish({follow:{status:'missing',keys:[]}});return true;}return false;};
  /** Legacy API delegates to the same local-only save path. */
  saveRelays=async(value:RelaySetting[])=>{const ok=await this.saveRelaySettings('app',value);if(!ok&&this.state.relaySaveError)this.publish({error:this.state.relaySaveError});};
  cancelRelayEditing=()=>{if(this.state.busy)return;this.relayRetry=undefined;this.serverAbort?.abort();this.publish({relaySaveError:undefined,relaySaveResult:undefined,server:{...this.state.server,status:this.state.server.event?'ready':'idle'}});};
  // Sync changes the local source only. Never publish or edit the NIP-65 list.
  restoreRelaySettings=async(key:string,mode:RelayMode,app:RelaySetting[],signal:AbortSignal)=>{
    const current=()=>!signal.aborted&&this.state.pubkey===key&&this.state.followWriting&&!this.state.busy;
    if(!current())return false;
    let event=await validRelayEvent(this.state.server.event,key);
    if(!current())return false;
    if(mode==='nip65'&&this.state.relayMode!=='nip65'){
      try{
        const result=await this.ports.query(key,10002,signal);
        const remote=await validRelayEvent(result.event,key);
        if(remote)event=latestEvent(event,remote,key,10002);
      }catch{/* A verified local NIP-65 list can still be used. */}
    }
    if(!current())return false;
    const missing=mode==='nip65'&&!event;
    if(missing&&JSON.stringify(app)===JSON.stringify(this.state.appRelays))return false;
    const source=missing?this.state.relayMode??'app':mode;
    const relays=source==='app'?app:event?serverRelays(event).relays:this.state.relays;
    this.commitRelaySettings(key,source,app,relays,event);
    return !missing;
  };
  private commitRelaySettings(key:string,mode:RelayMode,app:RelaySetting[],relays:RelaySetting[],event?:Note){
      this.ports.preferences.saveRelayPolicy(key,{version:1,mode,app,event});
      const changed=relayFingerprint(relays)!==relayFingerprint(this.state.relays),changedRead=readRelayFingerprint(relays)!==readRelayFingerprint(this.state.relays);if(changedRead)this.followAbort?.abort();if(changed)this.ports.setRelays(relays);
      this.publish({relays:changed?relays:this.state.relays,appRelays:app,relayMode:mode,source:mode==='nip65'?'nip65':'manual',server:event?{status:'ready',event,...serverRelays(event)}:this.state.server,relaySaveError:undefined,relaySaved:(this.state.relaySaved??0)+1,notice:undefined});
      this.relayRetry=undefined;if(changedRead)void this.reloadFollows(false);return true;
  }
  saveRelaySettings=async(mode:RelayMode,value:RelaySetting[]):Promise<boolean>=>{
    if(this.state.followWriting){this.publish({relaySaveError:'フォロー更新の署名・送信処理の終了後に保存してください。'});return false;}
    const key=this.state.pubkey;if(!key||this.state.busy||this.state.followWriting||!['app','nip65'].includes(mode))return false;if(this.ports.canConfigureRelays&&!this.ports.canConfigureRelays()){this.publish({relaySaveError:'投稿・アップロード・署名処理の終了を待ってから保存してください。'});return false;}
    const epoch=this.epoch,signal=this.lifetime.signal;this.serverAbort?.abort();let phase='validation';this.publish({busy:true,relaySaveError:undefined,relaySaveResult:undefined,error:undefined,server:{...this.state.server,status:this.state.server.event?'ready':'idle'}});
    const current=()=>epoch===this.epoch&&!signal.aborted&&this.state.pubkey===key;
    try{
      const relays=editableRelays(value);phase='auth';await this.checkAccount(signal,key);if(!current())return false;
      let event:Note|undefined=await validRelayEvent(this.state.server.event,key),result:PublishResult|undefined;
      if(mode==='nip65'){
        const unchanged=event&&relayFingerprint(serverRelays(event).relays)===relayFingerprint(relays);
        if(!unchanged){
          phase='validation';const base=relayTemplate(relays,event),tags=JSON.stringify(base.tags);let retry=this.relayRetry;
          if(retry?.owner!==key||retry.tags!==tags)retry=undefined;
          if(retry&&event&&retry.event.created_at<event.created_at)throw Error('サーバーの新しいリレー設定を確認し、編集内容を再確認してください。');
          if(!retry){phase='sign';const extension=this.signingProvider();if(!extension.signEvent)throw Error('NIP-07署名機能がありません。');const signed=await signerCall(extension,()=>extension.signEvent!(structuredClone(base)),signal) as Note;
            if(!current())return false;
            if(extension!==this.getSigner()||signed?.pubkey!==key||signed.kind!==10002||signed.content!==''||signed.created_at!==base.created_at||JSON.stringify(signed.tags)!==JSON.stringify(base.tags)||isExpired(signed)||!await verifiedEvent(signed))throw Error('署名結果が一致しません。');
            await this.checkAccount(signal,key);if(!current())return false;retry={owner:key,tags,event:structuredClone(signed)};this.relayRetry=retry;
          }
          event=retry.event;phase='publish';if(!this.ports.publishRelays)throw Error('公開機能が利用できません。');
          result=retry.result?.accepted?retry.result:await this.ports.publishRelays(event,relayPublishTargets(this.state.relays,relays),signal);if(!current())return false;retry.result=result;
          this.publish({relaySaveResult:result});if(result.accepted)this.publish({server:{status:'ready',event,...serverRelays(event)}});if(!result.accepted)throw Error('どのリレーでも受理を確認できませんでした。同じイベントを再送できます。');
        }
      }
      phase='storage';const app=mode==='app'?relays:this.state.appRelays??this.state.relays;
      return this.commitRelaySettings(key,mode,app,relays,event);
    }catch(error){if(current()){const label=phase==='validation'?'入力内容':phase==='auth'?'本人確認':phase==='sign'?'署名':phase==='publish'?'公開':'ローカル設定保存';this.publish({relaySaveError:`${label}に失敗しました。${phase==='publish'?'すでに公開されている可能性があります。同じ内容で再試行できます。':phase==='storage'&&this.relayRetry?.result?.accepted?'公開済みですが、このブラウザーへの設定保存に失敗しました。再試行で署名・公開を繰り返しません。':error instanceof Error?error.message:''}`});}return false;}
    finally{if(current())this.publish({busy:false});}
  };
  reloadSettings=async()=>{if(this.state.pubkey&&!this.state.busy)await this.authenticate(this.state.pubkey,this.state.method,true);};
  useExtensionDefaults=async()=>{
    const key=this.state.pubkey;if(!key||this.state.busy)return;
    const epoch=this.epoch;this.publish({busy:true,error:undefined});
    try{await this.checkAccount(this.lifetime.signal,key);if(this.state.pubkey!==key||epoch!==this.epoch)return;this.ports.preferences.clear(key);await this.authenticate(key,this.state.method,true);}
    catch(error){if(this.state.pubkey===key&&epoch===this.epoch)this.publish({error:error instanceof Error?error.message:'設定を読み込めませんでした。'});}
    finally{if(epoch===this.epoch)this.publish({busy:false});}
  };
  reloadFollows=async(check=true)=>{
    const key=this.state.pubkey;if(!key)return;
    this.followAbort?.abort();const controller=new AbortController();this.followAbort=controller;
    const signal=AbortSignal.any([controller.signal,this.lifetime.signal]),epoch=this.epoch;
    const previous=this.state.follow;
    this.publish({follow:{...previous,status:'loading',error:undefined}});this.armCacheExpiry();
    try{
      if(check)await this.checkAccount(signal,key);
      const result=await this.ports.query(key,3,signal);
      if(signal.aborted||epoch!==this.epoch)return;
      if(!result.event&&!result.complete)throw Error(result.total===0?'readリレーが0件のため、フォローリストを取得できません。':'フォローリストを取得できませんでした。未登録かどうかは判断できません。');
      const held=this.state.follow.event??previous.event;const event=result.event?latestEvent(held,result.event,key,3):held;
      this.ports.diagnostic?.('follow.confirmed',{found:!!event,authors:event?followKeys(event).length:0,complete:result.complete,retained:!result.event&&!!previous.event});
      this.publish({follow:event?{status:'ready',event,keys:followKeys(event),verifiedAt:result.event?Date.now():previous.verifiedAt,provisional:!result.event&&previous.provisional,streamExpired:!result.event&&this.state.follow.streamExpired,partial:!result.complete}:{status:'missing',keys:[]}});this.armCacheExpiry();
    }catch(error){if(!signal.aborted&&epoch===this.epoch)this.publish({follow:{...this.state.follow,streamExpired:this.state.follow.streamExpired,status:'error',error:error instanceof Error?error.message:'取得に失敗しました。'}});}
  };
  readServer=async(check=true,auto=false)=>{
    const key=this.state.pubkey;if(!key||this.state.busy)return;
    this.serverAbort?.abort();const controller=new AbortController();this.serverAbort=controller;
    const signal=AbortSignal.any([controller.signal,this.lifetime.signal]),epoch=this.epoch,previous=this.state.server;
    this.publish({server:{...previous,status:'loading',error:undefined}});
    try{
      if(check)await this.checkAccount(signal,key);const result=await this.ports.query(key,10002,signal);if(signal.aborted||epoch!==this.epoch)return;
      if(!result.event&&!result.complete)throw Error('サーバーのリレーリストを取得できません。キャッシュと現在の接続先を維持します。');
      const event=result.event?latestEvent(previous.event,result.event,key,10002):previous.event;
      if(!event){this.publish({server:{status:'missing'}});return;}
      const parsed=serverRelays(event);this.publish({server:{status:'ready',event,...parsed,partial:!result.complete}});
      if(await validRelayEvent(event,key)){
        if(signal.aborted||epoch!==this.epoch)return;
        try{this.ports.preferences.saveRelayPolicy(key,{version:1,mode:this.state.relayMode??'app',app:this.state.appRelays??this.state.relays,event});}catch{/* Auxiliary cache failure does not erase a successfully fetched event. */}
        if(auto&&this.state.relayMode==='nip65'&&relayFingerprint(parsed.relays)!==relayFingerprint(this.state.relays)){const changedRead=readRelayFingerprint(parsed.relays)!==readRelayFingerprint(this.state.relays);this.ports.setRelays(parsed.relays);this.publish({relays:parsed.relays,source:'nip65'});if(changedRead)void this.reloadFollows(false);}
      }
    }catch(error){if(!signal.aborted&&epoch===this.epoch)this.publish({server:{...previous,status:'error',error:error instanceof Error?error.message:'取得に失敗しました。'}});}
  };
  applyServer=async(value:RelaySetting[],eventId:string)=>{
    if(this.state.server.status!=='ready'||this.state.server.event?.id!==eventId)return;
    await this.saveRelays(value);
  };
  suspend=()=>{this.errors.flush();const retry=this.relayRetry;this.reset();this.relayRetry=retry;this.publish({busy:false,followWriting:false,follow:{...this.state.follow,status:this.state.follow.event?'ready':'idle'},server:{...this.state.server,status:this.state.server.event?'ready':'idle'}});};
  dispose=()=>{this.reset();this.errors.dispose();this.listeners.clear();};
}
