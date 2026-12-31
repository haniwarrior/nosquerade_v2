import {parseCoordinate} from '../post/coordinate';
import {responseGrace} from './grace';
import {targetKind} from '../post/addressTarget';
import {ownReactionBudget} from './ownReactions';
import {Nip11Registry} from 'rx-nostr';
import {relayFeed} from './relayFeed';
import {aroundQuery} from './around';
import {tagQuery} from '../user/pageQuery';
import {muteQuery} from './mutes';
import {pollQuery} from './polls';
import {zapReceiptQuery} from './zapReceipts';
import {ZapRepository} from '../zap/repository';
import {subscribeReplyInbox} from './replyInbox';
import {ReplyResolver} from '../replyFilter/resolver';
import {replyFilterSettings,inboxEnabled,type ReplyFilterSettings} from '../replyFilter/data';
import {relayListPublisher} from './relayPublish';
import {monitorErrors} from '../communication/monitor';
import type {ErrorSink} from '../communication/history';
import {ClientRepository} from '../clientInfo/repository';
import {clientInfoQuery} from '../clientInfo/query';
import {ownReactionQuery} from './ownReactions';
import {eventPublisher} from './publish';
import {subscribeReactions} from './reactions';
import {ProfileDatabase} from '../profile/database';
import {ProfileRepository} from '../profile/repository';
import {profileEventQuery} from '../profile/query';
import {RelayHintBudget} from './relayHint';
import { createRxNostr, type RxNostrConfig } from 'rx-nostr';
import {verifiedEvent} from './validation';
import { Subscription } from 'rxjs';
import { DEFAULT_RELAYS } from './config';
import {subscribeTimeline} from './timelineSubscription';
import type {Diagnostic} from '../diagnostics';
import {validKey} from '../account/preferences';
import type { RelaySetting } from '../account/relays';
import { replaceableQuery } from './replaceable';
import { EventRepository } from './repository';
import { eventLookup } from './lookup';
import { TimelineStore } from '../timeline/store';

import {finitePage} from '../user/pageQuery';
import type {BadgeFilter} from '../user/badges';
export function createTimelineClient(store: TimelineStore, options: {
  deferInitialFeeds?:boolean;
  award?:(note:import('../timeline/store').Note,history:boolean)=>void;
  coordinateReady?:boolean;onError?:ErrorSink;publishTimeoutMs?:number;diagnostic?:Diagnostic; relays?: readonly string[]; websocketCtor?: RxNostrConfig['websocketCtor'];
} = {}) {
  const rx = createRxNostr({
    websocketCtor: options.websocketCtor,
    // Reject oversized/invalid payloads before expensive cryptographic work.
    verifier: verifiedEvent,
    signer: { getPublicKey: async () => { throw new Error('Read-only client'); }, signEvent: async () => { throw new Error('Read-only client'); } },
    connectionStrategy: 'lazy',
    disconnectTimeout: 100,
    retry: { strategy: 'exponential', initialDelay: 1000, maxCount: 5 },
    // No authenticator: AUTH challenges never invoke NIP-07.
  });
  rx.setDefaultRelays((options.relays ?? DEFAULT_RELAYS).map(url => ({url, read: true, write: true})));
  const hintBudget=new RelayHintBudget();
  const repository = new EventRepository(store.findEvent, eventLookup(rx,8000,hintBudget,()=>owner,options.onError,options.diagnostic),50,2*1024*1024,options.diagnostic,options.coordinateReady??true);
  const clients=new ClientRepository(clientInfoQuery(rx,hintBudget,()=>authors,8000,()=>owner,options.onError));
  const profiles=new ProfileRepository(profileEventQuery(rx,hintBudget,8000,()=>owner,options.onError),256,256*1024,32,new ProfileDatabase());
  const zaps=new ZapRepository(profiles.getInfo);
  const subscriptions = new Subscription();
  let stopped=false,owner=store.getSnapshot().owner,authors:readonly string[]=[],target='',timelineEnabled=true,yaminabe=false;
  subscriptions.add(monitorErrors(rx,()=>owner,options.onError));
  let reportedLimits=new Set<string>();
  subscriptions.add(store.subscribe(()=>{
    if(!options.onError)return;const current=new Set<string>(),snapshot=store.getSnapshot();
    for(const r of snapshot.timelineReports)if((r.failedAuthors>0||(!r.totalAuthors&&r.error))&&r.parts===0){const key=`${owner}|timeline|${r.url}`;current.add(key);if(!reportedLimits.has(key))options.onError(owner,'relay-limit',r.url,'timeline');}
    for(const r of snapshot.reactionReports)if(r.status==='skipped'){const key=`${owner}|reaction|${r.url}`;current.add(key);if(!reportedLimits.has(key))options.onError(owner,'relay-limit',r.url,'reaction');}
    reportedLimits=current;
  }));
  let reactionOwner:string|undefined,endReactions:(()=>void)|undefined;
  const peekEvent=(id:string)=>repository.peek(id)??repository.peekReference({id,expectedKind:30023,purpose:'article'});
  const known=(id:string)=>id.startsWith('30023:')&&parseCoordinate(id)?store.knownEvent(id):
    store.findEvent(id)??store.replyParents().find(n=>n.id===id)??peekEvent(id);
  let mentionSettings=replyFilterSettings(null),replySettings=replyFilterSettings(null),replyOwner:string|undefined,endInbox:(()=>void)|undefined;
  const resolver=new ReplyResolver(store,repository.getPreview,known,()=>({owner:replyOwner,authors,settings:replySettings,mentions:mentionSettings}),options.diagnostic);
  const refreshFilter=()=>{store.setReplyFilter(owner,authors,replySettings,known,mentionSettings);resolver.schedule();};
  subscriptions.add(store.subscribe(resolver.schedule));
  subscriptions.add(repository.subscribe(()=>{store.refreshReplyView();resolver.schedule();}));
  // A direct around URL has no active feeds yet. Give its bounded read priority
  // over the three history bursts on the same sockets, once per cold start.
  let deferred=options.deferInitialFeeds===true;
  type Tab='home'|'inbox';
  let refreshing:{tab:Tab;finish:()=>void}|undefined;
  const stopInbox=()=>{if(refreshing?.tab==='inbox')refreshing.finish();endInbox?.();endInbox=undefined;};
  const startInbox=()=>{stopInbox();if(!deferred&&replyOwner&&(options.award||inboxEnabled(replySettings)||inboxEnabled(mentionSettings))&&readUrls.length&&!stopped)endInbox=subscribeReplyInbox(rx,replyOwner,authors,readUrls,resolver.offer,options.onError,options.diagnostic,8000,undefined,options.award,!inboxEnabled(replySettings)&&!inboxEnabled(mentionSettings));};
  const setReplyFilter=(key:string|undefined,value:ReplyFilterSettings,mentionValue:ReplyFilterSettings=replyFilterSettings(null))=>{
    if(stopped)return;const next=key===owner&&key&&validKey(key)?key:undefined,settings=replyFilterSettings(value),mentions=replyFilterSettings(mentionValue);
    if(replyOwner===next&&replySettings.scope===settings.scope&&replySettings.includeOwn===settings.includeOwn&&mentionSettings.scope===mentions.scope&&mentionSettings.includeOwn===mentions.includeOwn)return;
    const previousEnabled=!!replyOwner&&(inboxEnabled(replySettings)||inboxEnabled(mentionSettings)),changedOwner=replyOwner!==next;
    replyOwner=next;replySettings=settings;mentionSettings=mentions;
    if(changedOwner||previousEnabled!==(!!next&&(inboxEnabled(settings)||inboxEnabled(mentions)))){stopInbox();resolver.reset(changedOwner);startInbox();}
    refreshFilter();
  };
  subscriptions.add(repository.subscribe(store.revalidateReactions));
  const stopReactions=()=>{endReactions?.();endReactions=undefined;};
  const startReactions=()=>{
    stopReactions();if(!deferred&&reactionOwner&&readUrls.length&&!stopped)endReactions=subscribeReactions(rx,store,reactionOwner,authors,readUrls,known,options.diagnostic);
  };
  const setReactionAccount=(key:string|undefined)=>{
    if(stopped)return;const next=key&&key===owner&&validKey(key)?key:undefined;
    if(next===reactionOwner)return;stopReactions();reactionOwner=next;store.setReactionOwner(next,known);startReactions();
  };
  let endSubscription:(()=>void)|undefined;
  subscriptions.add(rx.createConnectionStateObservable().subscribe(({from,state})=>{
    store.connection(from,state);options.diagnostic?.('relay.connection',{relay:from,state});
  }));
  let readUrls=[...(options.relays??DEFAULT_RELAYS)].map(url=>new URL(url).href).sort();
  const endTimeline=()=>{if(refreshing?.tab==='home')refreshing.finish();endSubscription?.();endSubscription=undefined;};
  const startTimeline=(accepted?:()=>void)=>{
    if(deferred||!timelineEnabled||(!yaminabe&&!authors.length)||!readUrls.length||stopped)return;
    options.diagnostic?.('timeline.start',{yaminabe,authors:yaminabe?0:authors.length,relays:readUrls.length});
    endSubscription=subscribeTimeline(rx,store,yaminabe?[]:authors,readUrls,options.diagnostic,repository.getPreview,known,yaminabe,accepted);
  };
  const startFeeds=()=>{
    if(!deferred||stopped)return;
    deferred=false;
    startTimeline();startInbox();startReactions();
  };
  // Restart just one forward subscription. Its history and live events share
  // the same receiver. Keep old rows untouched until there is positive evidence.
  const refreshFeed=(tab:Tab,onReplace?:()=>void):Promise<boolean|undefined>=>{
    if(stopped||refreshing)return Promise.resolve(undefined);
    if(!owner||!readUrls.length)return Promise.resolve(false);
    if(tab==='home'&&(!timelineEnabled||yaminabe||!authors.length)||tab==='inbox'&&replyOwner!==owner)return Promise.resolve(false);
    const temporary=tab==='inbox'&&!inboxEnabled(replySettings)&&!inboxEnabled(mentionSettings);
    if(tab==='home')endTimeline();else stopInbox();
    return new Promise(resolve=>{
      let committed=false,done=false;
      const finish=(cancelled=false)=>{
        if(done)return;
        done=true;refreshing=undefined;clearTimeout(deadline);grace.cancel();
        if(temporary&&!cancelled)startInbox();
        onReplace=undefined;
        resolve(cancelled||stopped?undefined:committed);
      };
      const grace=responseGrace(finish);
      const deadline=setTimeout(finish,8000);
      refreshing={tab,finish:()=>finish(true)};
      const accepted=()=>{
        if(done||committed)return;
        committed=true;
        if(tab==='inbox')resolver.isolateInbox();else resolver.isolateHome();
        store.replaceFeed(tab);
        onReplace?.();
        grace.start();
      };
      if(tab==='home')startTimeline(accepted);
      else endInbox=subscribeReplyInbox(rx,replyOwner!,authors,readUrls,resolver.offer,options.onError,options.diagnostic,8000,accepted,options.award);
    });
  };
  const setTimeline=(nextOwner:string|undefined,values:readonly string[],enabled=true,open=false)=>{
    if(stopped)return;
    // Fail closed even if a caller bypasses the account selector.
    const nextAuthors=nextOwner&&validKey(nextOwner)&&values.every(validKey)?[...new Set(values)].sort():[];
    const nextOpen=open===true&&!!nextOwner&&validKey(nextOwner);
    const fingerprint=JSON.stringify([nextOwner,nextAuthors,enabled,nextOpen]);if(target===fingerprint)return;
    const changedOwner=owner!==nextOwner,changedAuthors=JSON.stringify(authors)!==JSON.stringify(nextAuthors);
    if(changedOwner){setReactionAccount(undefined);stopInbox();resolver.reset(true);replyOwner=undefined;}
    const modeChanged=nextOpen!==yaminabe;
    const restart=changedOwner||modeChanged||enabled!==timelineEnabled||(!nextOpen&&changedAuthors);
    if(restart)endTimeline();
    yaminabe=nextOpen;
    target=fingerprint;owner=nextOwner;authors=nextAuthors;timelineEnabled=enabled;if(changedOwner||changedAuthors)clients.clear();if(reactionOwner&&changedAuthors)stopReactions();if(changedOwner)store.reset(false,nextOwner);
    store.setYaminabe(yaminabe);
    if(!changedOwner&&!yaminabe&&(changedAuthors||modeChanged))store.retainAuthors(nextAuthors);
    if(changedOwner){receiptNetwork.abort();receiptNetwork=new AbortController();zaps.clear();repository.clear();profiles.clear();}
    refreshFilter();if(restart)startTimeline();if(reactionOwner&&changedAuthors)startReactions();if(replyOwner&&changedAuthors){resolver.reset();startInbox();}
  };
  let receiptNetwork=new AbortController();
  // Shared lifetime ends on owner/read changes or client disposal.
  const queryAround=aroundQuery(rx,()=>({owner:owner??'',authors:timelineEnabled?authors:[],open:timelineEnabled&&yaminabe,urls:readUrls,reply:replySettings,mention:mentionSettings}),repository.getPreview,known);
  const tags=tagQuery(rx,()=>readUrls);
  const queryTag:typeof tags=(key,until,seen,signal)=>tags(key,until,seen,AbortSignal.any([signal,receiptNetwork.signal]));
  const receipts=zapReceiptQuery(rx,()=>({owner,authors}),hintBudget,options.onError);
  const queryZapReceipts:typeof receipts=(key,records,signal,discovery)=>receipts(key,records,AbortSignal.any([signal,receiptNetwork.signal]),discovery);
  const publicZapTarget:import('./repository').Lookup=async(ref,signal)=>{
    const reference={...ref,...(ref.expectedKind===30023?{purpose:'article' as const}:targetKind(ref.expectedKind)?{purpose:'reference' as const}:{purpose:'display' as const})};
    const held=ref.id?repository.peek(ref.id,true):undefined;if(held&&(!ref.expectedKind||held.kind===ref.expectedKind))return held;
    if(ref.expectedKind)return repository.getBackground(reference,signal);
    try{return await repository.getBackground({...reference,expectedKind:1},signal);}catch(error){if(signal.aborted)throw error;try{return await repository.getBackground({...reference,expectedKind:1111},signal);}catch(error){if(signal.aborted)throw error;try{return await repository.getBackground({...reference,expectedKind:7},signal);}catch(error){if(signal.aborted)throw error;return repository.getBackground({...reference,expectedKind:1068},signal);}}}
  };
  const publicZapRecipient:import('../zap/publicReceipt').PublicZapPorts['recipient']=async(ref,signal)=>{
    const combined=AbortSignal.any([signal,receiptNetwork.signal]);
    await profiles.getInfo(ref,combined,{priority:4,refresh:true});combined.throwIfAborted();
    const profile=profiles.peekEvent(ref.pubkey);if(!profile)return;
    const result=await zaps.lookup(ref,combined);combined.throwIfAborted();
    if(result.state==='supported')return {profile,info:result.info};
  };
  const pollNetwork=new AbortController();
  const polls=pollQuery(rx,()=>authors,hintBudget);
  const queryPoll:typeof polls=(poll,key,signal)=>polls(poll,key,AbortSignal.any([signal,pollNetwork.signal]));
  const stop=()=>{
    if(stopped)return;stopped=true;pollNetwork.abort();receiptNetwork.abort();endTimeline();stopReactions();stopInbox();resolver.dispose();store.setReactionOwner(owner,store.findEvent);
    zaps.dispose();clients.dispose();profiles.dispose();repository.dispose();subscriptions.unsubscribe();rx.dispose();
  };
  const relayFingerprint=(relays:readonly RelaySetting[])=>JSON.stringify(relays.map(r=>({url:new URL(r.url).href,read:r.read,write:r.write})).sort((a,b)=>a.url.localeCompare(b.url)));
  let fingerprint=relayFingerprint((options.relays ?? DEFAULT_RELAYS).map(url=>({url,read:true,write:true})));
  const setRelays=(relays:RelaySetting[])=>{
    if(stopped)return;
    const next=relayFingerprint(relays);if(next===fingerprint){options.diagnostic?.('coordinate.relays.unchanged',{read:readUrls.length});return;}fingerprint=next;
    const nextRead=[...new Set(relays.filter(r=>r.read).map(r=>new URL(r.url).href))].sort();
    const changedRead=JSON.stringify(nextRead)!==JSON.stringify(readUrls);
    options.diagnostic?.('coordinate.relays.apply',{changedRead,before:readUrls.map(url=>new URL(url).origin).join(','),after:nextRead.map(url=>new URL(url).origin).join(',')});
    if(changedRead){receiptNetwork.abort();receiptNetwork=new AbortController();zaps.clear();endTimeline();stopReactions();stopInbox();resolver.reset(true);clients.clear();}
    store.setRelayUrls(relays.filter(r=>r.read).map(r=>r.url),changedRead);
    rx.setDefaultRelays(relays);readUrls=nextRead;
    if(changedRead){repository.resetCoordinates();profiles.resetNetwork();startTimeline();if(reactionOwner)startReactions();if(replyOwner)startInbox();resolver.schedule();}
    for(const relay of relays) { const state=rx.getRelayStatus(relay.url)?.connection;if(state)store.connection(relay.url,state); }
  };
  const queryBadges=(filters:BadgeFilter[],signal:AbortSignal)=>{
    const until=Math.floor(Date.now()/1000)+600;
    const bytes=new TextEncoder().encode(JSON.stringify(['REQ','u123456789:0',...filters.map(f=>({...f,until}))])).length;
    const urls=readUrls.slice(0,8).filter(url=>{
     const l=Nip11Registry.get(url)?.limitation;
     return ownReactionBudget(authors,{...l,max_subscriptions:l?.max_subscriptions===undefined?undefined:l.max_subscriptions-2})&&
      (l?.max_subid_length??Infinity)>=12&&bytes<=(l?.max_message_length??65536)&&filters.every(f=>f.limit<=(l?.max_limit??Infinity));
    });
    if(!urls.length)throw Error();
    return finitePage(rx,urls,8000,filters,filters.flatMap(f=>f.kinds),filters.reduce((n,f)=>n+f.limit,0),until,signal,true)
     .then(r=>({...r,complete:r.complete&&urls.length===readUrls.length}));
  };
  return Object.assign(stop, {startFeeds,openRelay:relayFeed(rx,repository.getPreview,options.websocketCtor),queryBadges,refreshFeed,queryAround,queryTag,setCoordinateReady:repository.setCoordinateReady,queryPoll,publicZapTarget,publicZapRecipient,queryZapReceipts,setReplyFilter,queryFollowUpdate:replaceableQuery(rx,3000,DEFAULT_RELAYS,options.diagnostic,options.onError,()=>authors),publishRelayList:relayListPublisher(rx,options.publishTimeoutMs??8000,options.onError),queryBookmarks:replaceableQuery(rx,8000,[],options.diagnostic,options.onError,()=>authors),queryMute:muteQuery(rx,()=>authors,options.onError),queryEmoji:replaceableQuery(rx,8000,[],options.diagnostic,options.onError,()=>authors),queryOwnReactions:ownReactionQuery(rx,()=>({owner,authors}),8000,options.onError),publish:eventPublisher(rx,options.publishTimeoutMs??8000,options.onError,()=>owner), setReactionAccount, getClientInfo:clients.get, peekEvent, queryProfile:profileEventQuery(rx,hintBudget,8000,()=>owner,options.onError,true),peekProfile:profiles.peekEvent,acceptProfile:profiles.acceptPublished,getZap:zaps.lookup,confirmZap:zaps.confirm,getProfile:profiles.get, getProfileInfo:profiles.getInfo, getEventPage:repository.getPage,getEvent: repository.get, getQuote:repository.getPreview, setTimeline, setRelays, queryAccount:replaceableQuery(rx,8000,DEFAULT_RELAYS,options.diagnostic,options.onError,()=>authors)});
}
