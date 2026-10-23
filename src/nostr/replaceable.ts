import {createRxBackwardReq,type RxNostr} from 'rx-nostr';
import {Subscription} from 'rxjs';
import type {Note} from '../timeline/store';
import {latestEvent} from '../account/events';
import {validKey} from '../account/preferences';
import type {Diagnostic} from '../diagnostics';
import {DEFAULT_RELAYS} from './config';
export interface AccountQueryResult {event?:Note;complete:boolean;responded:number;total:number}
export type AccountQuery=(owner:string,kind:3|10002,signal:AbortSignal)=>Promise<AccountQueryResult>;
/** Wait for all bounded responses; never union replaceable event bodies. */
let querySequence=0;
export function replaceableQuery(rx:RxNostr,timeoutMs=8000,bootstrap:readonly string[]=DEFAULT_RELAYS,diagnostic?:Diagnostic):AccountQuery {
  return (owner,kind,signal)=>new Promise((resolve,reject)=>{
    if(signal.aborted){reject(new DOMException('Aborted','AbortError'));return;}
    if(!validKey(owner)){reject(Error('公開鍵が不正です。'));return;}
    const read=Object.keys(rx.getDefaultRelays({filter:'read-all'}));
    // Only an explicit NIP-65 read adds bootstrap relays. A kind:3 read must
    // respect an intentionally empty read configuration.
    const urls=[...new Set([...read,...(kind===10002?bootstrap:[])].map(url=>new URL(url).href))];
    if(!urls.length){resolve({complete:false,responded:0,total:0});return;}
    const query=++querySequence,start=performance.now(),firstRaw=new Set<string>();
    diagnostic?.('account.query.start',{query,kind,relays:urls.length,timeoutMs});
    const req=createRxBackwardReq(),subscriptions=new Subscription();
    const ids=new Set<string>(),eose=new Set<string>();let newest:Note|undefined,done=false,sawEvent=false;
    const finish=(error?:Error,reason='complete')=>{
      if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',cancel);subscriptions.unsubscribe();
      diagnostic?.('account.query.finish',{query,kind,reason,durationMs:Math.round(performance.now()-start),responded:eose.size,total:urls.length,found:!!newest});
      if(error)reject(error);else resolve({event:newest,complete:urls.every(url=>eose.has(url))&&!(sawEvent&&!newest),responded:eose.size,total:urls.length});
    };
    const cancel=()=>finish(new DOMException('Aborted','AbortError'),'abort');
    const timer=setTimeout(()=>finish(undefined,'timeout'),timeoutMs);signal.addEventListener('abort',cancel,{once:true});
    subscriptions.add(rx.createOutgoingMessageObservable().subscribe(({to,message})=>{
      if(message[0]==='REQ'&&message.slice(2).some(f=>typeof f==='object'&&f!==null&&'authors'in f&&f.authors?.includes(owner)&&'kinds'in f&&f.kinds?.includes(kind))) {ids.add(message[1]);diagnostic?.('account.query.req',{query,kind,relay:to,afterMs:Math.round(performance.now()-start)});}
    }));
    subscriptions.add(rx.createAllMessageObservable().subscribe(packet=>{
      if(packet.type==='EOSE'&&ids.has(packet.subId)){eose.add(new URL(packet.from).href);diagnostic?.('account.query.eose',{query,kind,relay:packet.from,afterMs:Math.round(performance.now()-start)});}
      if(packet.type==='EVENT'&&ids.has(packet.subId)){sawEvent=true;if(!firstRaw.has(packet.from)){firstRaw.add(packet.from);diagnostic?.('account.query.firstEvent',{query,kind,relay:packet.from,afterMs:Math.round(performance.now()-start)});}}
    }));
    subscriptions.add(rx.use(req,{on:{relays:urls}}).subscribe({
      next:({event,from})=>{newest=latestEvent(newest,event,owner,kind);diagnostic?.('account.query.verified',{query,kind,relay:from,createdAt:event.created_at,afterMs:Math.round(performance.now()-start)});},
      complete:()=>queueMicrotask(()=>finish()),error:()=>finish(undefined,'error'),
    }));
    req.emit({authors:[owner],kinds:[kind],limit:3,until:Math.floor(Date.now()/1000)+600});req.over();
  });
}
