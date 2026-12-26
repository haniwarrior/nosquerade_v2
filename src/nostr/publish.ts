import {pendingEvent} from '../user/awardLists';
import {responseGrace} from './grace';
import {preferenceAddress} from '../preferenceSync/event';
import {addressTarget} from '../post/addressTarget';
import {protectedEvent} from '../compose/repost';
import {parsePoll} from '../poll/data';
import {validArticle} from '../article/data';
import {parseGenericRepost} from '../post/repost';
import {resolveGenericRepost} from './genericReposts';
import {replyableComment} from '../post/comment';
import type {ErrorSink} from '../communication/history';
import {isExpired,Nip11Registry} from 'rx-nostr';
import type {RxNostr} from 'rx-nostr';
import {Subscription} from 'rxjs';
import type {Note} from '../timeline/store';
import {verifiedEvent} from './validation';
import {aborted} from './repository';
export interface PublishResult {accepted:boolean;relays:{url:string;status:'accepted'|'rejected'|'timeout'|'unconfirmed'|'network'}[]}
export type Publish=(event:Note,urls:readonly string[],signal:AbortSignal)=>Promise<PublishResult>;
/** Same pool, one already verified event, finite OK wait; no AUTH signer or extra REQ. */
export function eventPublisher(rx:RxNostr,timeoutMs=8000,report?:ErrorSink,accountOwner?:()=>string|undefined,waitAll=false):Publish{
 return async(event,urls,signal)=>{
  const actor=accountOwner?accountOwner():event.pubkey;
  if(signal.aborted)throw aborted();if((![0,1,3,5,6,7,16,1018,1068,1111,10000,10003,10002,30023].includes(event.kind)&&!((event.kind===10030||event.kind===10008||pendingEvent(event))&&event.pubkey===actor)&&!(addressTarget(event)&&(event.kind!==30030||!protectedEvent(event)))&&!(event.kind===30078&&event.pubkey===actor&&preferenceAddress(event)))||isExpired(event)||!await verifiedEvent(event))throw Error('署名済みの投稿が不正です。');if(event.kind===1111&&!replyableComment(event))throw Error('返信の参照タグが不正です。');if(signal.aborted)throw aborted();
  if(event.kind===16&&(!parseGenericRepost(event,'publish')||!!event.content&&!await resolveGenericRepost(event,undefined,signal,undefined,'publish')))throw Error('リポスト対象を検証できません。');
  if(event.kind===1068&&parsePoll(event).error)throw Error('アンケートの形式が不正です。');
  if(event.kind===30023&&!validArticle(event))throw Error('記事の形式が不正です。');
  let targets=[...new Set(urls.map(url=>new URL(url).href))];
  if(event.kind===10008||pendingEvent(event)||event.kind===10030||event.kind===30078&&preferenceAddress(event)){
   const bytes=new TextEncoder().encode(JSON.stringify(['EVENT',event])).length;
   const length=Array.from(event.content).length;
   targets=targets.filter(url=>{
    const limits=Nip11Registry.get(url)?.limitation;
    if(!limits)return true;
    const ok=(limits.max_message_length===undefined||bytes<=limits.max_message_length)&&
     (limits.max_event_tags===undefined||event.tags.length<=limits.max_event_tags)&&
     (limits.max_content_length===undefined||length<=limits.max_content_length);
    if(!ok)report?.(actor,'send-rejected',url,'publish');
    return ok;
   });
  }
  if(!targets.length)throw Error('write有効リレーがありません。');
  return new Promise((resolve,reject)=>{
   const group=new Subscription(),statuses=new Map(targets.map(url=>[url,'unconfirmed' as PublishResult['relays'][number]['status']]));let done=false;
   const grace=responseGrace(()=>finish());
   const finish=(failure?:unknown)=>{if(done)return;done=true;grace.cancel();clearTimeout(timer);signal.removeEventListener('abort',cancel);group.unsubscribe();if(failure)reject(failure);else resolve({accepted:[...statuses.values()].includes('accepted'),relays:[...statuses].map(([url,status])=>({url,status}))});};
   const cancel=()=>finish(aborted());const timer=setTimeout(()=>{for(const [url,state]of statuses)if(state==='unconfirmed'){statuses.set(url,'timeout');report?.(actor,'send-timeout',url,'publish');}finish();},timeoutMs);
   signal.addEventListener('abort',cancel,{once:true});
   try{group.add(rx.send(event,{on:{relays:targets},signer:{getPublicKey:async()=>event.pubkey,signEvent:async <K extends number>()=>event as Note & {kind:K}},completeOn:'all-ok'}).subscribe({
    next:packet=>{const from=new URL(packet.from).href;if(packet.eventId!==event.id||!statuses.has(from))return;if(packet.ok){statuses.set(from,'accepted');if(waitAll)grace.start();if(!waitAll||[...statuses.values()].every(v=>v!=='unconfirmed'))finish();}else if(packet.done){statuses.set(from,'rejected');report?.(actor,'send-rejected',from,'publish');if([...statuses.values()].every(v=>waitAll?v!=='unconfirmed':v==='rejected'))finish();}},
    complete:()=>finish(),error:()=>{for(const [url,state]of statuses)if(state==='unconfirmed'){statuses.set(url,'network');report?.(actor,'send-network',url,'publish');}finish();},
   }));}catch(error){finish(error);}
  });
 };
}
