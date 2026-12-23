import {latestEvent} from '../account/events';
import {targetAddressKey} from '../post/addressTarget';
import {MAX_EVENT_BYTES} from '../nostr/config';
import {signerCall} from '../account/signer';
import type {AccountController} from '../account/controller';
import type {Publish} from '../nostr/publish';
import {isExpired} from 'rx-nostr';
import {verifiedEvent} from '../nostr/validation';
import type {Note} from '../timeline/store';
import type {AccountQueryResult} from '../nostr/replaceable';
import {EMOJI_LIMITS,listCoordinates,emojiCoordinate,eventEmojis,setMatches,mergeEmojis,type CustomEmoji} from './data';
export type EmojiQuery=(owner:string,kind:10030|30030,signal:AbortSignal,identifier?:string)=>Promise<AccountQueryResult>;
export interface EmojiStorage {clear?:(owner:string)=>void;load:(owner:string)=>unknown;save:(owner:string,events:readonly Note[])=>void}
export interface EmojiState {owner?:string;loading:boolean;emojis:readonly CustomEmoji[];sets:number;status:'idle'|'restored'|'loaded'|'limited'|'error';message?:string}
/** Manual bounded transaction; keep previous valid definitions on incomplete network or storage failure. */
export class CustomEmojiStore{
 private state:EmojiState={loading:false,emojis:[],sets:0,status:'idle'};private events:Note[]=[];private listeners=new Set<()=>void>();private epoch=0;private job?:AbortController;private network='';private hydration=Promise.resolve();private expiry?:ReturnType<typeof setTimeout>;
 constructor(private query:EmojiQuery,private storage:EmojiStorage,private write?:{account:AccountController;publish:Publish}){}
 subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};};getSnapshot=()=>this.state;ready=()=>this.hydration;
 private update(v:Partial<EmojiState>){this.state={...this.state,...v};this.listeners.forEach(fn=>fn());}
 cancel=()=>{this.retry=undefined;this.epoch++;this.job?.abort();this.job=undefined;if(this.state.loading)this.update({loading:false});};
 configure(owner?:string,network=''){if(owner===this.state.owner&&network===this.network)return;const changed=owner!==this.state.owner;this.cancel();this.network=network;if(!changed)return;clearTimeout(this.expiry);this.events=[];this.confirmed=undefined;this.update({owner,emojis:[],sets:0,status:'idle',message:undefined});if(!owner)return;const epoch=this.epoch;this.hydration=(async()=>{try{const events=await this.validate(this.storage.load(owner),owner);if(this.epoch===epoch&&this.state.owner===owner){this.events=events;this.apply(events,'restored');}}catch{if(this.epoch===epoch)this.update({message:'保存済みのカスタム絵文字を復元できませんでした。'});}})();}
 private async validate(raw:unknown,owner:string){if(!Array.isArray(raw)||raw.length>EMOJI_LIMITS.sets+1||new TextEncoder().encode(JSON.stringify(raw)).length>EMOJI_LIMITS.bytes)throw Error('cache bounds');const events:Note[]=[];for(const e of raw){if(e&&[10030,30030].includes(e.kind)&&!isExpired(e)&&await verifiedEvent(e))events.push(e);}const roots=events.filter(e=>e.kind===10030&&e.pubkey===owner);if(roots.length!==1)return [];const root=roots[0],refs=listCoordinates(root).slice(0,EMOJI_LIMITS.sets);return [root,...events.filter(e=>e.kind===30030&&refs.some(c=>setMatches(e,c))).sort((a,b)=>b.created_at-a.created_at||a.id.localeCompare(b.id)).filter((e,i,all)=>all.findIndex(x=>x.pubkey===e.pubkey&&x.tags.find(t=>t[0]==='d')?.[1]===e.tags.find(t=>t[0]==='d')?.[1])===i)];}
 private apply(events:Note[],status:EmojiState['status'],message?:string){clearTimeout(this.expiry);const expirations=events.filter(e=>!isExpired(e)).flatMap(e=>e.tags.filter(t=>t[0]==='expiration'&&/^\d+$/.test(t[1])).map(t=>Number(t[1])*1000-Date.now()+1)).filter(ms=>ms>0&&Number.isSafeInteger(ms));if(expirations.length){this.expiry=setTimeout(()=>this.apply(this.events,this.state.status,this.state.message),Math.min(...expirations,2147483647));(this.expiry as unknown as {unref?:()=>void}).unref?.();}const valid=events.filter(e=>!isExpired(e));if(!valid.some(e=>e.kind===10030)){this.update({emojis:[],sets:0,status,message});return;}const values=mergeEmojis(...valid.map(e=>eventEmojis(e,e.kind===30030?`30030:${e.pubkey}:${e.tags.find(t=>t[0]==='d')![1]}`:undefined)));this.update({emojis:values,sets:valid.filter(e=>e.kind===30030).length,status,message});}
 loaded=()=>this.events.some(e=>e.kind===10030&&!isExpired(e));
 clearLocal=(owner:string)=>{
  if(owner!==this.state.owner||this.state.loading)return false;
  if(this.storage.clear)this.storage.clear(owner);else this.storage.save(owner,[]);
  this.cancel();this.events=[];this.confirmed=undefined;this.apply([],'idle');return true;
 };
 available=()=>this.events.some(e=>e.kind===10030&&!isExpired(e))?mergeEmojis(...this.events.filter(e=>!isExpired(e)).map(e=>eventEmojis(e,e.kind===30030?`30030:${e.pubkey}:${e.tags.find(t=>t[0]==='d')![1]}`:undefined))):[];
 load=async(requireList=false)=>{const requestedOwner=this.state.owner,requestedEpoch=this.epoch;if(!requestedOwner||this.state.loading)return;await this.hydration;const owner=this.state.owner;if(!owner||owner!==requestedOwner||this.epoch!==requestedEpoch||this.state.loading)return;const epoch=++this.epoch,job=new AbortController();this.job=job;const timer=setTimeout(()=>job.abort(),45000);this.update({loading:true,message:undefined});try{const root=await this.query(owner,10030,job.signal);job.signal.throwIfAborted();if(requireList&&!root.event)throw Error('絵文字リストを取得できませんでした。');
   if(!root.event&&(!root.complete||!root.total||root.responded!==root.total||root.limited||root.invalidOnly))throw Error(this.reason(root));
   const events:Note[]=[];
   let limited=!!root.limited,retained=false;
   if(root.event){
    if(root.event.kind!==10030||root.event.pubkey!==owner||isExpired(root.event)||!await verifiedEvent(root.event))throw Error('絵文字リストが不正です。');
    let list=root.event;
    for(const prior of [this.confirmed,this.events[0]]){
     if(prior&&!isExpired(prior))list=latestEvent(prior,list,owner,10030)!;
    }
    retained=list.id!==root.event.id;
    events.push(list);
    const refs=listCoordinates(list);
    limited ||=refs.length>EMOJI_LIMITS.sets;
    // Keep a single subscription slot per relay. Each positive result has a short grace.
    for(const c of refs.slice(0,EMOJI_LIMITS.sets)){
     job.signal.throwIfAborted();
     const ref=emojiCoordinate(c)!,result=await this.query(ref.pubkey,30030,job.signal,ref.identifier);
     limited ||=!!result.limited;
     const prior=this.events.find(e=>setMatches(e,c)&&!isExpired(e));
     const candidate=result.event;
     if(candidate&&(!setMatches(candidate,c)||isExpired(candidate)||!await verifiedEvent(candidate)))throw Error('絵文字セットの座標・署名が不正です。');
     const set=candidate?latestEvent(prior,candidate,ref.pubkey,30030):prior;
     if(!set)throw Error(result.complete?'参照された絵文字セットを取得できませんでした。':this.reason(result));
     retained ||=set.id!==candidate?.id;
     events.push(set);
     if(new TextEncoder().encode(JSON.stringify(events)).length>EMOJI_LIMITS.bytes)throw Error('絵文字キャッシュの容量上限です。');
    }
   }
   job.signal.throwIfAborted();
 if(this.epoch!==epoch||owner!==this.state.owner)return;const rawCount=events.reduce((n,e)=>n+e.tags.filter(t=>t[0]==='emoji').length,0);limited ||=rawCount>EMOJI_LIMITS.emojis;this.storage.save(owner,events);this.confirmed=undefined;this.retry=undefined;this.events=events;this.apply(events,retained||limited?'limited':'loaded',retained?'一部の絵文字は保持済みのデータを使用しています。':limited?'件数上限まで読み込みました。':'読み込みが完了しました。');
 }catch(e){if(this.epoch===epoch)this.update({status:'error',message:job.signal.aborted?'読み込みを中止しました（45秒上限）。':e instanceof Error?e.message:'読み込めませんでした。'});}finally{clearTimeout(timer);if(this.epoch===epoch){this.job=undefined;this.update({loading:false});}}};
 private retry?:{base?:string;key:string;event:Note};
 private confirmed?:Note;
 registered=(key:string)=>{
  const root=this.confirmed??this.events[0];
  return !!root&&!isExpired(root)&&root.tags.some(t=>t[0]==='a'&&t[1]===key);
 };
 add=async(set:Note)=>{
  const {owner,loading}=this.state,ports=this.write;
  if(!owner||loading||!ports||set.kind!==30030)return;
  const {account,publish}=ports,job=new AbortController(),signal=job.signal;
  const epoch=this.epoch;
  this.job=job;this.update({loading:true});
  const snapshot=account.getSnapshot(),urls=snapshot.relays.filter(r=>r.write).map(r=>r.url);
  const off=account.subscribe(()=>{
   const next=account.getSnapshot();
   if(next.pubkey!==owner||next.method!==snapshot.method||JSON.stringify(next.relays)!==JSON.stringify(snapshot.relays))job.abort();
  });
  let release:(()=>void)|undefined;
  const current=()=>{signal.throwIfAborted();if(this.epoch!==epoch||account.getSnapshot().pubkey!==owner)throw Error();};
  let failure='絵文字セットの追加に失敗しました';
  const read=async()=>{
   failure='絵文字リストを確認できませんでした';
   const r=await this.query(owner,10030,signal);current();
   const e=r.event;
   // A verified original is positive evidence even if another relay timed out.
   // Only unanimous, untruncated absence permits creating a new list.
   if(r.invalidOnly||r.invalidReason)throw Error();
   if(e){
    if(e.kind!==10030||e.pubkey!==owner||isExpired(e)||!await verifiedEvent(e))throw Error();
   }else if(!r.complete||!r.total||r.responded!==r.total||r.limited||r.reason)throw Error();
   current();
   failure='保持済みの絵文字リストと同じ版または新しい版を確認できませんでした';
   for(const previous of [this.confirmed,this.events[0]]){
    if(previous&&!isExpired(previous)&&(!e||latestEvent(previous,e,owner,10030)?.id!==e.id))throw Error();
   }
   // Keep the last verified original even on conflict or signer rejection.
   // Never treat a later missing response as permission to overwrite it.
   this.confirmed=e;
   return e;
  };
  try{
   await this.hydration;current();
   const key=targetAddressKey(set);
   if(!key||isExpired(set)||!await verifiedEvent(set))throw Error();
   current();release=account.acquireFollowWrite(owner);
   const root=await read();current();
   const duplicate=!!root&&listCoordinates(root).includes(key);
   let saved=root;
   if(!duplicate){
    if(!urls.length)return 'writeリレーが設定されていません';
    failure='絵文字リストの署名に失敗しました';
    const signer=account.getSigner();
    const checkSigner=async()=>{
     current();
     if(!signer?.signEvent||account.getSigner()!==signer||await signerCall(signer,()=>signer.getPublicKey(),signal)!==owner)throw Error();
     current();
    };
    await checkSigner();
    const tags=[...(root?.tags??[]),['a',key]],content=root?.content??'';
    const now=Math.floor(Date.now()/1000),created_at=Math.max(now,(root?.created_at??0)+1);
    const draft={kind:10030,created_at,tags,content};
    if(created_at>now+600)return '絵文字リストの更新日時を確認してください';
    if(new TextEncoder().encode(JSON.stringify(draft)).length>MAX_EVENT_BYTES-320)return '絵文字リストのサイズが上限を超えます';
    const retry=this.retry;
    if(retry&&retry.base===root?.id&&retry.key===key&&!isExpired(retry.event))saved=retry.event;
    else{
     const signed=await signerCall(signer!,()=>signer!.signEvent!(structuredClone(draft)),signal) as Note;
     if(signed.kind!==10030||signed.pubkey!==owner||signed.created_at!==created_at||signed.content!==content||
       JSON.stringify(signed.tags)!==JSON.stringify(tags)||!await verifiedEvent(signed))throw Error();
     saved={...draft,pubkey:owner,id:signed.id,sig:signed.sig};
    }
    current();
    const latest=await read();current();
    if(latest?.id!==root?.id){this.retry=undefined;return '絵文字リストが更新されました。再度お試しください';}
    failure='署名したアカウントを確認できませんでした';
    await checkSigner();
    failure='絵文字セットの公開に失敗しました';
    if(isExpired(saved)||isExpired(set))throw Error();
    this.retry={base:root?.id,key,event:saved};
    if(!(await publish(saved,urls,signal)).accepted)throw Error();
   }
   current();if(!saved)throw Error();
   this.retry=undefined;this.confirmed=saved;
   const result=duplicate?'この絵文字セットは追加済みです':'絵文字セットを追加しました';
   try{
    const refs=listCoordinates(saved);
    const next=[saved];
    let limited=refs.length>EMOJI_LIMITS.sets;
    for(const c of refs.slice(0,EMOJI_LIMITS.sets)){
     const best=[set,...this.events.slice(1)].filter(e=>setMatches(e,c)&&!isExpired(e)).sort((a,b)=>b.created_at-a.created_at||a.id.localeCompare(b.id))[0];
     if(best)next.push(best);else limited=true;
    }
    if(next.reduce((n,e)=>n+e.tags.filter(t=>t[0]==='emoji').length,0)>EMOJI_LIMITS.emojis)limited=true;
    if(new TextEncoder().encode(JSON.stringify(next)).length>EMOJI_LIMITS.bytes)throw Error();
    // A full picker must never evict a previous definition to admit the new set.
    if(limited){
     const merged=mergeEmojis(...next.map(e=>eventEmojis(e,e.kind===30030?targetAddressKey(e):undefined)));
     if(this.state.emojis.some(old=>!merged.some(e=>e.shortcode===old.shortcode&&e.url===old.url&&e.coordinate===old.coordinate)))return result+'（容量上限のため端末は変更していません）';
    }
    this.storage.save(owner,next);this.events=next;
    this.apply(next,limited?'limited':'loaded',limited?'一部の絵文字を反映できませんでした。設定から再読み込みしてください。':result);
    return limited?result+'（一部未反映）':result;
   }catch{return result+'（端末への保存に失敗しました）';}
  }catch{if(this.epoch===epoch)return failure;}
  finally{off();release?.();if(this.epoch===epoch){this.job=undefined;this.update({loading:false});}}
 };
 private reason(r:AccountQueryResult){return r.reason==='limit'?'リレーの取得上限により絵文字を読み込めませんでした。':r.reason==='unavailable'?'利用できるreadリレーがありません。':r.reason==='timeout'?'絵文字取得がタイムアウトしました。':r.reason==='rejected'?'リレーが絵文字取得を拒否しました。':r.invalidOnly?'有効な絵文字イベントがありません。':'絵文字取得が未完了です。以前のキャッシュを維持します。';}
}
