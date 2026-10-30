import type {ErrorSink} from '../communication/history';
import {createRxBackwardReq,Nip11Registry,type RxNostr} from 'rx-nostr';
import {Subscription} from 'rxjs';
import {planTimeline,MAX_REQ_BYTES,FALLBACK_REQ_BYTES,type RelayLimits} from './timelinePlan';
import type {ReactionQuery} from '../reaction/store';
import type {Note} from '../timeline/store';
import {validKey} from '../account/preferences';
import {isEventId} from '../post/reply';
let sequence=0;
export function ownReactionBudget(authors:readonly string[],limits:RelayLimits){
 const plan=planTimeline(authors,limits),parts=plan.error?0:plan.parts.length,max=limits.max_subscriptions;
 const incoming=!plan.error&&(max===undefined||parts+4<=max)?1:0;
 // Preserve the existing follow capacity, recipient stream and THREE transient slots.
 return max===undefined||parts+incoming+4<=max;
}
/** One finite query per read relay, sequential reaction/deletion phases; no new sockets pool. */
export function ownReactionQuery(rx:RxNostr,context:()=>{owner?:string;authors:readonly string[]},timeoutMs=8000,report?:ErrorSink):ReactionQuery{
 return async(owner,targets,known,signal)=>{
  signal.throwIfAborted();if(!validKey(owner)||context().owner!==owner)throw Error('account');
  const ids=[...new Set(targets.filter(isEventId))].slice(0,50),urls=Object.keys(rx.getDefaultRelays({filter:'read-all'}));
  if(!ids.length)return {events:[],complete:true};
  const events=new Map<string,Note>(),infoCache=new Map<string,RelayLimits>(),counts=new Map<string,number>();let complete=!!urls.length,notice:string|undefined=urls.length?undefined:'readリレーがないため状態を取得できません。',bytes=0;
  const remember=(e:Note)=>{if(events.has(e.id))return;const size=new TextEncoder().encode(JSON.stringify(e)).length;if(events.size>=512||bytes+size>512*1024){complete=false;notice='リアクション取得上限の範囲で復元しています。';return;}bytes+=size;events.set(e.id,e);};
  // Bound relay fanout as well as concurrent subscriptions. Settings themselves are unchanged.
  for(const phase of [7,5] as const){
  const phaseIds=phase===7?ids:[...new Set([...known,...[...events.values()].filter(e=>e.kind===7).map(e=>e.id)])].slice(0,512);
  if(!phaseIds.length)continue;
  for(let offset=0;offset<urls.length;offset+=4){await Promise.all(urls.slice(offset,offset+4).map(async url=>{
   let timer:ReturnType<typeof setTimeout>|undefined;
   const info=infoCache.has(url)?{limitation:infoCache.get(url)}:Nip11Registry.get(url)??await Promise.race([Nip11Registry.getOrFetch(url),new Promise<undefined>(r=>{timer=setTimeout(()=>r(undefined),1500);})]);clearTimeout(timer);signal.throwIfAborted();
   const limits=info?.limitation??{};infoCache.set(url,limits);
   if(!ownReactionBudget(context().authors,limits)){report?.(owner,'relay-limit',url,'reaction');complete=false;notice='購読枠が不足するリレーでは、自分のリアクション復元を省略しています。';return;}
   const maxBytes=Math.min(limits.max_message_length??FALLBACK_REQ_BYTES,MAX_REQ_BYTES),limit=typeof limits.max_limit==='number'&&Number.isFinite(limits.max_limit)?Math.max(0,Math.min(200,Math.floor(limits.max_limit))):200;
   if(limit<1){report?.(owner,'relay-limit',url,'reaction');complete=false;notice='リレーのmax_limit制約により状態を復元できません。';return;}
   const query=async(kind:7|5,values:readonly string[])=>{
    for(let start=0;start<values.length;){
     signal.throwIfAborted();const count=counts.get(url)??0;if(count>=16){complete=false;notice='リレーへの問い合わせ回数上限内で状態を復元しています。';return;}counts.set(url,count+1);const id=`o${(++sequence).toString(36)}`,subId=id+':0';
     const base={kinds:[kind],authors:[owner],'#e':[] as string[],limit};let chunk:string[]=[];
     for(const value of values.slice(start)){const next=[...chunk,value];if(new TextEncoder().encode(JSON.stringify(['REQ',subId,{...base,'#e':next}])).length>maxBytes)break;chunk=next;}
     if(!chunk.length||limits.max_subid_length!==undefined&&subId.length>limits.max_subid_length){report?.(owner,'relay-limit',url,'reaction');complete=false;notice='リレーのREQサイズ制約により状態を一部取得できません。';return;}
     start+=chunk.length;
     await new Promise<void>((resolve,reject)=>{
      const group=new Subscription(),req=createRxBackwardReq(id);let done=false,count=0;
      const finish=(error?:unknown)=>{if(done)return;done=true;clearTimeout(wait);signal.removeEventListener('abort',cancel);group.unsubscribe();error?reject(error):resolve();};
      const cancel=()=>finish(new DOMException('Aborted','AbortError'));
      const wait=setTimeout(()=>{complete=false;report?.(owner,'fetch-timeout',url,'reaction');notice='リアクション状態の取得が一部タイムアウトしました。';finish();},timeoutMs);
      signal.addEventListener('abort',cancel,{once:true});
      group.add(rx.createAllMessageObservable().subscribe(packet=>{if(new URL(packet.from).href===new URL(url).href&&'subId'in packet&&packet.subId===subId&&packet.type==='CLOSED'){complete=false;notice='リレーにリアクション状態の取得を拒否されました。';finish();}}));
      group.add(rx.use(req,{on:{relays:[url]}}).subscribe({next:({event})=>{
       if(event.kind!==kind||event.pubkey!==owner)return;
       if(kind===7&&!event.tags.some(t=>t[0]==='e'&&chunk.includes(t[1]))||kind===5&&!event.tags.some(t=>t[0]==='e'&&chunk.includes(t[1])))return;
       if(++count>limit){complete=false;notice='リレーの履歴取得上限内で状態を復元しています。';finish();return;}remember(event);
      },complete:()=>queueMicrotask(()=>{if(count>=limit){complete=false;notice='リレーの履歴取得上限内で状態を復元しています。';}finish();}),error:()=>{complete=false;notice='リアクション状態を一部取得できませんでした。';finish();}}));
      req.emit({...base,'#e':chunk});req.over();
     });
    }
   };
   await query(phase,phaseIds);
  }));}}

  return {events:[...events.values()],complete,notice};
 };
}
