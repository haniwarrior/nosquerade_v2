import {createRxForwardReq,Nip11Registry,isExpired,type RxNostr} from 'rx-nostr';
import {Subscription} from 'rxjs';
import {planTimeline} from './timelinePlan';
import {ownReactionBudget} from './ownReactions';
import {INBOX_HISTORY} from '../replyFilter/data';
import {recordEventSource} from './eventSource';
import type {Note} from '../timeline/store';
import type {Diagnostic} from '../diagnostics';
import type {ErrorSink} from '../communication/history';
let sequence=0;
/** Optional recipient stream, never changes the authors subscription or relay defaults. */
export function subscribeReplyInbox(rx:RxNostr,owner:string,authors:readonly string[],urls:readonly string[],receive:(n:Note,history?:boolean)=>void,report?:ErrorSink,diagnostic?:Diagnostic,timeoutMs=8000,accepted?:()=>void,award?:(n:Note,history:boolean)=>void,onlyAwards=false){
 const all=new Subscription();let ended=false;
 for(const url of urls){void(async()=>{
  let timer:ReturnType<typeof setTimeout>|undefined;
  const info=Nip11Registry.get(url)??await Promise.race([Nip11Registry.getOrFetch(url),new Promise<undefined>(r=>{timer=setTimeout(()=>r(undefined),1500);all.add(()=>clearTimeout(timer));})]);clearTimeout(timer);if(ended)return;
  const limits=info?.limitation??{},plan=planTimeline(authors,limits),max=limits.max_subscriptions;
  // Two more slots beyond the existing own-reaction budget: inbox + optional metadata.
  if(plan.error||!ownReactionBudget(authors,{...limits,max_subscriptions:max===undefined?undefined:max-2})){report?.(owner,'relay-limit',url,'timeline');diagnostic?.('reply-inbox.skipped',{relay:url,reason:'capacity'});return;}
  const id=`ri${(++sequence).toString(36)}`,subId=id+':0',limit=Math.min(INBOX_HISTORY,Number.isSafeInteger(limits.max_limit)&&limits.max_limit!>=0?limits.max_limit!:INBOX_HISTORY),filter={kinds:[1,1111],'#p':[owner],limit};
  const filters=onlyAwards?[]:[filter];
  const badges={kinds:[8],'#p':[owner],limit:Math.min(32,limit)};
  if(award&&new TextEncoder().encode(JSON.stringify(['REQ',subId,...filters,badges])).length<=plan.maxBytes)filters.push(badges);
  if(!filters.length||limit<=0||limits.max_subid_length!==undefined&&subId.length>limits.max_subid_length||new TextEncoder().encode(JSON.stringify(['REQ',subId,filter])).length>plan.maxBytes){report?.(owner,'relay-limit',url,'timeline');return;}
  const group=new Subscription();all.add(group);let live=false;const historical=new WeakSet<object>();
  const timeout=setTimeout(()=>{if(!live){report?.(owner,'fetch-timeout',url,'timeline');group.unsubscribe();}},timeoutMs);group.add(()=>clearTimeout(timeout));
  group.add(rx.createAllMessageObservable().subscribe(p=>{if(new URL(p.from).href!==new URL(url).href||!('subId'in p)||p.subId!==subId)return;if((accepted||award)&&!live&&p.type==='EVENT')historical.add(p.event);if(p.type==='EOSE'){live=true;accepted?.();clearTimeout(timeout);}if(p.type==='CLOSED'){report?.(owner,'req-rejected',url,'timeline');group.unsubscribe();}}));
  const req=createRxForwardReq(id);group.add(rx.use(req,{on:{relays:[url]}}).subscribe(({event})=>{if(!ended&&award&&filters.includes(badges)&&event.kind===8&&!isExpired(event)&&event.tags.some(t=>t[0]==='p'&&t[1]===owner)){
    recordEventSource(event,url);award(event,!live||historical.has(event));return;
   }
   if(ended||onlyAwards||isExpired(event)||![1,1111].includes(event.kind)||!event.tags.some(t=>t[0]==='p'&&t[1]===owner))return;recordEventSource(event,url);accepted?.();receive(event,!!accepted&&(!live||historical.has(event)));}));
  req.emit(filters);diagnostic?.('reply-inbox.start',{relay:url,limit});
 })().catch(()=>{if(!ended)report?.(owner,'fetch-network',url,'timeline');});}
 return ()=>{ended=true;all.unsubscribe();};
}
