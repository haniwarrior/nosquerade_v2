import {responseGrace} from '../nostr/grace';
import type {ErrorSink} from '../communication/history';
import {createRxBackwardReq,type RxNostr} from 'rx-nostr';
import {Subscription} from 'rxjs';
import {validKey} from '../account/preferences';
import {latestEvent} from '../account/events';
import type {Note} from '../timeline/store';
import type {ProfileReference} from '../post/body';
import {RelayHintBudget} from '../nostr/relayHint';
import {aborted} from '../nostr/repository';
import {validProfileContent,profileInfo,type ProfileInfo} from './data';
export type ProfileLookup=((reference:ProfileReference,signal:AbortSignal)=>Promise<string|undefined>) & {peekInfo?:(key:string)=>ProfileInfo|undefined;subscribe?:(key:string,fn:()=>void)=>()=>void};
export interface ProfileOptions {force?:boolean;address?:string;priority?:number;refresh?:boolean;fetch?:(reference:ProfileReference,signal:AbortSignal,progress:(event:Note)=>void)=>Promise<ProfileFetch>}
export type ProfileInfoLookup=((reference:ProfileReference,signal:AbortSignal,options?:ProfileOptions)=>Promise<ProfileInfo|undefined>) & {revision?:()=>number;peekVerified?:(key:string)=>ProfileInfo|undefined;peek?:(key:string)=>ProfileInfo|undefined;subscribe?:(key:string,fn:()=>void)=>()=>void};
export interface ProfileFetch {event?:Note;complete:boolean}
let profileSequence=0;
/** Latest verified metadata observed before all relays finish or the deadline. */
export function profileEventQuery(rx:RxNostr,budget=new RelayHintBudget(),timeoutMs=8000,owner:()=>string|undefined=()=>undefined,report?:ErrorSink,includeMalformed=false):(reference:ProfileReference,signal:AbortSignal)=>Promise<ProfileFetch>{
  return (reference,signal)=>new Promise((resolve,reject)=>{
    const account=owner();
    if(signal.aborted){reject(aborted());return;}
    if(!validKey(reference.pubkey)){resolve({complete:false});return;}
    const urls=budget.candidates(Object.keys(rx.getDefaultRelays({filter:'read-all'})),reference.relayHint);
    if(!urls.length){resolve({complete:false});return;}
    const id='profile-'+(++profileSequence),req=createRxBackwardReq(id),group=new Subscription();let done=false,sawEvent=false,newest:Note|undefined;const eose=new Set<string>();
    const grace=responseGrace(()=>finish());
    const finish=(cancel=false)=>{if(done)return;done=true;grace.cancel();clearTimeout(timer);signal.removeEventListener('abort',abort);group.unsubscribe();if(cancel)reject(aborted());else resolve({event:newest,complete:(!sawEvent||!!newest)&&urls.every(url=>eose.has(url))});};
    const abort=()=>finish(true),timer=setTimeout(()=>{report?.(account,'fetch-timeout',undefined,'profile');finish();},timeoutMs);signal.addEventListener('abort',abort,{once:true});
    group.add(rx.createAllMessageObservable().subscribe(packet=>{if(packet.type==='EVENT'&&packet.subId.startsWith(id+':'))sawEvent=true;if(packet.type==='EOSE'&&packet.subId.startsWith(id+':'))eose.add(new URL(packet.from).href);}));
    group.add(rx.use(req,{on:{relays:urls}}).subscribe({
      next:({event})=>{if(event.kind===0&&event.pubkey===reference.pubkey&&(includeMalformed||validProfileContent(event)))newest=latestEvent(newest,event,reference.pubkey,0);if(newest)grace.start();},
      complete:()=>queueMicrotask(()=>finish()),error:()=>finish(),
    }));
    req.emit({authors:[reference.pubkey],kinds:[0],limit:3,until:Math.floor(Date.now()/1000)+600});req.over();
  });
}

export function profileInfoQuery(rx:RxNostr,budget=new RelayHintBudget(),timeoutMs=8000,owner:()=>string|undefined=()=>undefined,report?:ErrorSink):ProfileInfoLookup{
 const query=profileEventQuery(rx,budget,timeoutMs,owner,report);return async(reference,signal)=>{const result=await query(reference,signal);return result.event?profileInfo(result.event):undefined;};
}

/** Compatibility API for body name callers; transport and selection are identical. */
export function profileQuery(rx:RxNostr,budget=new RelayHintBudget(),timeoutMs=8000):ProfileLookup{
  const query=profileInfoQuery(rx,budget,timeoutMs);return async(reference,signal)=>(await query(reference,signal))?.label;
}
