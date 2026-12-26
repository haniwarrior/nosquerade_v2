import {isExpired} from 'rx-nostr';
import type {AccountController} from '../account/controller';
import type {Diagnostic} from '../diagnostics';
import {signerCall,signerCryptoCall,SignerCryptoError} from '../account/signer';
import {muteCipherHash} from '../mute/data';
import {verifiedEvent} from '../nostr/validation';
import type {Publish} from '../nostr/publish';
import type {Note} from '../timeline/store';
import {awardPair,PENDING} from './award';
import {describe,type Badge,type BadgePair} from './badges';
import {PendingReadError,appendAward,definition,listed,loadCache,membership,mergeChanges,newest,pendingEvent,readList,resolveListed,saveCache,type Cache,type Query} from './awardLists';

type Draft={kind:number;content:string;tags:string[][]};
export class Awards {
 private job=new AbortController();
 private get signal(){return this.job.signal;}
 private listeners=new Set<()=>void>();
 private revision=0;
 subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};};
 snapshot=()=>this.revision;
 private emit=()=>{if(!this.signal.aborted){this.revision++;this.listeners.forEach(fn=>fn());}};
 private cache:Cache;
 private ready=false;
 private source?:Note;
 private entries?:Map<string,string[]>;
 private definitions=new Map<string,Note>();
 private tried=new Set<string>();
 private known=new Map<string,Note>();
 private existing=new Map<string,Note>();
 private fetchingHeld?:Promise<void>;
 private opened=new Set<string>();
 private direct=new Set<string>();
 private timer?:ReturnType<typeof setTimeout>;
 private running=false;
 private lastCheck?:number;
 private stage='query';
 private trace(stage:string){
  this.stage=stage;
  this.diagnostic?.('awards.pending',{stage});
 }
 private failed(error:unknown,background:boolean){
  if(this.signal.aborted)return;
  const reason=error instanceof PendingReadError?error.reason:error instanceof SignerCryptoError?error.code:'failed';
  this.diagnostic?.('awards.pending.failure',{stage:this.stage,reason,background,dirty:this.cache.dirty});
  if(reason==='partial'&&!this.cache.dirty)return;
  const key=this.stage+':'+reason+':'+this.cache.dirty;
  if(background&&this.feedback.failure===key)return;
  this.feedback.failure=key;
  if(!background)return;
  this.notice=this.cache.dirty?'保留の変更は端末に保存済みです。リレーに未同期です':
   this.stage==='decrypt'?'保留リストを復号できませんでした':
   this.stage==='merge'||reason==='invalid'?'保留リストを検証できませんでした':
   this.stage==='save'?'保留の端末保存に失敗しました':'保留リストをリレーから取得できませんでした';
 }
 private expiryTimer?:ReturnType<typeof setTimeout>;
 private retrySync?:{base?:string;hash:string;content:string};
 private retry?:{base?:string;key:string;event:Note};
 busy=false;
 notice='';
 published='';
 constructor(readonly owner:string,private account:AccountController,private query:Query,private publish:Publish,
  private timeline:(events:Note[],fresh?:string)=>void,private allowed:(n:Note)=>boolean,
  private diagnostic?:Diagnostic,private feedback:{failure?:string}={}){
  this.cache={owner,changes:{},dirty:false};
 }
 stop(){this.job.abort();clearTimeout(this.timer);clearTimeout(this.expiryTimer);this.timeline([]);}
 private check(){
  this.signal.throwIfAborted();
  if(this.account.getSnapshot().pubkey!==this.owner)throw Error();
 }
 private get profileKey(){return 'nosquerade.publishedBadges.'+this.owner;}
 private save(){
  this.check();
  try{saveCache(this.cache);}catch{this.notice='保留の端末保存に失敗しました';throw Error();}
 }
 private async pull(){
  this.trace('query');
  const previous=this.cache.event;
  const event=await readList(this.query,this.owner,true,this.signal,previous);
  this.check();
  this.trace(!event?'absent':previous?.id===event.id?'cached':'new');
  if(event&&previous?.id!==event.id){
   this.trace('decrypt');
   const signer=this.account.getSigner();
   if(!signer?.nip44?.decrypt)throw new SignerCryptoError('unsupported');
   const plain=await signerCryptoCall(signer,()=>signer.nip44!.decrypt!(this.owner,event.content),this.signal);
   this.check();
   this.trace('merge');
   if(plain.length>65535)throw Error();
   const remote=mergeChanges(JSON.parse(plain)),changes=mergeChanges(remote,this.cache.changes);
   this.trace('save');
   const next={owner:this.owner,event,hash:muteCipherHash(event.content),changes,dirty:JSON.stringify(remote)!==JSON.stringify(changes)};
   saveCache(next);this.cache=next;
  }
  this.check();this.ready=true;
  return event;
 }
 private async profile(){
  const source=await readList(this.query,this.owner,false,this.signal,this.source);
  const entries=await membership(this.query,this.owner,source,this.signal);
  this.check();this.source=source;this.entries=entries;
 }
 async start(initial=true){
  if(!this.owner||this.signal.aborted||this.busy||this.lastCheck!==undefined&&(initial||Date.now()-this.lastCheck<300000))return;
  initial=this.lastCheck===undefined;
  this.diagnostic?.('awards.pending.start',{initial});
  this.lastCheck=Date.now();this.busy=true;this.entries=undefined;this.ready=false;
  if(!initial)this.tried.clear();
  this.emit();
  try{
   if(initial){
    try{
     const saved=JSON.parse(localStorage.getItem(this.profileKey)??'null');
     if(saved?.kind===10008&&saved.pubkey===this.owner&&await verifiedEvent(saved)&&!isExpired(saved))this.source=saved;
    }catch{/* A corrupt public snapshot cannot become a write source. */}
    try{this.cache=await loadCache(this.owner);}catch{this.notice='保留の端末データを確認できませんでした';}
    this.check();this.refresh();
   }
   const results=await Promise.allSettled([this.profile(),this.pull()]);
   this.check();
   if(results[1].status==='rejected')throw results[1].reason;
   this.refresh();
   if(this.ready&&this.cache.dirty)await this.sync(true);
   this.feedback.failure=undefined;
  }catch(error){this.failed(error,true);}
  finally{this.busy=false;this.refresh();}
 }
 private async send(base:Note|undefined,draft:Draft,privateList:boolean,guard?:()=>Promise<void>){
  this.check();
  if(privateList)this.trace('identity');
  const signer=this.account.getSigner(),urls=this.account.getSnapshot().relays.filter(r=>r.write).map(r=>r.url);
  if(!signer?.signEvent||!urls.length)throw Error();
  const identity=async()=>{
   if(this.account.getSigner()!==signer||await signerCall(signer,()=>signer.getPublicKey(),this.signal)!==this.owner)throw Error();
   this.check();
  };
  await identity();
  const key=muteCipherHash(JSON.stringify(draft));
  let event=this.retry?.key===key&&this.retry.base===base?.id?this.retry.event:undefined;
  if(event&&privateList)this.trace('reuse-signature');
  if(!event){
   const created_at=Math.max(Math.floor(Date.now()/1000),(base?.created_at??0)+1);
   const candidate={...draft,created_at};
   if(created_at>Date.now()/1000+600||new TextEncoder().encode(JSON.stringify(candidate)).length>65000)throw Error();
   if(privateList)this.trace('sign');
   event=await signerCall(signer,()=>signer.signEvent!(structuredClone(candidate)),this.signal) as Note;
   if(!await verifiedEvent(event)||isExpired(event)||event.pubkey!==this.owner||event.kind!==draft.kind||
    event.content!==draft.content||event.created_at!==created_at||JSON.stringify(event.tags)!==JSON.stringify(draft.tags))throw Error();
   event={...candidate,id:event.id,sig:event.sig,pubkey:this.owner};
   this.retry={base:base?.id,key,event};
  }
  if(privateList)this.trace('identity');
  await identity();
  if(privateList)this.trace('recheck');
  const latest=await readList(this.query,this.owner,privateList,this.signal,base);
  if(latest?.id!==base?.id)throw Error();
  await guard?.();this.check();
  if(this.account.getSigner()!==signer)throw Error();
  if(privateList)this.trace('publish');
  const result=await this.publish(event,urls,this.signal);
  if(privateList)this.trace(result.accepted?'accepted':'no-ok');
  if(!result.accepted)throw Error();
  this.check();this.retry=undefined;
  return event;
 }
 private async sync(alreadyRead=false){
  if(!alreadyRead)this.ready=false;
  const base=alreadyRead?this.cache.event:await this.pull();
  if(!this.cache.dirty)return;
  const signer=this.account.getSigner(),plain=JSON.stringify(this.cache.changes);
  const hash=muteCipherHash(plain);
  const cached=this.retrySync?.hash===hash&&this.retrySync.base===base?.id?this.retrySync.content:undefined;
  this.trace(cached?'reuse-ciphertext':'encrypt');
  if(!signer?.nip44?.encrypt)throw new SignerCryptoError('unsupported');
  if(plain.length>45000)throw Error();
  const content=cached??await signerCryptoCall(signer,()=>signer.nip44!.encrypt!(this.owner,plain),this.signal);
  const draft={kind:30078,tags:[['d',PENDING]],content};
  if(!pendingEvent(draft as Note)||content===base?.content)throw Error();
  this.retrySync={hash,content,base:base?.id};
  const event=await this.send(base,draft,true);
  this.retrySync=undefined;
  this.trace('save');
  this.cache={...this.cache,event,hash:muteCipherHash(content),dirty:false};this.save();
 }
 private change(id:string,held:boolean){
  const at=Math.max(Date.now(),(this.cache.changes[id]?.at??0)+1);
  const previous=this.cache;
  this.cache={...previous,dirty:true,changes:mergeChanges(previous.changes,{[id]:{at,held}})};
  try{this.save();}catch(error){this.cache=previous;throw error;}
  this.refresh();
 }
 private recognized(e:Note){
  const p=awardPair(e,this.owner),def=p&&this.definitions.get(p.coordinate);
  return !!(p&&def&&!isExpired(def)&&this.entries&&listed(e,def,this.owner,this.entries.get(p.coordinate)??[],this.existing));
 }
 status=(e:Note)=>{
  const p=awardPair(e,this.owner);
  if(!this.owner||!p||isExpired(e)||!this.known.has(e.id))return;
  if(this.recognized(e))return 'received';
  if(this.cache.changes[e.id]?.held)return 'held';
  if(!this.ready||!this.entries||this.entries.has(p.coordinate)||!this.badge(e))return 'checking';
  return 'open';
 };
 canAccept(e:Note){
  const p=awardPair(e,this.owner);
  return !!(this.owner&&p&&this.ready&&this.entries&&!this.entries.has(p.coordinate)&&this.badge(e)&&!isExpired(e)&&this.known.has(e.id));
 }
 badge(e:Note):Badge|undefined{
  const p=awardPair(e),def=p&&this.definitions.get(p.coordinate);
  if(p&&def&&!isExpired(def))return describe(p,def);
 }
 get pending(){
  return Object.keys(this.cache.changes).filter(id=>{
   const e=this.known.get(id);return this.cache.changes[id].held&&(!e||!this.recognized(e));
  });
 }
 get held(){return this.pending.flatMap(id=>this.known.get(id)??[]).filter(e=>this.allowed(e)&&!isExpired(e)).sort(newest);}
 get next(){return [...this.known.values()].filter(e=>this.allowed(e)&&this.status(e)==='open').sort(newest)[0];}
 reconsider=()=>this.refresh();
 // One wake-up for the nearest NIP-40 expiration, not a relay poll.
 private expire(){
  clearTimeout(this.expiryTimer);
  let due=Infinity;
  for(const event of [...this.known.values(),...this.definitions.values(),...this.existing.values()]){
   const tag=event.tags.find(t=>t[0]==='expiration');
   if(tag&&/^\d+$/.test(tag[1])&&!isExpired(event))due=Math.min(due,Number(tag[1])*1000+1000);
  }
  if(Number.isFinite(due))this.expiryTimer=setTimeout(()=>this.refresh(),Math.min(2147483647,Math.max(1000,due-Date.now())));
 }
 private refresh(fresh?:string){
  if(this.signal.aborted)return;
  const rows=[...this.direct].flatMap(id=>this.known.get(id)??[]).filter(e=>this.status(e)!=='held'&&!isExpired(e)).sort(newest);
  this.expire();this.timeline(rows.slice(0,32),fresh);this.emit();this.schedule();
 }
 async offer(e:Note,history=true,direct=false,rendered=!direct){
  if(this.signal.aborted||!awardPair(e,direct?this.owner:undefined)||isExpired(e))return;
  if(rendered&&e.tags.some(t=>t[0]==='content-warning')&&!this.opened.has(e.id)){
   if(this.opened.size<512)this.opened.add(e.id);
   this.schedule();
  }
  if(this.known.get(e.id)===e&&(!direct||this.direct.has(e.id)))return;
  if(!await verifiedEvent(e)||this.signal.aborted)return;
  if(this.known.has(e.id)&&(!direct||this.direct.has(e.id)))return;
  if(this.known.size>=128&&!this.known.has(e.id)&&!this.cache.changes[e.id]?.held){
   const candidates=[...this.known.values()].sort(newest).reverse().filter(n=>!this.cache.changes[n.id]?.held);
   const drop=candidates.find(n=>this.status(n)!=='open')??candidates[0];
   if(!drop)return;
   this.direct.delete(drop.id);this.known.delete(drop.id);this.existing.delete(drop.id);
  }
  this.known.set(e.id,e);this.existing.set(e.id,e);
  if(direct)this.direct.add(e.id);
  this.refresh(history?undefined:e.id);
 }
 private schedule(){
  if(this.timer||this.running||this.signal.aborted)return;
  this.timer=setTimeout(()=>{this.timer=undefined;void this.drain();},50);
 }
 private async drain(){
  this.running=true;
  try{
   while(!this.signal.aborted){
    const pairs=new Map<string,BadgePair>(),ids=new Set<string>();
    for(const e of this.known.values()){
     const p=awardPair(e);
     if(!p||!this.allowed(e)||!this.opened.has(e.id)&&e.tags.some(t=>t[0]==='content-warning'))continue;
     if(!this.tried.has(p.coordinate)&&(!this.definitions.has(p.coordinate)||isExpired(this.definitions.get(p.coordinate)!))&&this.definitions.size<512)pairs.set(p.coordinate,p);
     for(const id of this.entries?.get(p.coordinate)??[])if(!this.existing.has(id)&&!this.tried.has(id)&&this.existing.size<640)ids.add(id);
     if(pairs.size>=12||ids.size>=12)break;
    }
    if(!pairs.size&&!ids.size||this.tried.size>=1152)break;
    const batch=[...ids].slice(0,12);
    for(const key of [...pairs.keys(),...batch])this.tried.add(key);
    if(pairs.size)try{
     for(const [k,e] of await definition(this.query,[...pairs.values()],this.signal))this.definitions.set(k,e);
    }catch{}
    if(batch.length)try{
     for(const e of await resolveListed(this.query,this.owner,batch,this.signal))this.existing.set(e.id,e);
    }catch{}
    this.refresh();
   }
  }finally{this.running=false;}
 }
 restoreHeld(){
  return this.fetchingHeld??=this.readHeld().finally(()=>{this.fetchingHeld=undefined;});
 }
 private async readHeld(){
  const missing=this.pending.filter(id=>!this.known.has(id));
  for(let i=0;i<missing.length&&!this.signal.aborted;i+=12){
   try{for(const e of await resolveListed(this.query,this.owner,missing.slice(i,i+12),this.signal))await this.offer(e,true,false,false);}
   catch{break;}
  }
 }
 async act(e:Note,hold:boolean){
  if(this.busy||!this.allowed(e)||!this.canAccept(e)||hold&&this.status(e)!=='open')return;
  this.busy=true;this.emit();
  let release:(()=>void)|undefined;
  try{
   this.check();
   release=this.account.acquireFollowWrite(this.owner);
   if(!hold){
    await this.profile();
    const pair=awardPair(e,this.owner)!;
    if(!this.canAccept(e))throw Error();
    const event=await this.send(this.source,appendAward(this.source,pair),false,async()=>{
     const current=await membership(this.query,this.owner,this.source,this.signal);
     if(current.has(pair.coordinate)||!this.canAccept(e))throw Error();
    });
    this.source=event;
    try{localStorage.setItem(this.profileKey,JSON.stringify(event));}catch{/* Already published; retain in memory. */}
    this.entries!.set(pair.coordinate,[e.id]);this.published=event.id;
    this.notice='バッジを受け取りました';this.refresh();
   }
   if(hold||this.cache.changes[e.id]?.held){
    this.change(e.id,hold);
    this.notice=hold?'バッジを保留にしました':'バッジを受け取りました';
    try{await this.sync();this.feedback.failure=undefined;}catch(error){
     this.failed(error,false);
     this.notice=this.stage==='save'?'保留の端末保存に失敗しました':
      hold?'保留を端末に保存しました。リレーに未同期です':'受け取り済みです。保留解除を端末に保存しました。リレーに未同期です';
    }
   }
  }catch{this.notice=hold?'保留を保存できませんでした':'バッジを受け取れませんでした';}
  finally{release?.();this.busy=false;this.refresh();}
 }
}
