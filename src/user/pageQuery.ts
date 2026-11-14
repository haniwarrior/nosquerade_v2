import {GenericRepostResolver} from '../nostr/genericReposts';
import {EventRepository} from '../nostr/repository';
import {eventLookup} from '../nostr/lookup';
import {supportedPost} from '../post/comment';
import {createRxBackwardReq,createRxNostr,isExpired,type RxNostr} from 'rx-nostr';
import {Subscription} from 'rxjs';
import {verifiedEvent} from '../nostr/validation';
import {DEFAULT_RELAYS,LIST_BYTES} from '../nostr/config';
import {latestEvent,serverRelays} from '../account/events';
import {validProfileContent,profileInfo,type ProfileInfo} from '../profile/data';
import type {Note} from '../timeline/store';
import type {ProfileFetch} from '../profile/query';
import {validKey} from '../account/preferences';
export const PAGE_SIZE=30,MAX_PAGE_LIMIT=960;
export const orderPosts=(a:Note,b:Note)=>b.created_at-a.created_at||a.id.localeCompare(b.id);
export function pageSelection(events:readonly Note[],seen:ReadonlySet<string>){return [...new Map(events.filter(e=>!seen.has(e.id)).map(e=>[e.id,e])).values()].sort(orderPosts).slice(0,PAGE_SIZE);}
export interface UserPostsPage {notes:Note[];more:boolean;warning?:string;nextUntil?:number}
export function discoveryRelays(bootstrap:readonly string[],event?:Note){return [...new Set([...bootstrap,...(event?serverRelays(event).relays.filter(r=>r.write).map(r=>r.url):[])])].slice(0,8);}
let sequence=0;
/** Private read-only pool: never changes account relays, subscriptions or timeline state. */
export class UserPageQuery{
 private generic:GenericRepostResolver;private events:EventRepository;private rx:RxNostr;private urls:string[]=[...DEFAULT_RELAYS];private discovered=false;private discovery?:{controller:AbortController;users:number;promise:Promise<void>};
 constructor(private key:string,private timeoutMs=8000,rx?:RxNostr,private bootstrap:readonly string[]=DEFAULT_RELAYS){
  if(!validKey(key))throw Error('公開鍵が不正です。');
  this.rx=rx??createRxNostr({verifier:verifiedEvent,connectionStrategy:'lazy',disconnectTimeout:100,retry:{strategy:'off'}});
  this.events=new EventRepository(()=>undefined,eventLookup(this.rx,this.timeoutMs));this.generic=new GenericRepostResolver(this.events.getPreview,this.events.peek);
 }
 dispose(){this.discovery?.controller.abort();this.generic.dispose();this.events.dispose();this.rx.dispose();}
 private query(kinds:number[],limit:number,until:number,signal:AbortSignal,urls=this.urls,tolerateMissing=false):Promise<{events:Note[];complete:boolean}>{
  return new Promise((resolve,reject)=>{
   if(signal.aborted){reject(new DOMException('Aborted','AbortError'));return;}
   const id='u'+(++sequence),eose=new Set<string>(),req=createRxBackwardReq(id),group=new Subscription(),events=new Map<string,Note>();let done=false,bytes=0;
   const finish=(error?:Error)=>{if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',abort);group.unsubscribe();error&&(error.name==='AbortError'||!tolerateMissing&&!events.size)?reject(error):resolve({events:[...events.values()],complete:!error&&urls.every(url=>eose.has(new URL(url).href))});};
   const abort=()=>finish(new DOMException('Aborted','AbortError')),timer=setTimeout(()=>finish(Error('取得が時間内に完了しませんでした。再試行してください。')),this.timeoutMs);
   signal.addEventListener('abort',abort,{once:true});
   group.add(this.rx.createAllMessageObservable().subscribe(packet=>{if(packet.type==='EOSE'&&packet.subId.startsWith(id+':'))eose.add(new URL(packet.from).href);}));
   group.add(this.rx.use(req,{on:{relays:urls}}).subscribe({next:({event})=>{
    if(event.pubkey!==this.key||!kinds.includes(event.kind)||event.created_at>until||isExpired(event)||events.has(event.id))return;
    bytes+=new TextEncoder().encode(JSON.stringify(event)).length;
    if(bytes>LIST_BYTES||events.size>=limit*urls.length){finish(Error('取得上限に達しました。'));return;}events.set(event.id,event);
   },complete:()=>queueMicrotask(()=>finish(urls.every(url=>eose.has(new URL(url).href))?undefined:Error('リレーの応答が完了しませんでした。再試行してください。'))),error:()=>finish(Error('投稿を取得できませんでした。'))}));
   req.emit({authors:[this.key],kinds,limit,until});req.over();
  });
 }
 async discover(signal:AbortSignal){
  if(signal.aborted)throw new DOMException('Aborted','AbortError');if(this.discovered)return;
  if(!this.discovery||this.discovery.controller.signal.aborted){
   const controller=new AbortController();const task={controller,users:0,promise:Promise.resolve()};
   task.promise=(async()=>{const {events}=await this.query([10002],3,Math.floor(Date.now()/1000)+600,controller.signal,[...this.bootstrap],true);if(controller.signal.aborted)return;let latest:Note|undefined;for(const e of events)latest=latestEvent(latest,e,this.key,10002);this.urls=discoveryRelays(this.bootstrap,latest);this.rx.setDefaultRelays(this.urls.map(url=>({url,read:true,write:false})));this.discovered=true;})();this.discovery=task;
  }
  const task=this.discovery;task.users++;
  await new Promise<void>((resolve,reject)=>{let done=false;const finish=(error?:unknown)=>{if(done)return;done=true;signal.removeEventListener('abort',abort);if(!--task.users&&!this.discovered)task.controller.abort();error?reject(error):resolve();};const abort=()=>finish(new DOMException('Aborted','AbortError'));signal.addEventListener('abort',abort,{once:true});task.promise.then(()=>finish(),finish);});
 }
 async profile(signal:AbortSignal):Promise<ProfileFetch>{await this.discover(signal);const result=await this.query([0],3,Math.floor(Date.now()/1000)+600,signal,this.urls,true);let latest:Note|undefined;for(const e of result.events)if(validProfileContent(e))latest=latestEvent(latest,e,this.key,0);return {event:latest,complete:result.complete};}
 async info(signal:AbortSignal):Promise<ProfileInfo|undefined>{const result=await this.profile(signal);return result.event?profileInfo(result.event):undefined;}
 async posts(until:number,seen:ReadonlySet<string>,signal:AbortSignal):Promise<UserPostsPage>{
  await this.discover(signal);
  // Inclusive until: enlarge the bounded overlap instead of subtracting a second.
  for(let limit=60;limit<=MAX_PAGE_LIMIT;limit*=2){
   const {events,complete}=await this.query([1,6,1111,16],limit,until,signal);
   const admission=AbortSignal.any([signal,AbortSignal.timeout(this.timeoutMs)]);
   await Promise.all(events.filter(e=>e.kind===16&&!seen.has(e.id)).map(e=>this.generic.resolve(e,admission)));signal.throwIfAborted();
   const notes=pageSelection(events.filter(e=>supportedPost(e,id=>events.find(n=>n.id===id))),seen);
   const warning=complete?undefined:'一部のリレーの応答が未完了です。再試行時も同じ取得境界を使用します。';
   if(notes.length===PAGE_SIZE)return {notes,more:true,warning,nextUntil:complete?notes.at(-1)!.created_at:until};
   if(events.length<limit)return {notes,more:!complete,warning,nextUntil:complete?notes.at(-1)?.created_at??until:until};
  }
  throw Error('同じ時刻の投稿が取得上限に達しました。境界を飛ばさず停止しました。');
 }
}
