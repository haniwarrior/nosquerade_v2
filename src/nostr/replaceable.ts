import {responseGrace} from './grace';
import {PREFERENCE_ID,preferenceAddress} from '../preferenceSync/event';
import {isExpired} from 'rx-nostr';
import {ownReactionBudget} from './ownReactions';
import type {ErrorSink} from '../communication/history';
import {createRxBackwardReq,Nip11Registry,type RxNostr} from 'rx-nostr';
import {Subscription} from 'rxjs';
import type {Note} from '../timeline/store';
import {latestEvent} from '../account/events';
import {validKey} from '../account/preferences';
import type {Diagnostic} from '../diagnostics';
import {DEFAULT_RELAYS} from './config';
export interface AccountQueryResult {relays?:{url:string;status:'eose'|'closed'|'timeout'|'network'}[];invalidReason?:'invalid'|'limit';limited?:boolean;reason?:'timeout'|'rejected'|'unavailable'|'limit';invalidOnly?:boolean;event?:Note;complete:boolean;responded:number;total:number}
export type AccountQuery=(owner:string,kind:3|10002|10030|30030|10000|30000|10003|30001|30078,signal:AbortSignal,identifier?:string)=>Promise<AccountQueryResult>;
/** Collect bounded responses after the first verified candidate; never union replaceable event bodies. */
let querySequence=0;
export function replaceableQuery(rx:RxNostr,timeoutMs=8000,bootstrap:readonly string[]=DEFAULT_RELAYS,diagnostic?:Diagnostic,report?:ErrorSink,authors:()=>readonly string[]=()=>[]):AccountQuery {
  return (owner,kind,signal,identifier)=>new Promise((resolve,reject)=>{
    if(signal.aborted){reject(new DOMException('Aborted','AbortError'));return;}
    if(!validKey(owner)){reject(Error('公開鍵が不正です。'));return;}
    const read=Object.keys(rx.getDefaultRelays({filter:'read-all'}));
    // Only an explicit NIP-65 read adds bootstrap relays. A kind:3 read must
    // respect an intentionally empty read configuration.
    const preference=kind===30078,strict=preference||kind===10000||kind===30000||kind===10003||kind===30001,emoji=kind===10030||kind===30030,bounded=kind===10002||emoji||strict,filter={authors:[owner],kinds:[kind],...(kind===30030||kind===30000||kind===30001||preference?{'#d':[preference?PREFERENCE_ID:identifier??'']}:{}),limit:3,until:Math.floor(Date.now()/1000)+600};
    const requestId=`${kind===10002?'a':'ac3-'}${(querySequence+1).toString(36)}`;
    const candidates=[...new Set((kind===10002?[...bootstrap,...read]:read).map(url=>new URL(url).href))];
    const urls=(bounded?candidates.slice(0,8):candidates).filter(url=>{if(!bounded)return true;const limits=Nip11Registry.get(url)?.limitation??{};if(!ownReactionBudget(authors(),{...limits,max_subscriptions:limits.max_subscriptions===undefined?undefined:limits.max_subscriptions-1})||limits.max_limit===0||(limits.max_subid_length!==undefined&&requestId!.length+2>limits.max_subid_length)||(limits.max_message_length!==undefined&&new TextEncoder().encode(JSON.stringify(['REQ',requestId+':0',filter])).length>limits.max_message_length)){report?.(owner,'relay-limit',url,'account');return false;}return true;});
    if(!urls.length){resolve({reason:candidates.length?'limit':'unavailable',complete:false,responded:0,total:0});return;}
    const query=++querySequence,start=performance.now(),firstRaw=new Set<string>();
    diagnostic?.('account.query.start',{query,kind,relays:urls.length,timeoutMs});
    const req=createRxBackwardReq(requestId),subscriptions=new Subscription();
    const counts=new Map<string,number>();let invalidReason:'invalid'|'limit'|undefined;
    const ids=new Set<string>(),eose=new Set<string>(),closed=new Set<string>();let newest:Note|undefined,done=false,sawEvent=false;
    const grace=responseGrace(()=>finish(undefined,'grace'),kind===30030?500:1200);
    const finish=(error?:Error,reason='complete')=>{
      if(done)return;done=true;if(reason==='timeout')for(const url of urls)if(!eose.has(url)&&!closed.has(url))report?.(owner,'fetch-timeout',url,'account');grace.cancel();clearTimeout(timer);signal.removeEventListener('abort',cancel);subscriptions.unsubscribe();
      diagnostic?.('account.query.finish',{query,kind,reason,durationMs:Math.round(performance.now()-start),responded:eose.size,total:urls.length,found:!!newest});
      if(error)reject(error);else resolve({...((emoji||strict)&&urls.length<candidates.length?{limited:true}:{}),...(strict?{invalidReason,relays:urls.map(url=>({url,status:eose.has(url)?'eose' as const:closed.has(url)?'closed' as const:reason==='timeout'?'timeout' as const:'network' as const}))}:{}),...(reason==='timeout'?{reason:'timeout' as const}:closed.size?{reason:'rejected' as const}:{}),...(sawEvent&&!newest?{invalidOnly:true}:{}),event:newest,complete:urls.every(url=>eose.has(url))&&!(sawEvent&&!newest)&&((kind!==10002&&!strict&&!emoji)||urls.length===candidates.length),responded:eose.size,total:urls.length});
    };
    const cancel=()=>finish(new DOMException('Aborted','AbortError'),'abort');
    const timer=setTimeout(()=>finish(undefined,'timeout'),timeoutMs);signal.addEventListener('abort',cancel,{once:true});
    subscriptions.add(rx.createOutgoingMessageObservable().subscribe(({to,message})=>{
      if(message[0]==='REQ'&&message[1].startsWith(requestId+':')&&message.slice(2).some(f=>typeof f==='object'&&f!==null&&'authors'in f&&f.authors?.includes(owner)&&'kinds'in f&&f.kinds?.includes(kind))) {ids.add(message[1]);diagnostic?.('account.query.req',{query,kind,relay:to,afterMs:Math.round(performance.now()-start)});}
    }));
    subscriptions.add(rx.createAllMessageObservable().subscribe(packet=>{
      if(packet.type==='CLOSED'&&ids.has(packet.subId))closed.add(new URL(packet.from).href);
      if(packet.type==='EOSE'&&ids.has(packet.subId)){eose.add(new URL(packet.from).href);diagnostic?.('account.query.eose',{query,kind,relay:packet.from,afterMs:Math.round(performance.now()-start)});}
      if(packet.type==='EVENT'&&ids.has(packet.subId)){sawEvent=true;if(strict&&new TextEncoder().encode(JSON.stringify(packet.event)).length>64*1024)invalidReason='limit';if(!firstRaw.has(packet.from)){firstRaw.add(packet.from);diagnostic?.('account.query.firstEvent',{query,kind,relay:packet.from,afterMs:Math.round(performance.now()-start)});}}
    }));
    subscriptions.add(rx.use(req,{on:{relays:urls}}).subscribe({
      next:({event,from})=>{if(strict){const url=new URL(from).href,count=(counts.get(url)??0)+1;counts.set(url,count);if(count>limit)return;
        if(event.kind!==kind||event.pubkey!==owner||isExpired(event)||!Number.isSafeInteger(event.created_at)||event.created_at<0||event.created_at>Math.floor(Date.now()/1000)+600){invalidReason='invalid';return;}
        if(new TextEncoder().encode(JSON.stringify(event)).length>64*1024||event.tags.length>4096){invalidReason='limit';return;}
        if(preference&&!preferenceAddress(event)){invalidReason='invalid';return;}
        if((kind===30000||kind===30001)&&(event.tags.filter(t=>t[0]==='d').length!==1||event.tags.find(t=>t[0]==='d')?.length!==2||event.tags.find(t=>t[0]==='d')?.[1]!== (kind===30000?'mute':'bookmark'))){invalidReason='invalid';return;}
      }if(emoji&&(isExpired(event)||kind===30030&&(event.tags.filter(t=>t[0]==='d').length!==1||event.tags.find(t=>t[0]==='d')?.length!==2||event.tags.find(t=>t[0]==='d')?.[1]!==identifier)))return;newest=latestEvent(newest,event,owner,kind);if(newest)grace.start();diagnostic?.('account.query.verified',{query,kind,relay:from,createdAt:event.created_at,afterMs:Math.round(performance.now()-start)});},
      complete:()=>queueMicrotask(()=>finish()),error:()=>finish(undefined,'error'),
    }));
    const limit=bounded?Math.min(3,...urls.map(url=>{const max=Nip11Registry.get(url)?.limitation?.max_limit;return Number.isSafeInteger(max)&&max!>0?max!:3;})):3;
    req.emit({...filter,limit});req.over();
  });
}
