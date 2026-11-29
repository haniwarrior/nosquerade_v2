import {safeRelayHint} from './relayHint';
import {latestArticle} from '../article/data';
import {isExpired} from 'rx-nostr';
import {referenceMatches} from '../post/comment';
import type {ErrorSink} from '../communication/history';
import {recordEventSource} from './eventSource';
import { createRxBackwardReq, type RxNostr } from 'rx-nostr';
import { Subscription } from 'rxjs';
import { RelayHintBudget } from './relayHint';
import { LookupError, aborted, type Lookup } from './repository';

/** One ID-limited backward query, sharing the timeline's rx-nostr pool. */
export function eventLookup(rx: RxNostr, timeoutMs=8000,budget=new RelayHintBudget(),owner:()=>string|undefined=()=>undefined,report?:ErrorSink): Lookup {
  return (reference,signal) => new Promise((resolve,reject)=>{
    const account=owner();
    if(signal.aborted) {reject(aborted());return;}
    const defaults=Object.keys(rx.getDefaultRelays({filter:'read-all'}));
    let candidates=budget.candidates(defaults,reference.relayHint).slice(0,reference.address?8:undefined);
    if(reference.purpose==='page'||reference.purpose==='reference'){const hints:string[]=[];for(const hint of [reference.relayHint,...(reference.relayHints??[])].slice(0,4)){const allowed=budget.candidates(defaults,hint);candidates=[...new Set([...candidates,...allowed])];const safe=safeRelayHint(hint);if(safe){const url=new URL(safe).href;if(allowed.includes(url))hints.push(url);}}candidates=[...new Set([...hints,...candidates])].slice(0,8);}
    if(!candidates.length) {reject(new LookupError('network'));return;}
    const req=createRxBackwardReq();
    const subscriptions=new Subscription();
    let settled=false;let latest:import('../timeline/store').Note|undefined;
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
      if(message[0]==='REQ' && message.slice(2).some(filter=>typeof filter==='object' && filter!==null && (('ids' in filter&&(filter.ids as string[])?.includes(reference.id))||reference.address&&'authors' in filter&&(filter.authors as string[])?.includes(reference.address.pubkey)))) queryIds.add(message[1]);
    }));
    subscriptions.add(rx.createAllMessageObservable().subscribe(packet=>{
      if((packet.type==='EOSE' || packet.type==='CLOSED') && queryIds.has(packet.subId)) {
        if(packet.type==='EOSE') eose.add(new URL(packet.from).href);else closed=true;
      }
    }));
    subscriptions.add(rx.use(req,{on:{relays:candidates}}).subscribe({
      next:({event,from})=>{if(referenceMatches(reference.purpose==='reference'?{...reference,expectedKind:undefined,expectedAuthor:undefined}:reference,event) && !isExpired(event)){recordEventSource(event,from);if(reference.address)latest=latestArticle(latest,event);else complete(undefined,event);}},
      // rx-nostr can finish a backward stream before the raw EOSE observer
      // runs. Classify the result after that same message dispatch completes.
      complete:()=>queueMicrotask(()=>{const completeAll=candidates.every(url=>eose.has(url));if(reference.address&&completeAll&&latest)complete(undefined,latest);else complete(new LookupError(completeAll?'not-found':'network',undefined,closed?'closed':undefined));}),
      error:()=>complete(new LookupError('network')),
    }));
    req.emit(reference.address?{authors:[reference.address.pubkey],kinds:[30023],'#d':[reference.address.identifier],limit:3,until:Math.floor(Date.now()/1000)+600}:{ids:[reference.id],...(reference.purpose==='reference'||reference.purpose==='page'&&reference.expectedKind===undefined?{}:{kinds:[reference.expectedKind??1]}),...(reference.purpose==='page'&&reference.expectedAuthor?{authors:[reference.expectedAuthor]}:{}),limit:1,until:Math.floor(Date.now()/1000)+600});
    req.over();
  });
}
