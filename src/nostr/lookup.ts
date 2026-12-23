import {responseGrace} from './grace';
import type {Diagnostic} from '../diagnostics';
import {lookupContext,recordCoordinateResult} from './coordinateResult';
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
/** Finite ID or viewing-coordinate read on the timeline's shared rx-nostr pool. */
export function eventLookup(rx: RxNostr, timeoutMs=8000,budget=new RelayHintBudget(),owner:()=>string|undefined=()=>undefined,report?:ErrorSink,diagnostic?:Diagnostic): Lookup {
  // Bounded connection-selection evidence only; no events or account data are retained.
  const responsive=new Set<string>();
  const responded=(url:string)=>{const key=new URL(url).href;responsive.delete(key);responsive.add(key);while(responsive.size>8)responsive.delete(responsive.values().next().value!);};
  return (reference,signal,context=lookupContext('background')) => new Promise((resolve,reject)=>{
    const account=owner(),coordinate=coordinateOf(reference);
    if(signal.aborted) {reject(aborted());return;}
    const defaults=Object.keys(rx.getDefaultRelays({filter:'read-all'}));
    const warmth=(url:string)=>{const state=rx.getRelayStatus(url)?.connection;return responsive.has(new URL(url).href)?0:state==='connected'?1:state==='dormant'?2:3;};
    // Keep a warm readable source inside the existing cap instead of excluding it by array order.
    const preferred=coordinate?[...defaults].sort((a,b)=>warmth(a)-warmth(b)):defaults;
    let candidates=budget.candidates(preferred,reference.relayHint).slice(0,coordinate?8:undefined);
    if(reference.purpose==='page'||reference.purpose==='reference'){const hints:string[]=[];for(const hint of [reference.relayHint,...(reference.relayHints??[])].slice(0,4)){const allowed=budget.candidates(preferred,hint);candidates=[...new Set([...candidates,...allowed])];const safe=safeRelayHint(hint);if(safe){const url=new URL(safe).href;if(allowed.includes(url))hints.push(url);}}candidates=[...new Set([...hints,...candidates])].slice(0,8);}
    if(!candidates.length) {reject(new LookupError('network'));return;}
    const coordinateId='na'+(++coordinateSequence).toString(36),req=coordinate?createRxBackwardReq(coordinateId):createRxBackwardReq();
    const subscriptions=new Subscription(),started=performance.now(),deadline=Date.now()+timeoutMs;
    const relayLabel=(url:string)=>{try{return new URL(url).origin;}catch{return 'invalid';}};
    const trace=(phase:string,data:Record<string,string|number|boolean|undefined>={})=>{if(coordinate)diagnostic?.('coordinate.'+phase,{requestId:context.requestId,usage:context.usage,generation:context.generation,...data});};
    trace('plan',{available:defaults.length,selected:candidates.map(relayLabel).join(','),excluded:defaults.filter(url=>!candidates.includes(new URL(url).href)).map(relayLabel).join(',')});
    trace('start',{kind:coordinate?.kind,relays:candidates.map(relayLabel).join(','),timeoutMs,deadline});
    for(const url of candidates)trace('relay',{relay:relayLabel(url),state:rx.getRelayStatus(url)?.connection??'unknown'});
    let validation=Promise.resolve(),received=0,rawReceived=0,bytes=0;let settled=false,finishing=false;const validIds=new Set<string>();let latest:import('../timeline/store').Note|undefined;
    const eose=new Set<string>(),sent=new Set<string>();let closed=false;
    const queryIds=new Set<string>();
    const grace=responseGrace(()=>finishCoordinate('complete'));
    const complete=(error?:Error, event?:import('../timeline/store').Note)=>{
      if(settled) return;settled=true;grace.cancel();clearTimeout(timer);
      signal.removeEventListener('abort',cancel);subscriptions.unsubscribe();
      if(error&&validIds.size)trace('discard',{reason:error instanceof DOMException&&error.name==='AbortError'?'aborted':error instanceof LookupError?error.code:'error',validCandidates:validIds.size});
      trace('end',{reason:error instanceof DOMException&&error.name==='AbortError'?'aborted':error instanceof LookupError?error.code:event?'success':'not-found',received,rawReceived,validCandidates:validIds.size,sent:sent.size,eose:eose.size,durationMs:Math.round(performance.now()-started)});
      if(event) resolve(event);else reject(error ?? new LookupError('not-found'));
    };
    // Stop receiving at the deadline, then finish verification of already-received candidates.
    // Cancellation remains authoritative while that verification is pending.
    const finishCoordinate=(reason:'complete'|'timeout'|'network')=>{
      if(settled||finishing)return;finishing=true;grace.cancel();clearTimeout(timer);subscriptions.unsubscribe();
      void validation.then(()=>{if(settled)return;if(signal.aborted){complete(aborted());return;}
        const all=candidates.every(url=>eose.has(url));
        if(latest){const outcome={complete:all,reason:all?'eose' as const:reason==='timeout'?'timeout' as const:closed?'closed' as const:'network' as const,validCandidates:validIds.size};recordCoordinateResult(latest,outcome);trace('selected',{complete:all,reason:outcome.reason,validCandidates:validIds.size});complete(undefined,latest);}
        else {if(reason==='timeout')report?.(account,'fetch-timeout',undefined,'reference');complete(new LookupError(all?'not-found':reason==='timeout'?'timeout':'network',undefined,closed?'closed':undefined));}
      },()=>complete(new LookupError('invalid')));
    };
    const cancel=()=>complete(aborted());
    const timer=setTimeout(()=>{if(!coordinate)report?.(account,'fetch-timeout',undefined,'reference');trace('deadline',{received,rawReceived,validCandidates:validIds.size,sent:sent.size,eose:eose.size});if(coordinate)finishCoordinate('timeout');else complete(new LookupError('timeout'));},timeoutMs);
    signal.addEventListener('abort',cancel,{once:true});
    const outgoing=rx.createOutgoingMessageObservable().subscribe(({message,to})=>{
      if(coordinate&&message[0]==='CLOSE'&&queryIds.has(message[1]))trace('close',{relay:relayLabel(to),subId:message[1],transport:'websocket-send'});
      if(message[0]==='REQ' && message.slice(2).some(filter=>typeof filter==='object' && filter!==null && (('ids' in filter&&(filter.ids as string[])?.includes(reference.id!))||coordinate&&(message[1]===coordinateId||message[1].startsWith(coordinateId+':'))))) {queryIds.add(message[1]);const relay=new URL(to).href;sent.add(relay);trace('req',{transport:'websocket-send',relay:relayLabel(relay),afterMs:Math.round(performance.now()-started),subId:message[1]});}
    });
    if(coordinate&&diagnostic)subscriptions.add(rx.createConnectionStateObservable().subscribe(({from,state})=>{if(candidates.includes(new URL(from).href))trace('connection',{relay:relayLabel(from),state});}));
    subscriptions.add(rx.createAllMessageObservable().subscribe(packet=>{
      if(coordinate&&packet.type==='EVENT'&&queryIds.has(packet.subId)&&candidates.includes(new URL(packet.from).href)){rawReceived++;trace('raw-event',{relay:relayLabel(packet.from),kind:Number.isSafeInteger(packet.event?.kind)?packet.event.kind:undefined});}
      if((packet.type==='EOSE' || packet.type==='CLOSED') && queryIds.has(packet.subId)) {
        const relay=new URL(packet.from).href;if(!candidates.includes(relay))return;if(packet.type==='EOSE')eose.add(relay);else closed=true;trace(packet.type.toLowerCase(),{relay:relayLabel(relay),subId:packet.subId});
      }
    }));
    subscriptions.add(rx.use(req,{on:{relays:candidates}}).subscribe({
      next:({event,from})=>{if(settled||finishing)return;if(coordinate){trace('event',{relay:relayLabel(from),kind:event.kind});if(++received>24||(bytes+=new TextEncoder().encode(JSON.stringify(event)).length)>2*1024*1024){complete(new LookupError('busy'));return;}validation=validation.then(async()=>{if(settled||signal.aborted)return;const valid=referenceMatches(reference,event)&&!isExpired(event)&&(event.kind!==30023||validArticle(event))&&await verifiedEvent(event);if(settled||signal.aborted)return;trace('validated',{relay:relayLabel(from),valid});if(valid){recordEventSource(event,from);responded(from);validIds.add(event.id);latest=latestArticle(latest,event);if(!finishing)grace.start();}});}else if(referenceMatches(reference.purpose==='reference'?{...reference,expectedKind:undefined,expectedAuthor:undefined}:reference,event)&&!isExpired(event)){recordEventSource(event,from);responded(from);complete(undefined,event);}},
      // rx-nostr can finish a backward stream before the raw EOSE observer
      // runs. Classify the result after that same message dispatch completes.
      complete:()=>queueMicrotask(()=>{if(coordinate)finishCoordinate('complete');else complete(new LookupError(candidates.every(url=>eose.has(url))?'not-found':'network',undefined,closed?'closed':undefined));}),
      error:()=>{trace('error');if(coordinate)finishCoordinate('network');else complete(new LookupError('network'));},
    }));
    // Keep outgoing observation alive until rx.use teardown has sent its CLOSE messages.
    subscriptions.add(outgoing);
    const filter=coordinate?{authors:[coordinate.pubkey],kinds:[coordinate.kind],...(addressableKind(coordinate.kind)?{'#d':[coordinate.identifier]}:{}),limit:3,until:Math.floor(Date.now()/1000)+600}:{ids:[reference.id!],...(reference.purpose==='reference'||reference.purpose==='page'&&reference.expectedKind===undefined?{}:{kinds:[reference.expectedKind??1]}),...(reference.purpose==='page'&&reference.expectedAuthor?{authors:[reference.expectedAuthor]}:{}),limit:1,until:Math.floor(Date.now()/1000)+600};
    if(coordinate){for(const url of candidates){const limits=Nip11Registry.get(url)?.limitation??{};if(limits.max_limit!==undefined)filter.limit=Math.min(filter.limit,Math.max(0,Math.floor(limits.max_limit)));if(limits.max_message_length!==undefined&&new TextEncoder().encode(JSON.stringify(['REQ',coordinateId+':0',filter])).length>limits.max_message_length||limits.max_subid_length!==undefined&&limits.max_subid_length<(coordinateId+':0').length||limits.max_subscriptions===0){complete(new LookupError('busy'));return;}}if(filter.limit<1){complete(new LookupError('busy'));return;}}
    req.emit(filter);
    req.over();
  });
}
