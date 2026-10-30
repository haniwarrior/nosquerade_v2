import type {ErrorSink} from '../communication/history';
import {createRxBackwardReq,Nip11Registry,isExpired,type RxNostr} from 'rx-nostr';
import {Subscription} from 'rxjs';
import {verifiedEvent} from '../nostr/validation';
import {latestEvent} from '../account/events';
import {RelayHintBudget} from '../nostr/relayHint';
import {ownReactionBudget} from '../nostr/ownReactions';
import {FALLBACK_REQ_BYTES,MAX_REQ_BYTES} from '../nostr/timelinePlan';
import type {Note} from '../timeline/store';
import {clientWebsite} from './data';
import {validKey} from '../account/preferences';
import type {ClientLookup} from './repository';
let sequence=0;
/** One optional job, <=4 relays, two sequential phases within one 8s deadline. */
export function clientInfoQuery(rx:RxNostr,budget:RelayHintBudget,authors:()=>readonly string[],timeoutMs=8000,owner:()=>string|undefined=()=>undefined,report?:ErrorSink):ClientLookup{
 return async(reference,signal)=>{
  const account=owner();
  signal.throwIfAborted();if(!validKey(reference.pubkey)||reference.identifier.length>512||reference.address!==`31990:${reference.pubkey}:${reference.identifier}`)return;const deadline=Date.now()+timeoutMs;
  const defaults=Object.keys(rx.getDefaultRelays({filter:'read-all'}));
  const candidates=budget.candidates(defaults,reference.relayHint);
  const urls=[...new Set([...(reference.relayHint?candidates.filter(u=>!defaults.includes(u)):[]),...candidates])].slice(0,4);
  const info=new Map<string,Awaited<ReturnType<typeof Nip11Registry.getOrFetch>>|undefined>();
  await Promise.all(urls.map(async url=>{let timer:ReturnType<typeof setTimeout>|undefined;try{info.set(url,Nip11Registry.get(url)??await Promise.race([Nip11Registry.getOrFetch(url),new Promise<undefined>(r=>{timer=setTimeout(()=>r(undefined),Math.min(1500,timeoutMs));})]));}catch{/* Unknown constraints: bounded fallback. */}finally{clearTimeout(timer);}}));
  signal.throwIfAborted();
  const query=async(kind:0|31990)=>{
   const results=await Promise.all(urls.map(async url=>{
    const limits=info.get(url)?.limitation??{};
    // Do not consume the follow/reaction streams or reserved interactive slots.
    if(!ownReactionBudget(authors(),{...limits,max_subscriptions:limits.max_subscriptions===undefined?undefined:limits.max_subscriptions-1}))return;
    const id=`c${(++sequence).toString(36)}`,subId=id+':0';
    const limit=Math.min(3,limits.max_limit??3);
    const filter={authors:[reference.pubkey],kinds:[kind],...(kind===31990?{'#d':[reference.identifier]}:{}),limit,until:Math.floor(Date.now()/1000)+600};
    if(limit<1||limits.max_subid_length!==undefined&&subId.length>limits.max_subid_length||new TextEncoder().encode(JSON.stringify(['REQ',subId,filter])).length>Math.min(limits.max_message_length??FALLBACK_REQ_BYTES,MAX_REQ_BYTES))return;
    signal.throwIfAborted();if(Date.now()>=deadline)return;
    return new Promise<Note|undefined>((resolve,reject)=>{
     const group=new Subscription(),req=createRxBackwardReq(id);let done=false,newest:Note|undefined;
     const finish=(cancel=false)=>{if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',abort);group.unsubscribe();cancel?reject(new DOMException('Aborted','AbortError')):resolve(newest);};
     const abort=()=>finish(true),timer=setTimeout(()=>{report?.(account,'fetch-timeout',url,'client');finish();},Math.max(0,deadline-Date.now()));signal.addEventListener('abort',abort,{once:true});
     group.add(rx.createAllMessageObservable().subscribe(p=>{if(p.from===url&&'subId'in p&&p.subId===subId&&p.type==='CLOSED')finish();}));
     // rx's verifier already validates signature/ID and expiry before this stream.
     group.add(rx.use(req,{on:{relays:[url]}}).subscribe({next:({event})=>{
      if(event.kind!==kind||event.pubkey!==reference.pubkey||isExpired(event)||kind===31990&&event.tags.find(t=>t[0]==='d')?.[1]!==reference.identifier)return;
      newest=latestEvent(newest,event,reference.pubkey,kind);
     },complete:()=>queueMicrotask(()=>finish()),error:()=>finish()}));
     req.emit(filter);req.over();
    });
   }));
   let newest:Note|undefined;for(const event of results)if(event&&await verifiedEvent(event)&&!isExpired(event))newest=latestEvent(newest,event,reference.pubkey,kind);return newest;
  };
  const handler=await query(31990);signal.throwIfAborted();
  const website=handler&&clientWebsite(handler.content);if(website)return website;
  // A missing/invalid descriptor must not turn an arbitrary pubkey into an app.
  if(!handler||Date.now()>=deadline)return;
  const profile=await query(0);signal.throwIfAborted();return profile&&clientWebsite(profile.content);
 };
}
