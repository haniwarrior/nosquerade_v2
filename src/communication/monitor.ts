import {Subscription} from 'rxjs';
import type {RxNostr} from 'rx-nostr';
import type {ErrorSink,ErrorSource} from './history';
/** Observers only. No REQ, polling, or raw payload persistence. */
export function monitorErrors(rx:RxNostr,owner:()=>string|undefined,report?:ErrorSink){
 const group=new Subscription();if(!report)return group;
 const pending=new Map<string,{owner?:string;source:ErrorSource}>(),owned=new Map<string,string|undefined>(),recent=new Map<string,number>();
 const transport=(from:string,code:'connection'|'connection-timeout'='connection')=>{const url=new URL(from).href,actor=owned.get(url);const key=`${actor}:${url}`,now=Date.now();if(now-(recent.get(key)??0)<500)return;recent.set(key,now);if(recent.size>256)recent.delete(recent.keys().next().value!);report(actor,code,from,'connection');};
 group.add(rx.createAllErrorObservable().subscribe(({from,reason})=>transport(from,reason instanceof Error&&/timeout/i.test(reason.name)?'connection-timeout':'connection')));
 group.add(rx.createConnectionStateObservable().subscribe(({from,state})=>{if(state==='connecting'||state==='retrying'){const url=new URL(from).href;owned.set(url,owner());if(owned.size>512)owned.delete(owned.keys().next().value!);}if(state==='error'||state==='rejected')transport(from);}));
 group.add(rx.createOutgoingMessageObservable().subscribe(({to,message})=>{const url=new URL(to).href,key=`${url}|${message[1]}`;if(message[0]==='REQ'||message[0]==='EVENT'){owned.set(url,owner());if(owned.size>512)owned.delete(owned.keys().next().value!);}if(message[0]==='CLOSE'){pending.delete(key);return;}if(message[0]!=='REQ')return;const kinds=message.slice(2).flatMap(f=>typeof f==='object'&&f!==null&&'kinds'in f?f.kinds??[]:[]);const source:ErrorSource=kinds.includes(10002)||kinds.includes(3)?'account':kinds.includes(31990)?'client':kinds.includes(0)?'profile':kinds.includes(7)||kinds.includes(5)?'reaction':message.slice(2).some(f=>typeof f==='object'&&f!==null&&'ids'in f)?'reference':'timeline';pending.set(key,{owner:owner(),source});if(pending.size>512)pending.delete(pending.keys().next().value!);}));
 group.add(rx.createAllMessageObservable().subscribe(packet=>{if(packet.type!=='CLOSED')return;const key=`${new URL(packet.from).href}|${packet.subId}`,p=pending.get(key);if(p){pending.delete(key);report(p.owner,'req-rejected',packet.from,p.source);}}));
 return group;
}
