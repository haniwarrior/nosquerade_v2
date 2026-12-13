import {bookmarkPreference,saveBookmarkPreference} from './preferences';
import {latestEvent} from '../account/events';
import {isExpired} from 'rx-nostr';
import type {AccountController} from '../account/controller';
import {signerCall,signerCryptoCall} from '../account/signer';
import type {Extension} from '../account/nip07';
import type {AccountQuery,AccountQueryResult} from '../nostr/replaceable';
import type {Diagnostic} from '../diagnostics';
import type {Publish} from '../nostr/publish';
import type {Note} from '../timeline/store';
import {privateTags,cipherScheme,decryptedMuteCache,readDecryptedMuteCache,type DecryptedMuteCache} from '../mute/data';
import {MuteDatabase,type MuteStorage} from '../mute/database';
import {bookmarkTag,bookmarks,validBookmark,type Bookmark} from './data';
export interface BookmarkState {owner?:string;busy:boolean;loaded:boolean;legacy:boolean;rows:Bookmark[];privateSave:boolean;error?:string;storageError?:string;notice?:string}
interface Base {event?:Note;tags:string[][]}
interface Retry {owner:string;key:string;remove:boolean;privateSave:boolean;base?:string;signed:Note;tags:string[][]}
/** No subscription/fetch on configure: all reads are explicit user operations. */
export class BookmarkController{
 private state:BookmarkState={busy:false,loaded:false,legacy:false,rows:[],privateSave:true};private listeners=new Set<()=>void>();private epoch=0;private job?:AbortController;private off:()=>void;private fingerprint='';private pending=new Set<Promise<unknown>>();private retry?:Retry;private cache?:{event:Note;decrypted?:DecryptedMuteCache};private recent:string[]=[];private readNotice?:string;
 page=0;search='';scroll=0;normalPage=0;normalScroll=0;
 constructor(readonly account:AccountController,private query:AccountQuery,private publish:Publish,private storage:MuteStorage=new MuteDatabase(undefined,'nosquerade-bookmarks',500,10003),private preferences:Storage|undefined=globalThis.localStorage,private diagnostic?:Diagnostic){
  const configure=()=>{const a=account.getSnapshot(),fingerprint=JSON.stringify([a.pubkey,a.method,a.relaysReady,a.relays]);if(fingerprint===this.fingerprint)return;this.fingerprint=fingerprint;this.cancel();this.retry=undefined;this.cache=undefined;this.recent=[];this.page=0;this.search='';this.scroll=0;this.normalPage=0;this.normalScroll=0;const pref=bookmarkPreference(this.preferences,a.pubkey),privateSave=pref.privateSave;this.recent=pref.order;this.set({owner:a.pubkey,busy:false,loaded:false,legacy:false,rows:[],privateSave});};
  configure();this.off=account.subscribe(configure);
 }
 subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};};getSnapshot=()=>this.state;
 private set(s:BookmarkState){this.state=s;this.listeners.forEach(fn=>fn());}
 setPrivate=(privateSave:boolean)=>{if(!this.state.owner)return;try{saveBookmarkPreference(this.preferences,{owner:this.state.owner,privateSave,order:this.recent});this.set({...this.state,privateSave,error:undefined});}catch{this.set({...this.state,error:'保存範囲の設定を端末へ保存できませんでした。'});}};
 cancel=()=>{this.epoch++;this.job?.abort();this.job=undefined;if(this.state.busy)this.set({...this.state,busy:false});};
 private track<T>(call:()=>Promise<T>){const p=Promise.resolve().then(call);this.pending.add(p);void p.then(()=>this.pending.delete(p),()=>this.pending.delete(p));return p;}
 /** Absence is stronger evidence than a usable original: never create from failed reads. */
 private async latest(owner:string,signal:AbortSignal,kind:10003|30001=10003,mode:'view'|'update'='update'){
  if(this.cache?.event.pubkey!==owner||this.cache.event.kind!==kind){
   try{const stored=await this.storage.read(owner,signal) as {owner?:string;event?:Note;decrypted?:DecryptedMuteCache};const event=stored?.owner===owner?await validBookmark(stored.event,owner,kind):undefined;signal.throwIfAborted();if(event)this.cache={event,decrypted:stored.decrypted};}catch{signal.throwIfAborted();}
  }
  let r:AccountQueryResult;try{r=await this.query(owner,kind,signal,kind===30001?'bookmark':undefined);}catch{signal.throwIfAborted();r={complete:false,responded:0,total:0,reason:'unavailable'};}
  signal.throwIfAborted();let verified:Note|undefined,invalid=false;
  try{verified=r.event?await validBookmark(r.event,owner,kind):undefined;invalid=!!r.event&&!verified;}catch{invalid=true;}signal.throwIfAborted();
  const held=this.cache?.event,retained=held&&held.pubkey===owner&&held.kind===kind&&!isExpired(held)?held:undefined;
  const event=verified?latestEvent(retained,verified,owner,kind):retained;
  const complete=r.complete&&r.responded>0&&r.responded===r.total&&!r.limited&&!r.invalidOnly&&!r.invalidReason&&!invalid;
  this.diagnostic?.('bookmarks.query',{kind,mode,complete,responded:r.responded,total:r.total,limited:!!r.limited,remote:!!verified,retained:!!retained,invalid:invalid||!!r.invalidOnly||!!r.invalidReason,reason:r.reason});
  for(const relay of r.relays??[])this.diagnostic?.('bookmarks.relay',{kind,mode,relay:relay.url,status:relay.status});
  // Viewing can retain verified data even when every current destination fails.
  if(mode==='view'&&event){this.readNotice=complete?undefined:verified?'一部のリレーから取得したリストを表示しています。':'保持済みのリストを表示しています。今回の取得では全取得先を確認できませんでした。';return event;}
  // Existing updates need current network evidence, not just an offline cache.
  if(event&&!invalid&&!r.invalidOnly&&!r.invalidReason&&(verified||r.responded>0)){this.readNotice=complete?undefined:'一部のリレーから取得したリストを表示しています。';return event;}
  if(!event&&complete){this.readNotice=undefined;return undefined;}
  throw Error(mode==='view'?'ブックマークリストを取得できませんでした。リレーの応答と接続状態を確認してください。':event?'最新のブックマークを再確認できないため更新を中止しました。既存リストは変更していません。':'ブックマークリストが未登録であることを確認できないため、新規作成を中止しました。');
 }
 private async tags(event:Note|undefined,owner:string,provider:Extension,signal:AbortSignal){
  if(!event?.content)return [];
  if(this.cache?.event.id!==event.id){try{const value=await this.storage.read(owner,signal) as {owner?:string;event?:Note;decrypted?:DecryptedMuteCache};if(value?.owner===owner&&value.event?.id===event.id&&await validBookmark(value.event,owner,event.kind)){signal.throwIfAborted();this.cache={event:value.event,decrypted:value.decrypted};}}catch{signal.throwIfAborted();}}
  if(this.cache?.event.id===event.id&&this.cache.decrypted){try{return readDecryptedMuteCache(this.cache.decrypted,event,event.kind);}catch{this.cache=undefined;}}
  const scheme=cipherScheme(event.content),crypto=scheme==='nip44'?provider.nip44:provider.nip04;if(!crypto?.decrypt)throw Error('非公開ブックマークを復号できません。対応するSignerが必要です。');
  const plaintext=await signerCryptoCall(provider,()=>this.track(()=>crypto.decrypt!(owner,event.content)),signal);signal.throwIfAborted();const tags=privateTags(plaintext);this.cache={event,decrypted:decryptedMuteCache(event,tags)};return tags;
 }
 private async adopt(base:Base,legacy=false,notice?:string){const owner=this.state.owner;if(base.event&&base.event.pubkey!==owner)return;this.set({...this.state,loaded:true,legacy,notice,storageError:undefined,rows:bookmarks(base.event?.tags??[],base.tags,this.recent)});if(!base.event||legacy)return;const event=base.event;this.cache={event,...(event.content?{decrypted:decryptedMuteCache(event,base.tags)}:{})};try{await this.storage.write({version:1,owner:owner!,event,savedAt:Date.now(),decrypted:this.cache.decrypted});}catch{if(this.state.owner===owner)this.set({...this.state,storageError:'取得結果を端末へ保存できませんでした。Nostr上のデータは変更しません。'});}}
 private async run<T>(operation:(owner:string,provider:Extension,signal:AbortSignal,check:()=>void)=>Promise<T>):Promise<T>{
  if(this.state.busy||this.pending.size)throw Error('前のブックマーク操作が終了するまでお待ちください。');const a=this.account.getSnapshot(),owner=a.pubkey,provider=this.account.getSigner();if(!owner||!provider||a.relaysReady===false||a.relayMode==='nip65'&&!a.server.event&&['idle','loading'].includes(a.server.status)){const error='ログインとリレー設定の復元を確認してください。';this.set({...this.state,error});throw Error(error);}
  const epoch=++this.epoch,job=new AbortController();this.job=job;const check=()=>{if(job.signal.aborted||epoch!==this.epoch||owner!==this.account.getSnapshot().pubkey||provider!==this.account.getSigner())throw new DOMException('Aborted','AbortError');};let release:(()=>void)|undefined;
  this.set({...this.state,busy:true,error:undefined});
  try{release=this.account.acquireFollowWrite(owner);const result=await operation(owner,provider,job.signal,check);check();return result;}catch(e){if(epoch===this.epoch&&!job.signal.aborted)this.set({...this.state,error:e instanceof Error?e.message:'ブックマーク操作に失敗しました。'});throw e;}finally{if(this.pending.size)void Promise.allSettled([...this.pending]).then(()=>release?.());else release?.();if(this.job===job){this.job=undefined;this.set({...this.state,busy:false});}}
 }
 load=()=>this.run(async(owner,provider,signal,check)=>{let event=await this.latest(owner,signal,10003,'view'),legacy=false;if(!event){event=await this.latest(owner,signal,30001,'view');legacy=!!event;}const notice=this.readNotice;check();const tags=await this.tags(event,owner,provider,signal);check();await this.adopt({event,tags},legacy,notice);});
 add=(tag:string[])=>this.update(tag,false);
 remove=(row:Bookmark)=>this.update([row.key.startsWith('a:')?'a':'e',row.key.slice(2)],true);
 private update=(tag:string[],remove:boolean)=>this.run(async(owner,provider,signal,check)=>{
  tag=structuredClone(tag);const savePrivate=this.state.privateSave,target=bookmarkTag(tag);if(!target)throw Error('ブックマークの参照が不正です。');if(!provider.signEvent)throw Error('署名機能を確認してください。');const urls=this.account.getSnapshot().relays.filter(r=>r.write).map(r=>r.url);if(!urls.length)throw Error('write有効リレーがありません。');
  const identity=async()=>{if(await signerCall(provider,()=>provider.getPublicKey(),signal)!==owner)throw Error('署名アカウントが変更されました。');check();};await identity();const base=await this.latest(owner,signal);check();
  if(!base&&await this.latest(owner,signal,30001))throw Error('旧kind:30001は読み取り専用です。自動移行や上書きは行いません。');
  let cached=this.retry?.owner===owner&&this.retry.key===target.key&&this.retry.remove===remove&&(remove||this.retry.privateSave===savePrivate)?this.retry:undefined;
  if(cached&&base?.id!==cached.base&&base?.id!==cached.signed.id){this.retry=undefined;throw Error('ブックマークに新しい版があります。古いイベントは再送しません。');}
  if(cached&&base?.id===cached.signed.id){await this.adopt({event:base,tags:cached.tags});this.retry=undefined;return remove?'ブックマークを解除しました':'ブックマークに登録しました';}
  let signed=cached?.signed,tags=cached?.tags;
  if(!signed){
   const original=await this.tags(base,owner,provider,signal);check();const match=(t:readonly string[])=>bookmarkTag(t)?.key===target.key,exists=[...(base?.tags??[]),...original].some(match);
   if(!remove&&exists||remove&&!exists){await this.adopt({event:base,tags:original});return remove?'ブックマークを解除しました':'既に登録されています';}
   const publicTags=remove?(base?.tags??[]).filter(t=>!match(t)):[...(base?.tags??[]),...(!savePrivate?[tag]:[])];tags=remove?original.filter(t=>!match(t)):[...original,...(savePrivate?[tag]:[])];let content=base?.content??'';
   if(JSON.stringify(tags)!==JSON.stringify(original)){if(!provider.nip44?.encrypt)throw Error('NIP-44暗号化に対応していないため保存できません。');const plain=JSON.stringify(tags);privateTags(plain);content=await signerCryptoCall(provider,()=>this.track(()=>provider.nip44!.encrypt!(owner,plain)),signal);check();if(cipherScheme(content)!=='nip44'||content===base?.content)throw Error('暗号化結果を確認できません。');}
   if((await this.latest(owner,signal))?.id!==base?.id)throw Error('署名前にブックマークが変更されました。再度お試しください。');check();await identity();
   const now=Math.floor(Date.now()/1000),created_at=Math.max(now,(base?.created_at??0)+1);if(created_at>now+600)throw Error('リストの日時が未来すぎます。');const template={kind:10003,created_at,tags:publicTags,content};if(new TextEncoder().encode(JSON.stringify(template)).length>64512)throw Error('ブックマークリストが64KiB上限を超えます。');
   const value=await signerCall(provider,()=>this.track(()=>provider.signEvent!(structuredClone(template))),signal) as Note;check();if(!await validBookmark(value,owner)||value.created_at!==created_at||value.content!==content||JSON.stringify(value.tags)!==JSON.stringify(publicTags))throw Error('署名結果が要求と一致しません。');check();signed=structuredClone(value);this.retry={owner,key:target.key,remove,privateSave:savePrivate,base:base?.id,signed,tags};
  }
  await identity();const fresh=await this.latest(owner,signal);check();if(fresh?.id!==base?.id&&fresh?.id!==signed.id){this.retry=undefined;throw Error('署名中に新しい版が見つかりました。古いリストは公開しません。');}
  if(!(await this.publish(signed,urls,signal)).accepted)throw Error('受理を確認できませんでした。同じ署名済みイベントで再試行できます。');check();
  if(!remove){this.recent=[target.key,...this.recent.filter(k=>k!==target.key)].slice(0,512);try{this.recent=saveBookmarkPreference(this.preferences,{owner,privateSave:this.state.privateSave,order:this.recent});}catch{}}
  await this.adopt({event:signed,tags:tags!});check();this.retry=undefined;return remove?'ブックマークを解除しました':'ブックマークに登録しました';
 });
 dispose=()=>{this.cancel();this.off();this.storage.close();this.listeners.clear();this.cache=undefined;};
}
