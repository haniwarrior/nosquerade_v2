import {createRxBackwardReq,Nip11Registry,type RxNostr} from 'rx-nostr';
import {Subscription} from 'rxjs';
import {RelayHintBudget,safeRelayHint} from './relayHint';
import {planTimeline} from './timelinePlan';
import {POLL_LIMITS} from '../poll/data';
import type {PollQuery} from '../poll/controller';
import type {Note} from '../timeline/store';
let sequence=0;
/** One finite query per caller, same rx pool; four destinations, aggregate byte/event budget. */
export function pollQuery(rx:RxNostr,authors:()=>readonly string[],budget=new RelayHintBudget(),timeout=POLL_LIMITS.timeout):PollQuery{
 return async(poll,owner,signal)=>{
  signal.throwIfAborted();if(poll.error)throw Error(poll.error);
  const defaults=Object.keys(rx.getDefaultRelays({filter:'read-all'})),urls=poll.relays.filter(url=>!!safeRelayHint(url)&&budget.candidates(defaults,url).some(u=>new URL(u).href===new URL(url).href)).slice(0,POLL_LIMITS.relays);
  const events=new Map<string,Note>(),limit=owner?POLL_LIMITS.ownEvents:POLL_LIMITS.resultEvents,until=Math.min(Math.floor(Date.now()/1000),poll.endsAt??Infinity);let bytes=0,complete=urls.length===poll.relays.length;
  if(!urls.length)throw Error('利用可能な投票先リレーがありません。');
  return new Promise((resolve,reject)=>{
   const all=new Subscription();let pending=urls.length,done=false;
   const finish=(error?:unknown)=>{if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',cancel);all.unsubscribe();error?reject(error):resolve({events:[...events.values()],complete});};
   const cancel=()=>finish(new DOMException('Aborted','AbortError')),timer=setTimeout(()=>{complete=false;finish();},Math.min(timeout,POLL_LIMITS.timeout));signal.addEventListener('abort',cancel,{once:true});
   const settled=()=>{if(--pending===0)finish();};
   for(const url of urls){
    const limits=Nip11Registry.get(url)?.limitation??{},plan=planTimeline(authors(),limits),normal=defaults.some(u=>new URL(u).href===new URL(url).href);
    const safe=(n:unknown,fallback:number)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0?n:fallback;
    const perRelay=Math.min(limit,safe(limits.max_limit,limit));
    // Existing feed plus optional profile/reference operations keep priority.
    if(perRelay<1||normal&&plan.error||safe(limits.max_subscriptions,Infinity)<(normal?plan.parts.length+6:2)){complete=false;settled();continue;}
    const id='p'+(++sequence).toString(36),subId=id+':0',filter={kinds:[1018],'#e':[poll.event.id],...(owner?{authors:[owner]}:{}),since:poll.event.created_at,until,limit:perRelay};
    if(subId.length>safe(limits.max_subid_length,Infinity)||new TextEncoder().encode(JSON.stringify(['REQ',subId,filter])).length>safe(limits.max_message_length,64*1024)){complete=false;settled();continue;}
    const group=new Subscription();all.add(group);const req=createRxBackwardReq(id);let ended=false,eose=false,count=0;
    const end=()=>{if(ended)return;ended=true;group.unsubscribe();settled();};
    group.add(rx.createAllMessageObservable().subscribe(packet=>{if(done||new URL(packet.from).href!==new URL(url).href||!('subId'in packet)||packet.subId!==subId)return;if(packet.type==='EOSE')eose=true;if(packet.type==='CLOSED'){complete=false;end();}}));
    group.add(rx.use(req,{on:{relays:[url]}}).subscribe({next:({event})=>{
     if(done||ended)return;if(++count>perRelay){complete=false;end();return;}
     if(event.kind!==1018||owner&&event.pubkey!==owner||!event.tags.some(t=>t[0]==='e'&&t[1]===poll.event.id)||event.created_at<poll.event.created_at||event.created_at>until||events.has(event.id))return;
     const size=new TextEncoder().encode(JSON.stringify(event)).length;if(bytes+size>POLL_LIMITS.bytes){complete=false;finish();return;}events.set(event.id,event);bytes+=size;if(events.size>=limit){complete=false;finish();}
    },complete:()=>queueMicrotask(()=>{if(!eose||count>=perRelay)complete=false;end();}),error:()=>{complete=false;end();}}));
    req.emit(filter);req.over();
   }
   if(signal.aborted)cancel();
  });
 };
}
