import {Nip11Registry,type RxNostr} from 'rx-nostr';
import {replaceableQuery,type AccountQueryResult} from './replaceable';
import type {ErrorSink} from '../communication/history';
import type {MuteKind} from '../mute/data';
export type MuteQuery=(owner:string,kind:MuteKind,signal:AbortSignal,remainingMs?:number)=>Promise<AccountQueryResult>;
/** Existing pool; yield behind startup, reserve TL/transient capacity, no polling. */
export function muteQuery(rx:RxNostr,authors:()=>readonly string[],report?:ErrorSink):MuteQuery{
 return async(owner,kind,signal,remainingMs=8000)=>{
  signal.throwIfAborted();const started=Date.now(),budget=Math.max(1,Math.min(8000,remainingMs));let timer:ReturnType<typeof setTimeout>|undefined;
  try{await Promise.race([Promise.all(Object.keys(rx.getDefaultRelays({filter:'read-all'})).slice(0,8).map(url=>Nip11Registry.get(url)??Nip11Registry.getOrFetch(url).catch(()=>undefined))),new Promise<void>(resolve=>{timer=setTimeout(resolve,Math.min(500,budget));})]);}finally{clearTimeout(timer);}
  signal.throwIfAborted();const left=budget-(Date.now()-started);if(left<=0)return {complete:false,responded:0,total:0,reason:'timeout'};
  return replaceableQuery(rx,left,[],undefined,report,authors)(owner,kind,signal,kind===30000?'mute':undefined);
 };
}
