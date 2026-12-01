import {coordinateOf,addressableKind} from '../post/coordinate';
import {verifiedEvent} from './validation';
import {Nip11Registry} from 'rx-nostr';
import {safeRelayHint} from './relayHint';
import {latestArticle,validArticle} from '../article/data';
import {isExpired} from 'rx-nostr';
import {referenceMatches} from '../post/comment';
import type {ErrorSink} from '../communication/history';
import {recordEventSource} from './eventSource';
import { createRxBackwardReq, type RxNostr } from 'rx-nostr';
import { Subscription } from 'rxjs';
import { RelayHintBudget } from './relayHint';
import { LookupError, aborted, type Lookup } from './repository';

let coordinateSequence=0;
/** One ID-limited backward query, sharing the timeline's rx-nostr pool. */
export function eventLookup(rx: RxNostr, timeoutMs=8000,budget=new RelayHintBudget(),owner:()=>string|undefined=()=>undefined,report?:ErrorSink): Lookup {
  return (reference,signal) => new Promise((resolve,reject)=>{
    const account=owner(),coordinate=coordinateOf(reference);
    if(signal.aborted) {reject(aborted());return;}
    const defaults=Object.keys(rx.getDefaultRelays({filter:'read-all'}));
    let candidates=budget.candidates(defaults,reference.relayHint).slice(0,coordinate?8:undefined);
    if(reference.purpose==='page'||reference.purpose==='reference'){const hints:string[]=[];for(const hint of [reference.relayHint,...(reference.relayHints??[])].slice(0,4)){const allowed=budget.candidates(defaults,hint);candidates=[...new Set([...candidates,...allowed])];const safe=safeRelayHint(hint);if(safe){const url=new URL(safe).href;if(allowed.includes(url))hints.push(url);}}candidates=[...new Set([...hints,...candidates])].slice(0,8);}
    if(!candidates.length) {reject(new LookupError('network'));return;}
    const coordinateId='na'+(++coordinateSequence).toString(36),req=coordinate?createRxBackwardReq(coordinateId):createRxBackwardReq();
    const subscriptions=new Subscription();
    let validation=Promise.resolve(),received=0,bytes=0;let settled=false;let latest:import('../timeline/store').Note|undefined;
    const eose=new Set<string>();let closed=false;
    const queryIds=new Set<string>();
    const complete=(error?:Error, event?:import('../timeline/store').Note)=>{
      if(settled) return;settled=true;clearTimeout(timer);
      signal.removeEventListener('abort',cancel);subscriptions.unsubscribe();
      if(event) resolve(event);else reject(error ?? new LookupError('not-found'));
    };
    const cancel=()=>complete(aborted());
    const timer=setTimeout(()=>{report?.(account,'fetch-timeout',undefined,'reference');complete(new LookupError('timeout'));},timeoutMs);
    signal.addEventListener('abort',cancel,{once:true});
    subscriptions.add(rx.createOutgoingMessageObservable().subscribe(({message})=>{
      if(message[0]==='REQ' && message.slice(2).some(filter=>typeof filter==='object' && filter!==null && (('ids' in filter&&(filter.ids as string[])?.includes(reference.id!))||coordinate&&'authors' in filter&&(filter.authors as string[])?.includes(coordinate.pubkey)))) queryIds.add(message[1]);
    }));
    subscriptions.add(rx.createAllMessageObservable().subscribe(packet=>{
      if((packet.type==='EOSE' || packet.type==='CLOSED') && queryIds.has(packet.subId)) {
        if(packet.type==='EOSE') eose.add(new URL(packet.from).href);else closed=true;
      }
    }));
    subscriptions.add(rx.use(req,{on:{relays:candidates}}).subscribe({
      next:({event,from})=>{if(coordinate){if(++received>24||(bytes+=new TextEncoder().encode(JSON.stringify(event)).length)>2*1024*1024){complete(new LookupError('busy'));return;}validation=validation.then(async()=>{if(settled||signal.aborted)return;if(referenceMatches(reference,event)&&!isExpired(event)&&(event.kind!==30023||validArticle(event))&&await verifiedEvent(event)){recordEventSource(event,from);latest=latestArticle(latest,event);}});}else if(referenceMatches(reference.purpose==='reference'?{...reference,expectedKind:undefined,expectedAuthor:undefined}:reference,event)&&!isExpired(event)){recordEventSource(event,from);complete(undefined,event);}},
      // rx-nostr can finish a backward stream before the raw EOSE observer
      // runs. Classify the result after that same message dispatch completes.
      complete:()=>queueMicrotask(()=>{void validation.then(()=>{const completeAll=candidates.every(url=>eose.has(url));if(coordinate&&completeAll&&latest)complete(undefined,latest);else complete(new LookupError(completeAll?(coordinate&&received?'invalid':'not-found'):'network',undefined,closed?'closed':undefined));});}),
      error:()=>complete(new LookupError('network')),
    }));
    const filter=coordinate?{authors:[coordinate.pubkey],kinds:[coordinate.kind],...(addressableKind(coordinate.kind)?{'#d':[coordinate.identifier]}:{}),limit:3,until:Math.floor(Date.now()/1000)+600}:{ids:[reference.id!],...(reference.purpose==='reference'||reference.purpose==='page'&&reference.expectedKind===undefined?{}:{kinds:[reference.expectedKind??1]}),...(reference.purpose==='page'&&reference.expectedAuthor?{authors:[reference.expectedAuthor]}:{}),limit:1,until:Math.floor(Date.now()/1000)+600};
    if(coordinate){for(const url of candidates){const limits=Nip11Registry.get(url)?.limitation??{};if(limits.max_limit!==undefined)filter.limit=Math.min(filter.limit,Math.max(0,Math.floor(limits.max_limit)));if(limits.max_message_length!==undefined&&new TextEncoder().encode(JSON.stringify(['REQ',coordinateId+':0',filter])).length>limits.max_message_length||limits.max_subid_length!==undefined&&limits.max_subid_length<(coordinateId+':0').length||limits.max_subscriptions===0){complete(new LookupError('busy'));return;}}if(filter.limit<1){complete(new LookupError('busy'));return;}}
    req.emit(filter);
    req.over();
  });
}
