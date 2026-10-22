import { createRxBackwardReq, type RxNostr } from 'rx-nostr';
import { Subscription } from 'rxjs';
import { safeRelayHint } from './relayHint';
import { LookupError, aborted, type Lookup } from './repository';

/** One ID-limited backward query, sharing the timeline's rx-nostr pool. */
export function eventLookup(rx: RxNostr, timeoutMs=8000): Lookup {
  const hints=new Set<string>();
  return (reference,signal) => new Promise((resolve,reject)=>{
    if(signal.aborted) {reject(aborted());return;}
    const defaults=Object.keys(rx.getDefaultRelays({filter:'read-all'}));
    let hint=safeRelayHint(reference.relayHint);
    if(hint && !defaults.some(url=>url.replace(/\/$/,'')===hint)) {
      if(!hints.has(hint) && hints.size>=8) hint=undefined;
      else hints.add(hint);
    }
    const candidates=[...new Set([...defaults,...(hint?[hint]:[])].map(url=>new URL(url).href))];
    if(!candidates.length) {reject(new LookupError('network'));return;}
    const req=createRxBackwardReq();
    const subscriptions=new Subscription();
    let settled=false;
    const eose=new Set<string>();
    const queryIds=new Set<string>();
    const complete=(error?:Error, event?:import('../timeline/store').Note)=>{
      if(settled) return;settled=true;clearTimeout(timer);
      signal.removeEventListener('abort',cancel);subscriptions.unsubscribe();
      if(event) resolve(event);else reject(error ?? new LookupError('not-found'));
    };
    const cancel=()=>complete(aborted());
    const timer=setTimeout(()=>complete(new LookupError('timeout')),timeoutMs);
    signal.addEventListener('abort',cancel,{once:true});
    subscriptions.add(rx.createOutgoingMessageObservable().subscribe(({message})=>{
      if(message[0]==='REQ' && message.slice(2).some(filter=>typeof filter==='object' && filter!==null && 'ids' in filter && (filter.ids as string[])?.includes(reference.id))) queryIds.add(message[1]);
    }));
    subscriptions.add(rx.createAllMessageObservable().subscribe(packet=>{
      if((packet.type==='EOSE' || packet.type==='CLOSED') && queryIds.has(packet.subId)) {
        if(packet.type==='EOSE') eose.add(new URL(packet.from).href);
      }
    }));
    subscriptions.add(rx.use(req,{on:{relays:candidates}}).subscribe({
      next:({event})=>{if(event.id===reference.id && event.kind===1) complete(undefined,event);},
      // rx-nostr can finish a backward stream before the raw EOSE observer
      // runs. Classify the result after that same message dispatch completes.
      complete:()=>queueMicrotask(()=>complete(new LookupError(candidates.every(url=>eose.has(url))?'not-found':'network'))),
      error:()=>complete(new LookupError('network')),
    }));
    req.emit({ids:[reference.id],kinds:[1],limit:1,until:Math.floor(Date.now()/1000)+600});
    req.over();
  });
}
