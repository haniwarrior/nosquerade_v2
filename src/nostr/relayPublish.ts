import {verifiedEvent} from './validation';
import {isExpired} from 'rx-nostr';
import {Nip11Registry,type RxNostr} from 'rx-nostr';
import {eventPublisher,type Publish,type PublishResult} from './publish';
import type {ErrorSink} from '../communication/history';
/** Finite publication, 4 targets concurrently, 12 total, preserving the same signed event. */
export function relayListPublisher(rx:RxNostr,timeoutMs=8000,report?:ErrorSink):Publish{
 const send=eventPublisher(rx,timeoutMs,report,undefined,true);
 return async(event,urls,signal)=>{
  if(event.kind!==10002||isExpired(event)||!await verifiedEvent(event))throw Error('リレー設定以外は公開できません。');
  const targets=[...new Set(urls.map(u=>new URL(u).href))].slice(0,12),relays:PublishResult['relays']=[];
  for(let start=0;start<targets.length;start+=4){signal.throwIfAborted();const allowed:string[]=[];
    for(const url of targets.slice(start,start+4)){
      const max=Nip11Registry.get(url)?.limitation?.max_message_length;
      if(max!==undefined&&new TextEncoder().encode(JSON.stringify(['EVENT',event])).length>max){relays.push({url,status:'rejected'});report?.(event.pubkey,'send-rejected',url,'publish');}else allowed.push(url);
    }
    if(allowed.length)try{const result=await send(event,allowed,signal);relays.push(...result.relays);}catch(error){signal.throwIfAborted();for(const url of allowed){relays.push({url,status:'network'});report?.(event.pubkey,'send-network',url,'publish');}}
  }
  return {accepted:relays.some(r=>r.status==='accepted'),relays};
 };
}
