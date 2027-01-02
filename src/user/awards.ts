import {isExpired} from 'rx-nostr';
import type {AccountController} from '../account/controller';
import type {Diagnostic} from '../diagnostics';
import {signerCall} from '../account/signer';
import {muteCipherHash} from '../mute/data';
import {verifiedEvent} from '../nostr/validation';
import type {Publish} from '../nostr/publish';
import type {Note} from '../timeline/store';
import {awardPair} from './award';
import {describe,type Badge,type BadgePair} from './badges';
import {appendAward,definition,listed,membership,newest,readList,resolveListed,type Query} from './awardLists';

type Draft={kind:number;content:string;tags:string[][]};
export class Awards {
 private job=new AbortController();
 private get signal(){return this.job.signal;}
 private listeners=new Set<()=>void>();
 private revision=0;
 subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};};
 snapshot=()=>this.revision;
 private emit=()=>{if(!this.signal.aborted){this.revision++;this.listeners.forEach(fn=>fn());}};
 private started=false;
 private profileFailure?:string;
 private resolving=new Set<string>();
 private source?:Note;
 private entries?:Map<string,string[]>;
 private definitions=new Map<string,Note>();
 private tried=new Set<string>();
 private known=new Map<string,Note>();
 private existing=new Map<string,Note>();
 private opened=new Set<string>();
 private direct=new Set<string>();
 private timer?:ReturnType<typeof setTimeout>;
 private running=false;
 private expiryTimer?:ReturnType<typeof setTimeout>;
 private retry?:{base?:string;key:string;event:Note};
 busy=false;
 notice='';
 published='';
 constructor(readonly owner:string,private account:AccountController,private query:Query,private publish:Publish,
  private timeline:(events:Note[],fresh?:string)=>void,private allowed:(n:Note)=>boolean,
  private diagnostic?:Diagnostic){}
 stop(){this.job.abort();clearTimeout(this.timer);clearTimeout(this.expiryTimer);this.timeline([]);}
 private check(){
  this.signal.throwIfAborted();
  if(this.account.getSnapshot().pubkey!==this.owner)throw Error();
 }
 private get profileKey(){return 'nosquerade.publishedBadges.'+this.owner;}
 private async profile(){
  let target='公開バッジ一覧';
  this.profileFailure=undefined;
  try{
   const source=await readList(this.query,this.owner,this.signal,this.source);
   target='公開バッジ一覧の参照セット・登録内容';
   const entries=await membership(this.query,this.owner,source,this.signal);
   this.check();this.source=source;this.entries=entries;
  }catch(error){
   this.entries=undefined;
   this.profileFailure=target;
   this.diagnostic?.('awards.profile.failure',{stage:target});
   throw error;
  }
 }
 private async checkInitialProfile(){
  if(this.started||this.signal.aborted)return;
  this.started=true;this.busy=true;
  try{
    try{
     const saved=JSON.parse(localStorage.getItem(this.profileKey)??'null');
     if(saved?.kind===10008&&saved.pubkey===this.owner&&await verifiedEvent(saved)&&!isExpired(saved))this.source=saved;
    }catch{/* A corrupt public snapshot cannot become a write source. */}
    this.check();
    await this.profile();
  }catch{/* profileFailure identifies the read to retry. */}
  finally{this.busy=false;this.refresh();}
 }
 private async send(base:Note|undefined,draft:Draft,guard:()=>Promise<void>){
  this.check();
  const signer=this.account.getSigner(),urls=this.account.getSnapshot().relays.filter(r=>r.write).map(r=>r.url);
  if(!signer?.signEvent||!urls.length)throw Error();
  const identity=async()=>{
   if(this.account.getSigner()!==signer||await signerCall(signer,()=>signer.getPublicKey(),this.signal)!==this.owner)throw Error();
   this.check();
  };
  await identity();
  const key=muteCipherHash(JSON.stringify(draft));
  let event=this.retry?.key===key&&this.retry.base===base?.id?this.retry.event:undefined;
  if(!event){
   const created_at=Math.max(Math.floor(Date.now()/1000),(base?.created_at??0)+1);
   const candidate={...draft,created_at};
   if(created_at>Date.now()/1000+600||new TextEncoder().encode(JSON.stringify(candidate)).length>65000)throw Error();
   event=await signerCall(signer,()=>signer.signEvent!(structuredClone(candidate)),this.signal) as Note;
   if(!await verifiedEvent(event)||isExpired(event)||event.pubkey!==this.owner||event.kind!==draft.kind||
    event.content!==draft.content||event.created_at!==created_at||JSON.stringify(event.tags)!==JSON.stringify(draft.tags))throw Error();
   event={...candidate,id:event.id,sig:event.sig,pubkey:this.owner};
   this.retry={base:base?.id,key,event};
  }
  await identity();
  const latest=await readList(this.query,this.owner,this.signal,base);
  if(latest?.id!==base?.id)throw Error();
  await guard();this.check();
  if(this.account.getSigner()!==signer)throw Error();
  const result=await this.publish(event,urls,this.signal);
  if(!result.accepted)throw Error();
  this.check();this.retry=undefined;
  return event;
 }
 private recognized(e:Note){
  const p=awardPair(e,this.owner),def=p&&this.definitions.get(p.coordinate);
  return !!(p&&def&&!isExpired(def)&&this.entries&&listed(e,def,this.owner,this.entries.get(p.coordinate)??[],this.existing));
 }
 status=(e:Note)=>{
  const p=awardPair(e,this.owner);
  if(!this.owner||!p||isExpired(e)||!this.known.has(e.id))return;
  if(this.recognized(e))return 'received';
  if(!this.entries||this.entries.has(p.coordinate)||!this.badge(e))return this.problem(e)?'unavailable':'checking';
  return 'open';
 };
 canAccept(e:Note){return this.status(e)==='open';}
 problem(e:Note){
  const p=awardPair(e,this.owner);
  if(!p||!this.owner||!this.known.has(e.id)||this.recognized(e))return;
  if(this.profileFailure)return this.profileFailure;
  if(!this.badge(e)){
   const exhausted=this.tried.has(p.coordinate)||this.tried.size>=1152||this.definitions.size>=512;
   return exhausted&&!this.resolving.has(p.coordinate)?'バッジの定義':undefined;
  }
  const ids=this.entries?.get(p.coordinate);
  if(ids)return ids.some(id=>this.resolving.has(id)||!this.existing.has(id)&&!this.tried.has(id)&&this.existing.size<640&&this.tried.size<1152)?undefined:'登録済みの授与';
 }
 async retryCheck(e:Note){
  const p=awardPair(e,this.owner);
  const problem=this.problem(e);
  if(!p||this.busy||this.signal.aborted||!this.allowed(e)||!problem)return;
  this.busy=true;this.emit();
  try{
   this.check();
   if(!this.entries||this.entries.has(p.coordinate)){
    await this.profile();
    for(const id of this.entries?.get(p.coordinate)??[])if(!this.existing.has(id))this.tried.delete(id);
   }
   if(!this.badge(e))this.tried.delete(p.coordinate);
  }catch{/* Keep the public list unavailable until a successful read. */}
  finally{this.busy=false;this.refresh();}
 }
 badge(e:Note):Badge|undefined{
  const p=awardPair(e),def=p&&this.definitions.get(p.coordinate);
  if(p&&def&&!isExpired(def))return describe(p,def);
 }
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
  const rows=[...this.direct].flatMap(id=>this.known.get(id)??[]).filter(e=>!isExpired(e)).sort(newest);
  this.expire();this.timeline(rows.slice(0,32),fresh);this.emit();this.schedule();
 }
 async offer(e:Note,history=true,direct=false,rendered=!direct){
  if(this.signal.aborted||!awardPair(e,direct?this.owner:undefined)||isExpired(e))return;
  if(this.known.get(e.id)!==e&&(!await verifiedEvent(e)||this.signal.aborted))return;
  const firstView=rendered&&!this.opened.has(e.id)&&this.allowed(e);
  if(!firstView&&this.known.has(e.id)&&(!direct||this.direct.has(e.id)))return;
  if(this.known.size>=128&&!this.known.has(e.id)){
   const drop=[...this.known.values()].sort(newest).at(-1)!;
   this.opened.delete(drop.id);
   this.direct.delete(drop.id);this.known.delete(drop.id);this.existing.delete(drop.id);
  }
  this.known.set(e.id,e);this.existing.set(e.id,e);
  if(direct)this.direct.add(e.id);
  if(firstView){
   this.opened.add(e.id);
   if(this.owner&&awardPair(e,this.owner))void this.checkInitialProfile();
  }
  this.refresh(history?undefined:e.id);
 }
 private schedule(){
  if(!this.opened.size||this.timer||this.running||this.signal.aborted)return;
  this.timer=setTimeout(()=>{this.timer=undefined;void this.drain();},50);
 }
 private async drain(){
  this.running=true;
  try{
   while(!this.signal.aborted){
    const pairs=new Map<string,BadgePair>(),ids=new Set<string>();
    for(const e of this.known.values()){
     const p=awardPair(e);
     if(!p||!this.allowed(e)||!this.opened.has(e.id))continue;
     if(!this.tried.has(p.coordinate)&&(!this.definitions.has(p.coordinate)||isExpired(this.definitions.get(p.coordinate)!))&&this.definitions.size<512)pairs.set(p.coordinate,p);
     if(this.owner&&awardPair(e,this.owner))for(const id of this.entries?.get(p.coordinate)??[])if(!this.existing.has(id)&&!this.tried.has(id)&&this.existing.size<640)ids.add(id);
     if(pairs.size>=12||ids.size>=12)break;
    }
    if(!pairs.size&&!ids.size||this.tried.size>=1152)break;
    const batch=[...ids].slice(0,12);
    for(const key of [...pairs.keys(),...batch]){this.tried.add(key);this.resolving.add(key);}
    if(pairs.size)try{
     for(const [k,e] of await definition(this.query,[...pairs.values()],this.signal))this.definitions.set(k,e);
    }catch{}
    if(batch.length)try{
     for(const e of await resolveListed(this.query,this.owner,batch,this.signal))this.existing.set(e.id,e);
    }catch{}
    this.resolving.clear();this.refresh();
   }
  }finally{this.running=false;}
 }
 async accept(e:Note){
  if(this.busy||!this.allowed(e)||!this.canAccept(e))return;
  this.busy=true;this.emit();
  let release:(()=>void)|undefined;
  try{
   this.check();
   release=this.account.acquireFollowWrite(this.owner);
   await this.profile();
   const pair=awardPair(e,this.owner)!;
   if(!this.canAccept(e))throw Error();
   const event=await this.send(this.source,appendAward(this.source,pair),async()=>{
    const current=await membership(this.query,this.owner,this.source,this.signal);
    if(current.has(pair.coordinate)||!this.canAccept(e))throw Error();
   });
   this.source=event;
   try{localStorage.setItem(this.profileKey,JSON.stringify(event));}catch{/* Already published; retain in memory. */}
   this.entries!.set(pair.coordinate,[e.id]);this.published=event.id;
   this.notice='バッジを受け取りました';this.refresh();
  }catch{this.notice='バッジを受け取れませんでした';}
  finally{release?.();this.busy=false;this.refresh();}
 }
}
