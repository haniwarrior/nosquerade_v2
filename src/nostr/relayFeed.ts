import {createRxNostr,isExpired,Nip11Registry,type RxNostr,type RxNostrConfig} from 'rx-nostr';
import {TimelineStore} from '../timeline/store';
import {publicRelay} from './relayRoute';
import {subscribeTimeline} from './timelineSubscription';
import {timelineFilters,planTimeline} from './timelinePlan';
import {finitePage,orderPosts} from '../user/pageQuery';
import {GenericRepostResolver} from './genericReposts';
import {supportedPost} from '../post/comment';
import {recordEventSource} from './eventSource';
import type {Lookup} from './repository';
import {verifiedEvent} from './validation';
import {VISIBLE_LIMIT} from './config';

export type FeedStatus='loading'|'ready'|'auth'|'failed'|'timeout';
export type OpenRelay=ReturnType<typeof relayFeed>;
export function relayFeed(shared:RxNostr,lookup:Lookup,websocketCtor?:RxNostrConfig['websocketCtor']){
 return (raw:string,store:TimelineStore,notify:(status:FeedStatus)=>void)=>{
  const checked=publicRelay(raw);
  if(!checked)throw Error('不正なリレーURL');
  const url=checked;
  // Avoid retaining arbitrary hosts in the long-lived account pool.
  // rx-nostr normalizes trailing slashes and escapes in its connection keys.
  // Keep the exact validated path on the wire for a path-sensitive endpoint.
  const exact=url.endsWith('/')||url.includes('%');
  const Socket:NonNullable<RxNostrConfig["websocketCtor"]>=websocketCtor??globalThis.WebSocket;
  const rx=!exact&&shared.getDefaultRelay(url)?shared:createRxNostr({
   websocketCtor:exact?class extends Socket{constructor(){super(url);}}:Socket,verifier:verifiedEvent,connectionStrategy:'lazy',retry:{strategy:'off'},
   skipFetchNip11:true,disconnectTimeout:100,
   signer:{getPublicKey:async()=>{throw Error('Read only');},signEvent:async()=>{throw Error('Read only');}}
  });
  const lifetime=new AbortController();
  let stop:(()=>void)|undefined,deadline:ReturnType<typeof setTimeout>|undefined;
  let resolve:(()=>void)|undefined,ended=false,reading=false;
  function clear(){
   clearTimeout(deadline);stop?.();stop=undefined;
   resolve?.();resolve=undefined;
  }
  function start(refresh=false){
   if(ended||reading||resolve)return Promise.resolve();
   clear();notify('loading');
   return new Promise<void>(done=>{
    resolve=done;
    let challenged=false;
    const fail=(reason:FeedStatus)=>{
     if(ended)return;
     notify(reason);clear();
    };
    deadline=setTimeout(()=>fail(challenged?'auth':'timeout'),10000);
    const accepted=()=>{
     if(!resolve||ended)return;
     if(refresh)store.replaceFeed('home');
     clearTimeout(deadline);notify('ready');resolve();resolve=undefined;
    };
    stop=subscribeTimeline(rx,store,[],[url],undefined,lookup,store.findEvent,true,accepted,{
     external:rx!==shared,challenge:()=>{challenged=true;},fail
    });
   });
  }
  const generic=new GenericRepostResolver(lookup,store.findEvent);
  async function older(){
   if(reading||ended||resolve)return;
   const notes=store.getSnapshot().notes,oldest=notes.at(-1);
   if(!oldest||notes.length>=VISIBLE_LIMIT)return false;
   reading=true;
   try{
    const plan=planTimeline([],Nip11Registry.get(url)?.limitation,true);
    const filters=timelineFilters(plan.parts[0]);
    const signal=lifetime.signal;
    const batch=await finitePage(rx,[url],8000,filters,filters.flatMap(f=>f.kinds),100,oldest.created_at,signal,true);
    if(!batch.events.length&&!batch.complete)throw Error('接続失敗');
    const older=[];
    for(const event of batch.events.sort(orderPosts)){
     if(store.findEvent(event.id)||isExpired(event))continue;
     if(event.kind===16&&!await generic.resolve(event,signal))continue;
     if(!supportedPost(event,store.findEvent))continue;
     recordEventSource(event,url);older.push(event);
    }
    signal.throwIfAborted();
    if(!older.length&&batch.events.length>=100)throw Error('同秒の取得上限');
    return store.appendHistory(older);
   }finally{reading=false;}
  }
  return {start,older,dispose(){
   if(ended)return;ended=true;lifetime.abort();generic.dispose();clear();
   if(rx!==shared)rx.dispose();
  }};
 };
}
