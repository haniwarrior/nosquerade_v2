import {canonicalAddress} from '../profile/nip05';
import {recordEventSource} from '../nostr/eventSource';
import {BadgeReader,type BadgeFilter,type BadgePage} from './badges';
import {responseGrace} from '../nostr/grace';
import {addressTarget} from '../post/addressTarget';
import {DISPLAY_KINDS,eventDisplaySupported} from '../event/data';
import {GenericRepostResolver} from '../nostr/genericReposts';
import {EventRepository} from '../nostr/repository';
import {eventLookup} from '../nostr/lookup';
import {supportedPost} from '../post/comment';
import {Nip11Registry,createRxBackwardReq,createRxNostr,isExpired,type RxNostr} from 'rx-nostr';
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
 private query(kinds:number[],limit:number,until:number,signal:AbortSignal,urls=this.urls,tolerateMissing=false,evidence?:Promise<void>,progress?:(event:Note)=>void){
  return finitePage(this.rx,urls,this.timeoutMs,{authors:[this.key]},kinds,limit,until,signal,tolerateMissing,undefined,evidence,progress);
 }
 async discover(signal:AbortSignal,evidence?:Promise<void>){
  if(signal.aborted)throw new DOMException('Aborted','AbortError');if(this.discovered)return;
  if(!this.discovery||this.discovery.controller.signal.aborted){
   const controller=new AbortController();const task={controller,users:0,promise:Promise.resolve()};
   task.promise=(async()=>{const {events}=await this.query([10002],3,Math.floor(Date.now()/1000)+600,controller.signal,[...this.bootstrap],true,evidence);if(controller.signal.aborted)return;let latest:Note|undefined;for(const e of events)latest=latestEvent(latest,e,this.key,10002);this.urls=discoveryRelays(this.bootstrap,latest);this.rx.setDefaultRelays(this.urls.map(url=>({url,read:true,write:false})));this.discovered=true;})();this.discovery=task;
  }
  const task=this.discovery;task.users++;
  await new Promise<void>((resolve,reject)=>{let done=false;const finish=(error?:unknown)=>{if(done)return;done=true;signal.removeEventListener('abort',abort);if(!--task.users&&!this.discovered)task.controller.abort();error?reject(error):resolve();};const abort=()=>finish(new DOMException('Aborted','AbortError'));signal.addEventListener('abort',abort,{once:true});task.promise.then(()=>finish(),finish);});
 }
 private badgeReader?:BadgeReader;
 async badges(count:number,signal:AbortSignal,cache?:BadgePage){
  signal.throwIfAborted();
  if(cache?.owner===this.key&&cache.until>Date.now()&&cache.expires>Date.now()&&
    (cache.items.length>=count||cache.cursor===cache.pairs.length))return cache;
  await this.discover(signal);
  this.badgeReader??=new BadgeReader(this.key,async(filters,abort)=>{
   const until=Math.floor(Date.now()/1000)+600;
   const size=new TextEncoder().encode(JSON.stringify(['REQ','u'+(sequence+1)+':0',...filters.map(f=>({...f,until}))])).length;
   const urls=this.urls.filter(url=>{
    const caps=Nip11Registry.get(url)?.limitation??{};
    return caps.max_subscriptions!==0&&size<=(caps.max_message_length??65536)&&
     ('u'+(sequence+1)+':0').length<=(caps.max_subid_length??Infinity)&&
     filters.every(f=>f.limit<=(caps.max_limit??Infinity));
   });
   if(!urls.length)return {events:[],complete:false};
   const page=await finitePage(this.rx,urls,this.timeoutMs,filters,filters.flatMap(f=>f.kinds),
    filters.reduce((n,f)=>n+f.limit,0),until,abort,true);
   return {...page,complete:page.complete&&urls.length===this.urls.length};
  });
  return this.badgeReader.load(count,signal,cache);
 }
 async profile(signal:AbortSignal,address?:string,progress?:(event:Note)=>void):Promise<ProfileFetch>{
  let matched!:()=>void;
  const evidence=new Promise<void>(resolve=>{matched=resolve;});
  let latest:Note|undefined;
  const receive=(event:Note)=>{
   if(!validProfileContent(event)||latestEvent(latest,event,this.key,0)!==event)return;
   latest=event;
   progress?.(event);
   if(address&&canonicalAddress(profileInfo(event)?.nip05??'')===address)matched();
  };
  const readGroup=(urls:string[])=>this.query([0],3,Math.floor(Date.now()/1000)+600,signal,urls,true,address?evidence:undefined,receive);
  if(!address||this.discovered){
   await this.discover(signal);
   const result=await readGroup(this.urls);
   return {event:latest,complete:result.complete};
  }
  const initial=[...this.bootstrap];
  const known=new Set(initial.map(url=>new URL(url).href));
  const [first,extra]=await Promise.all([
   readGroup(initial),
   this.discover(signal,evidence).then(()=>{
    const added=this.urls.filter(url=>!known.has(new URL(url).href));
    return added.length?readGroup(added):undefined;
   }),
  ]);
  return {event:latest,complete:first.complete&&(!extra||extra.complete)};
 }
 async info(signal:AbortSignal):Promise<ProfileInfo|undefined>{const result=await this.profile(signal);return result.event?profileInfo(result.event):undefined;}
 async posts(until:number,seen:ReadonlySet<string>,signal:AbortSignal):Promise<UserPostsPage>{
  await this.discover(signal);
  return collectPage(60,until,async limit=>{
   const {events,complete}=await this.query([1,6,1111,16],limit,until,signal);
   const admission=AbortSignal.any([signal,AbortSignal.timeout(this.timeoutMs)]);
   await Promise.all(events.filter(e=>e.kind===16&&!seen.has(e.id)).map(e=>this.generic.resolve(e,admission)));signal.throwIfAborted();
   const notes=pageSelection(events.filter(e=>supportedPost(e,id=>events.find(n=>n.id===id))),seen);
   return {events,complete,notes};
  });
 }
}

export interface TimeSlice {
 initialBatch?:boolean; since:number; remaining:number; counts:Map<string,number>; limited:boolean; responded:boolean;
}
export function finitePage(rx:RxNostr,urls:string[],timeoutMs:number,filter:{authors:string[]}|{'#t':string[]}|BadgeFilter[],kinds:number[],limit:number,until:number,signal:AbortSignal,tolerateMissing=false,slice?:TimeSlice,evidence?:Promise<void>,progress?:(event:Note)=>void):Promise<{events:Note[];complete:boolean;emptyReason?:"invalid"|"partial"|"offline"}>{
  const matches=(event:Note)=>Array.isArray(filter)?filter.some(f=>f.kinds.includes(event.kind)&&
   (!f.authors||f.authors.includes(event.pubkey))&&(!f.ids||f.ids.includes(event.id))&&
   (!f['#d']||f['#d'].includes(event.tags.find(t=>t[0]==='d')?.[1]??''))):'authors' in filter?slice?event.created_at>=slice.since&&(!filter.authors.length||filter.authors.includes(event.pubkey)):event.pubkey===filter.authors[0]:event.tags.some(t=>t[0]==='t'&&t[1]===filter['#t'][0]);
  return new Promise((resolve,reject)=>{
   if(signal.aborted){reject(new DOMException('Aborted','AbortError'));return;}
   const id='u'+(++sequence),eose=new Set<string>(),req=createRxBackwardReq(id),group=new Subscription(),events=new Map<string,Note>();let done=false,bytes=0;
   let raw=false,limited=false;
   const grace=responseGrace(()=>finish());
   void evidence?.then(()=>{if(!done)grace.start();});
   const finish=(error?:Error)=>{
    if(done)return;
    done=true;grace.cancel();clearTimeout(timer);signal.removeEventListener('abort',abort);group.unsubscribe();
    if(slice){slice.responded=!!events.size||!!eose.size&&!raw;slice.limited=limited;}
    const empty=!events.size&&!('#t' in filter&&eose.size);
    if(limited&&Array.isArray(filter)&&filter.some(f=>f.kinds.includes(10008)||f.kinds.includes(30078)))events.clear();
    if(error&&(error.name==='AbortError'||!tolerateMissing&&empty))reject(error);
    else resolve({events:[...events.values()],
     ...(!events.size&&Array.isArray(filter)&&filter.some(f=>f.kinds.includes(30078))?
      {emptyReason:limited||raw?'invalid' as const:eose.size?'partial' as const:'offline' as const}:{}),
     complete:!limited&&(!raw||events.size>0)&&!error&&urls.every(url=>eose.has(new URL(url).href))});
   };
   // A direction budget can expire while verified events are waiting for peer EOSE.
   // Return that partial batch to the range reader. Navigation still cancels outright.
   const abort=()=>finish(slice&&signal.reason?.name==='TimeoutError'?signal.reason:new DOMException('Aborted','AbortError'));
   let timer:ReturnType<typeof setTimeout>|undefined;
   const startTimer=()=>{timer??=setTimeout(()=>finish(Error('取得が時間内に完了しませんでした。再試行してください。')),timeoutMs);};
   // At startup, home history can delay even the first EVENT/EOSE. The first
   // batch shares the direction deadline; positive evidence still starts grace.
   if(!slice)startTimer();
   else if(!slice.initialBatch)group.add(rx.createOutgoingMessageObservable().subscribe(({message})=>{
    if(message[0]==='REQ'&&message[1].startsWith(id+':'))startTimer();
   }));
   signal.addEventListener('abort',abort,{once:true});
   group.add(rx.createAllMessageObservable().subscribe(packet=>{if((Array.isArray(filter)||slice)&&packet.type==='EVENT'&&packet.subId.startsWith(id+':')){
     raw=true;
     const length=new TextEncoder().encode(JSON.stringify(packet.event)).length;
     if(slice){
      slice.remaining-=length;
      const count=(slice.counts.get(packet.from)??0)+1;slice.counts.set(packet.from,count);
      if(slice.remaining<0||count>limit){limited=true;finish();return;}
     }
     if(length>65536)limited=true;
    }
    if(packet.type==='EOSE'&&packet.subId.startsWith(id+':')){eose.add(new URL(packet.from).href);if(slice)grace.start();}}));
   group.add(rx.use(req,{on:{relays:urls}}).subscribe({next:({event,from})=>{
    if(!matches(event)||!kinds.includes(event.kind)||event.created_at>until||isExpired(event)||events.has(event.id))return;
    bytes+=new TextEncoder().encode(JSON.stringify(event)).length;
    if(bytes>LIST_BYTES||events.size>=limit*urls.length){limited=true;finish(Error('取得上限に達しました。'));return;}if(slice)recordEventSource(event,from);events.set(event.id,event);progress?.(event);grace.start();
   },complete:()=>queueMicrotask(()=>finish(urls.every(url=>eose.has(new URL(url).href))?undefined:Error('リレーの応答が完了しませんでした。再試行してください。'))),error:()=>finish(Error('投稿を取得できませんでした。'))}));
   req.emit(Array.isArray(filter)?filter.map(f=>({...f,until})):({...('authors' in filter&&slice&&!filter.authors.length?{}:filter),kinds,limit,until,...(slice?{since:slice.since}:{})}));req.over();
  });
 }

export type TagQuery=(tag:string,until:number,seen:ReadonlySet<string>,signal:AbortSignal)=>Promise<UserPostsPage>;
export async function tagLimits(url:string){
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  const info=Nip11Registry.get(url)??await Promise.race([
   Nip11Registry.getOrFetch(url),new Promise<undefined>(resolve=>{timer=setTimeout(()=>resolve(undefined),1500);})
  ]);
  return info?.limitation??{};
 }catch{return {};}finally{clearTimeout(timer);}
}
export function tagQuery(rx:RxNostr,read:()=>string[],timeoutMs=8000):TagQuery{
 return async(tag,until,seen,signal)=>{
  signal.throwIfAborted();
  const urls=read();
  if(!urls.length)throw Error('読み込み先のリレーがありません。');
  const limits=await Promise.all(urls.map(tagLimits));
  const filter={'#t':[tag]};
  return collectPage(PAGE_SIZE,until,async limit=>{
   signal.throwIfAborted();
   const groups=new Map<number,string[]>();
   let complete=true;
   for(const [i,url] of urls.entries()){
    const caps=limits[i],size=Math.min(limit,Math.floor(caps.max_limit??limit));
    const id='u'+(sequence+urls.length)+':0';
    const bytes=new TextEncoder().encode(JSON.stringify(['REQ',id,{...filter,kinds:DISPLAY_KINDS,limit:size,until}])).length;
    if(!(size>0)||caps.max_subscriptions===0||id.length>(caps.max_subid_length??Infinity)||bytes>(caps.max_message_length??Infinity)){
     complete=false;continue;
    }
    const group=groups.get(size)??[];group.push(url);groups.set(size,group);
   }
   const results=await Promise.allSettled([...groups].map(async([size,relays])=>{
    const page=await finitePage(rx,relays,timeoutMs,filter,DISPLAY_KINDS,size,until,signal);
    if(!page.complete||size<limit&&page.events.length>=size)complete=false;
    return page.events;
   }));
   signal.throwIfAborted();
   const merged=new Map<string,Note>();
   if(!results.some(r=>r.status==='fulfilled'))throw Error('投稿を取得できませんでした。');
   for(const result of results){
    if(result.status==='rejected'){complete=false;continue;}
    for(const note of result.value)merged.set(note.id,note);
   }
   const events=[...merged.values()];
   return {events,complete,notes:pageSelection(events.filter(e=>e.kind===30030?addressTarget(e):eventDisplaySupported(e)),seen)};
  });
 };
}

async function collectPage(initial:number,until:number,fetchPage:(limit:number)=>Promise<{events:Note[];complete:boolean;notes:Note[]}>):Promise<UserPostsPage>{
  // Inclusive until: enlarge the bounded overlap instead of subtracting a second.
  for(let limit=initial;limit<=MAX_PAGE_LIMIT;limit*=2){
   const {events,complete,notes}=await fetchPage(limit);
   const warning=complete?undefined:'一部のリレーの応答が未完了です。再試行時も同じ取得境界を使用します。';
   if(notes.length===PAGE_SIZE)return {notes,more:true,warning,nextUntil:complete?notes.at(-1)!.created_at:until};
   if(events.length<limit||initial===PAGE_SIZE&&!complete&&notes.length>0)return {notes,more:!complete,warning,nextUntil:complete?notes.at(-1)?.created_at??until:until};
  }
  throw Error('同じ時刻の投稿が取得上限に達しました。境界を飛ばさず停止しました。');
 }
