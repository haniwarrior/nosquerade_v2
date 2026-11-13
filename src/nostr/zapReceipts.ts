import {validKey} from '../account/preferences';
import {createRxBackwardReq,Nip11Registry,type RxNostr} from 'rx-nostr';
import {Subscription} from 'rxjs';
import {RelayHintBudget,safeRelayHint} from './relayHint';
import {planTimeline} from './timelinePlan';
import type {ReceiptQuery} from '../zap/receiptStore';
import type {ZapRecord} from '../zap/history';
import type {Note} from '../timeline/store';
import type {ErrorSink} from '../communication/history';
export const RECEIPT_LIMITS={relays:4,temporary:2,queriesPerRelay:2,events:100,bytes:512*1024,perQuery:25,requestBytes:64*1024,timeout:4000,totalTime:10000};
let sequence=0;
/** Finite optional queries share rx sockets, never change defaults, never emit EVENT. */
export function zapReceiptQuery(rx:RxNostr,context:()=>{owner?:string;authors:readonly string[]},budget=new RelayHintBudget(),report?:ErrorSink,timeout=RECEIPT_LIMITS.timeout):ReceiptQuery{
 let busy=false,turn=0,cycleKey='';const used=new Map<string,number>();let cycleEvents=0,cycleBytes=0;const cycleIds=new Set<string>();
 return async(owner,input,signal,discovery)=>{
  signal.throwIfAborted();if(busy||context().owner!==owner)return {events:[],complete:false};busy=true;
  const deadline=AbortSignal.timeout(RECEIPT_LIMITS.totalTime),combined=AbortSignal.any([signal,deadline]),events=new Map<string,Note>();let complete=true,bytes=0;
  try{
   if(discovery){const key=owner+':'+discovery.cycle;if(key!==cycleKey){cycleKey=key;used.clear();cycleEvents=0;cycleBytes=0;cycleIds.clear();}}
   const targets=[...new Set(discovery?.targets?.filter(validKey)??[])].slice(0,10),discover=!!discovery?.sender||targets.length>0;
   const records=input.filter(r=>r&&r.owner===owner&&validKey(r.target)&&validKey(r.recipient)&&validKey(r.nostrPubkey)&&Number.isSafeInteger(r.request?.created_at)&&Array.isArray(r.relays)).slice(0,50);if(records.length!==input.length)complete=false;if(!records.length&&!discover)return {events:[],complete};
   const read=[...new Set(Object.keys(rx.getDefaultRelays({filter:'read-all'})).map(safeRelayHint).filter((s):s is string=>!!s))];
   const saved=[...new Set(records.flatMap(r=>r.relays).map(safeRelayHint).filter((s):s is string=>!!s))],extra=saved.filter(u=>!read.includes(u));
   const rotate=(xs:string[])=>xs.length?[...xs.slice(turn%xs.length),...xs.slice(0,turn%xs.length)]:[];
   const temporary=rotate(extra).slice(0,2).flatMap(url=>budget.candidates([],url)).map(s=>safeRelayHint(s)!).filter(Boolean);
   const urls=[...new Set([...temporary,...rotate([...saved.filter(u=>read.includes(u)),...read])])].slice(0,4);turn+=2;
   if(!urls.length)return {events:[],complete:false};
   if(saved.some(url=>!urls.includes(url)))complete=false;
   await Promise.all(urls.map(async url=>{
    const limits=Nip11Registry.get(url)?.limitation??{},plan=planTimeline(context().authors,limits),max=limits.max_subscriptions;
    const normal=read.includes(url),required=normal?(plan.error?Infinity:plan.parts.length+6):4;
    if(typeof max==='number'&&required>max){complete=false;report?.(owner,'relay-limit',url,'reference');return;}
    const validLimit=(n:unknown,fallback:number)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0?n:fallback;
    const maxBytes=Math.min(RECEIPT_LIMITS.requestBytes,validLimit(limits.max_message_length,RECEIPT_LIMITS.requestBytes)),limit=Math.min(RECEIPT_LIMITS.perQuery,validLimit(limits.max_limit,RECEIPT_LIMITS.perQuery));
    if(!Number.isSafeInteger(limit)||limit<1){complete=false;return;}
    let start=0,queries=discovery?(used.get(url)??0):0,publicPending=normal&&discover;
    while((start<records.length||publicPending)&&queries++<RECEIPT_LIMITS.queriesPerRelay&&events.size<100&&bytes<RECEIPT_LIMITS.bytes&&(!discovery||cycleEvents<100&&cycleBytes<RECEIPT_LIMITS.bytes)){
     combined.throwIfAborted();if(context().owner!==owner)throw Error('account');const id='z'+(++sequence).toString(36),subId=id+':0';
     const filter=(rows:readonly ZapRecord[])=>({kinds:[9735],authors:[...new Set(rows.map(r=>r.nostrPubkey))],'#e':[...new Set(rows.map(r=>r.target))],'#p':[...new Set(rows.map(r=>r.recipient))],since:Math.max(0,Math.min(...rows.map(r=>r.request.created_at))-600),limit});
     let chunk:ZapRecord[]=[];for(const row of records.slice(start)){const next=[...chunk,row];if(new TextEncoder().encode(JSON.stringify(['REQ',subId,filter(next)])).length>maxBytes)break;chunk=next;}
     const publicMode=!chunk.length&&publicPending;
     const now=Math.floor(Date.now()/1000),publicFilters=[...(discovery?.sender?[{kinds:[9735],'#P':[owner],since:now-30*86400,until:now,limit}]:[]),...(targets.length?[{kinds:[9735],'#e':targets,since:now-30*86400,until:now,limit}]:[])];
     const filters=publicMode?publicFilters:chunk.length?[filter(chunk)]:[];
     if(!filters.length||new TextEncoder().encode(JSON.stringify(['REQ',subId,...filters])).length>maxBytes||limits.max_subid_length!==undefined&&subId.length>limits.max_subid_length){complete=false;report?.(owner,'relay-limit',url,'reference');return;}start+=chunk.length;if(publicMode)publicPending=false;if(discovery)used.set(url,queries);
     await new Promise<void>((resolve,reject)=>{
      const group=new Subscription(),req=createRxBackwardReq(id);let done=false,eose=false,count=0;
      const finish=(error?:unknown)=>{if(done)return;done=true;clearTimeout(timer);combined.removeEventListener('abort',cancel);group.unsubscribe();error?reject(error):resolve();};
      const cancel=()=>finish(new DOMException('Aborted','AbortError')),timer=setTimeout(()=>{complete=false;report?.(owner,'fetch-timeout',url,'reference');finish();},timeout);
      combined.addEventListener('abort',cancel,{once:true});
      group.add(rx.createAllMessageObservable().subscribe(packet=>{if(new URL(packet.from).href!==new URL(url).href||!('subId'in packet)||packet.subId!==subId)return;if(packet.type==='EOSE')eose=true;if(packet.type==='CLOSED'){complete=false;report?.(owner,'req-rejected',url,'reference');finish();}}));
      group.add(rx.use(req,{on:{relays:[url]}}).subscribe({next:({event})=>{
       if(done||combined.aborted||context().owner!==owner)return;if(++count>limit){complete=false;finish();return;}
       if(event.kind!==9735||!(publicMode?event.tags.some(t=>t[0]==='P'&&discovery?.sender&&t[1]===owner||t[0]==='e'&&targets.includes(t[1])):chunk.some(r=>r.nostrPubkey===event.pubkey&&event.tags.some(t=>t[0]==='e'&&t[1]===r.target)&&event.tags.some(t=>t[0]==='p'&&t[1]===r.recipient)))||events.has(event.id)||discovery&&cycleIds.has(event.id))return;
       const size=new TextEncoder().encode(JSON.stringify(event)).length;if(events.size>=100||bytes+size>RECEIPT_LIMITS.bytes||discovery&&(cycleEvents>=100||cycleBytes+size>RECEIPT_LIMITS.bytes)){complete=false;finish();return;}bytes+=size;events.set(event.id,event);if(discovery){cycleEvents++;cycleBytes+=size;cycleIds.add(event.id);}
      },complete:()=>queueMicrotask(()=>{if(!eose||count>=limit)complete=false;finish();}),error:()=>{complete=false;finish();}}));
      req.emit(filters);req.over();if(combined.aborted)cancel();
     });
    }
    if(start<records.length||publicPending)complete=false;
   }));
   return {events:[...events.values()],complete};
  }catch(error){if(signal.aborted)throw error;return {events:[...events.values()],complete:false};}
  finally{busy=false;}
 };
}
