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
export interface AccountState {relaysReady?:boolean;pubkey?:string;busy:boolean;relays:RelaySetting[];source:RelaySource;notice?:string;error?:string;follow:FollowState;server:ServerState}
const initial=():AccountState=>({busy:false,relaysReady:false,relays:defaultSettings(),source:'default',follow:{status:'idle',keys:[]},server:{status:'idle'}});
interface Ports {restoreTimeline?:(owner:string,signal:AbortSignal)=>Promise<TimelineCache|undefined>;applyTimeline?:(cache:TimelineCache)=>void;diagnostic?:Diagnostic;provider:()=>Extension|undefined;preferences:Preferences;setRelays:(value:RelaySetting[])=>void;query:AccountQuery}
export class AccountController {
  private state=initial();private listeners=new Set<()=>void>();private epoch=0;
  private cacheTimer?:ReturnType<typeof setTimeout>;
  private lifetime=new AbortController();private followAbort?:AbortController;private serverAbort?:AbortController;
  constructor(private ports:Ports){}
  getSnapshot=()=>this.state;
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};};
  private publish(update:Partial<AccountState>){this.state={...this.state,...update};this.listeners.forEach(fn=>fn());}
  private reset(){clearTimeout(this.cacheTimer);this.epoch++;this.lifetime.abort();this.lifetime=new AbortController();this.followAbort?.abort();this.serverAbort?.abort();}
  private armCacheExpiry(){
    clearTimeout(this.cacheTimer);const follow=this.state.follow;if(!follow.provisional||!follow.verifiedAt||follow.streamExpired)return;
    const epoch=this.epoch;this.cacheTimer=setTimeout(()=>{if(epoch===this.epoch&&this.state.follow.provisional)this.publish({follow:{...this.state.follow,status:'error',streamExpired:true,error:'保存済みフォローリストの暫定購読期限を過ぎました。表示済み投稿は閲覧できます。'}});},Math.max(0,follow.verifiedAt+FOLLOW_MAX_AGE-Date.now()));this.cacheTimer.unref?.();
  }
  private provider(){const provider=this.ports.provider();if(!provider||typeof provider.getPublicKey!=='function')throw Error('NIP-07対応のブラウザー拡張が見つかりません。');return provider;}
  private clearMarker(){try{this.ports.preferences.clearSession();return undefined;}catch{return 'ログイン情報を削除できませんでした。再読み込み時に復元される可能性があります。';}}
  restore=async()=>{const expected=this.ports.preferences.session();if(expected&&!this.state.pubkey&&!this.state.busy)await this.authenticate(expected);};
  login=async()=>{if(this.state.busy)return;await this.authenticate();};
  private async authenticate(expected?:string){
    this.ports.diagnostic?.('auth.start',{mode:expected?'restore':'login'});
    this.reset();const epoch=this.epoch,signal=this.lifetime.signal;
    this.state=initial();this.publish({busy:true});this.ports.setRelays(this.state.relays);
    try{
      const provider=this.provider();const key=await measured(this.ports.diagnostic,'auth.getPublicKey',()=>extensionCall(()=>provider.getPublicKey(),signal));
      if(!validKey(key))throw Error('拡張から返された公開鍵が不正です。');
      if(expected&&key!==expected)throw Error('保存時と拡張のアカウントが異なります。ログインし直してください。');
      // Identity is confirmed; cached reading can proceed while relay selection is pending.
      this.publish({pubkey:key,relaysReady:false});
      const restored=(async()=>{try{const cache=await this.ports.restoreTimeline?.(key,signal);if(cache&&cache.owner===key&&cache.follow.pubkey===key&&epoch===this.epoch&&!signal.aborted){this.publish({follow:{status:'ready',event:cache.follow,keys:cache.keys,verifiedAt:cache.followVerifiedAt,provisional:true}});this.armCacheExpiry();this.ports.applyTimeline?.(cache);}}catch{/* Cache is optional; online login must still work. */}})();
      const manual=this.ports.preferences.manual(key);let relays=manual.relays,source:RelaySource='manual',notice=manual.notice;
      if(relays===null){
        let extension:RelaySetting[]=[];
        try{if(typeof provider.getRelays==='function')extension=extensionSettings(await measured(this.ports.diagnostic,'auth.getRelays',()=>extensionCall(()=>provider.getRelays!(),signal)));}
        catch{notice='拡張のリレー設定を取得できないため、デフォルトを使用します。';}
        if(signal.aborted)return;
        if(extension.length){relays=extension;source='extension';}
        else{relays=defaultSettings();source='default';}
      }
      if(epoch!==this.epoch||signal.aborted)return;
      try{this.ports.preferences.saveSession(key);}catch{notice='ログイン情報を保存できません。このページ内だけでログインを維持します。';}
      this.ports.diagnostic?.('auth.relays.selected',{source,relays:relays.length,read:relays.filter(r=>r.read).length});
      await restored;if(epoch!==this.epoch||signal.aborted)return;
      this.ports.setRelays(relays);this.publish({pubkey:key,relays,source,busy:false,relaysReady:true,notice});
      void this.reloadFollows(false);
    }catch(error){if(epoch!==this.epoch||signal.aborted)return;const notice=this.clearMarker();this.publish({busy:false,error:error instanceof Error?error.message:'ログインできませんでした。',notice});}
  }
  logout=()=>{this.reset();const notice=this.clearMarker();this.state=initial();this.publish({notice});this.ports.setRelays(this.state.relays);};
  private async checkAccount(signal:AbortSignal,key:string){
    const current=await extensionCall(()=>this.provider().getPublicKey(),signal);
    if(signal.aborted||this.state.pubkey!==key)throw new DOMException('Aborted','AbortError');
    if(current!==key){this.logout();this.publish({error:'拡張のアカウントが変わりました。ログインし直してください。'});throw Error('アカウントが変更されました。');}
  }
  saveRelays=async(value:RelaySetting[])=>{
    const key=this.state.pubkey;if(!key||this.state.busy)return;
    const epoch=this.epoch,signal=this.lifetime.signal;
    this.publish({busy:true,error:undefined});
    try{
      const relays=validateSettings(value);await this.checkAccount(signal,key);
      if(epoch!==this.epoch||signal.aborted)return;
      this.ports.preferences.save(key,relays); // save must succeed before switching
      this.serverAbort?.abort();this.followAbort?.abort();
      this.ports.setRelays(relays);this.publish({relays,source:'manual',notice:'公開鍵別にリレー設定を保存しました。',server:{status:'idle'},follow:{...this.state.follow,error:undefined}});
      void this.reloadFollows(false);
    }catch(error){if(epoch===this.epoch&&!signal.aborted)this.publish({error:error instanceof Error?error.message:'設定を保存できませんでした。'});}
    finally{if(epoch===this.epoch)this.publish({busy:false});}
  };
  reloadSettings=async()=>{if(this.state.pubkey&&!this.state.busy)await this.authenticate(this.state.pubkey);};
  useExtensionDefaults=async()=>{
    const key=this.state.pubkey;if(!key||this.state.busy)return;
    const epoch=this.epoch;this.publish({busy:true,error:undefined});
    try{await this.checkAccount(this.lifetime.signal,key);if(this.state.pubkey!==key||epoch!==this.epoch)return;this.ports.preferences.clear(key);await this.authenticate(key);}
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
      const event=result.event?latestEvent(previous.event,result.event,key,3):previous.event;
      this.ports.diagnostic?.('follow.confirmed',{found:!!event,authors:event?followKeys(event).length:0,complete:result.complete,retained:!result.event&&!!previous.event});
      this.publish({follow:event?{status:'ready',event,keys:followKeys(event),verifiedAt:result.event?Date.now():previous.verifiedAt,provisional:!result.event&&previous.provisional,streamExpired:!result.event&&this.state.follow.streamExpired,partial:!result.complete}:{status:'missing',keys:[]}});this.armCacheExpiry();
    }catch(error){if(!signal.aborted&&epoch===this.epoch)this.publish({follow:{...previous,streamExpired:this.state.follow.streamExpired,status:'error',error:error instanceof Error?error.message:'取得に失敗しました。'}});}
  };
  readServer=async()=>{
    const key=this.state.pubkey;if(!key)return;
    this.serverAbort?.abort();const controller=new AbortController();this.serverAbort=controller;
    const signal=AbortSignal.any([controller.signal,this.lifetime.signal]),epoch=this.epoch;
    this.publish({server:{status:'loading'}});
    try{
      await this.checkAccount(signal,key);const result=await this.ports.query(key,10002,signal);
      if(signal.aborted||epoch!==this.epoch)return;
      if(!result.event&&!result.complete)throw Error('サーバーのリレーリストを取得できませんでした。現在の設定は維持します。');
      this.publish({server:result.event?{status:'ready',event:result.event,...serverRelays(result.event),partial:!result.complete}:{status:'missing'}});
    }catch(error){if(!signal.aborted&&epoch===this.epoch)this.publish({server:{status:'error',error:error instanceof Error?error.message:'取得に失敗しました。'}});}
  };
  applyServer=async(value:RelaySetting[],eventId:string)=>{
    if(this.state.server.status!=='ready'||this.state.server.event?.id!==eventId)return;
    await this.saveRelays(value);
  };
  suspend=()=>{this.reset();this.publish({busy:false,follow:{...this.state.follow,status:this.state.follow.event?'ready':'idle'},server:{status:'idle'}});};
  dispose=()=>{this.reset();this.listeners.clear();};
}
