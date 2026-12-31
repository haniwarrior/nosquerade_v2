import {PreferenceSync} from './preferenceSync/controller';
import {BookmarkController} from './bookmarks/controller';
import {bindCoordinateNetwork} from './account/coordinateNetwork';
import {MuteUpdateController} from './mute/update';
import {MuteStore} from './mute/store';
import {MuteDatabase} from './mute/database';
import {PollComposerController} from './poll/composer';
import {PollController} from './poll/controller';
import {CustomEmojiStore} from './emoji/store';
import {PublicZapDatabase} from './zap/publicDatabase';
import {ZapReceiptStore} from './zap/receiptStore';
import {ZapController} from './zap/controller';
import {getNosskeyClient,disposeNosskey} from './account/nosskey';
import './styles/nosskey.css';
import {FollowController} from './follow/controller';
import {TimelineDatabase} from './persistence/database';
import {TimelinePersistence} from './persistence/controller';
import {captureTimelinePosition} from './persistence/scroll';
import type {ScrollPosition} from './persistence/data';
import {ComposerController} from './compose/controller';
import type {ProfileInfoLookup,ProfileLookup} from './profile/query';
import {createDiagnostics} from './diagnostics';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import {AccountController} from './account/controller';
import {Preferences,SESSION_KEY} from './account/preferences';
import type {Extension} from './account/nip07';
import { App } from './App';
import {watchFollowTimeline} from './timeline/follow';
import { TimelineStore } from './timeline/store';
import { createTimelineClient } from './nostr/client';
import type { Lookup } from './nostr/repository';
import { DEFAULT_RELAYS } from './nostr/config';
import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/post-card.css';

const diagnostic=import.meta.env.DEV&&new URLSearchParams(location.search).get('diagnostics')==='1'?createDiagnostics(record=>console.debug('[nosquerade] '+JSON.stringify(record))):undefined;
const originalScrollRestoration=history.scrollRestoration;history.scrollRestoration='manual';
const store = new TimelineStore(Math.floor(Date.now()/1000), DEFAULT_RELAYS);
// Network ownership is outside React render/effects, including StrictMode probes.
import {Awards} from './user/awards';
let awards:Awards|undefined,awardKey='';
const receiveAward=(n:import('./timeline/store').Note,history:boolean)=>{void awards?.offer(n,history,true);};
import {aroundRoute} from './user/navigation';
let stop = createTimelineClient(store,{deferInitialFeeds:!!aroundRoute(location.pathname)?.id,award:receiveAward,coordinateReady:false,diagnostic,onError:(owner,code,relay,source)=>account.errors.add(owner,code,relay,source)});
const preferences=new Preferences({getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value),removeItem:key=>localStorage.removeItem(key)});
const persistence=new TimelinePersistence(new TimelineDatabase());
let lastPosition:ScrollPosition|undefined,positionOwner:string|undefined,profileGeneration=0;
const account=new AccountController({diagnostic,canConfigureRelays:():boolean=>composer.canConfigureRelays(),publishRelays:(event,urls,signal)=>stop.publishRelayList(event,urls,signal),restoreTimeline:persistence.load,applyTimeline:cache=>{lastPosition=cache.position;positionOwner=cache.owner;store.restore(cache.notes,cache.position,cache.replyParents,!!cache.inbox);if(cache.inbox)store.restoreInbox(cache.owner,cache.inbox.notes,cache.inbox.parents);},
  nosskey:getNosskeyClient,
  provider:()=>(window as unknown as {nostr?:Extension}).nostr,
  preferences,
  setRelays:relays=>stop.setRelays(relays),
  query:(key,kind,signal)=>stop.queryAccount(key,kind,signal),
});
const bookmarks=new BookmarkController(account,(...args)=>stop.queryBookmarks(...args),(...args)=>stop.publish(...args),undefined,undefined,diagnostic);
const mutes=new MuteStore((owner,kind,signal,remaining)=>stop.queryMute(owner,kind,signal,remaining),new MuteDatabase(),account.getSigner);
mutes.enableAutomatic();
const muteUpdate=new MuteUpdateController(account,mutes,(event,urls,signal)=>stop.publish(event,urls,signal));
const syncMutes=()=>{const state=account.getSnapshot();mutes.configure(state.pubkey,JSON.stringify([state.method,state.relays.filter(r=>r.read).map(r=>r.url).sort()]),state.relaysReady!==false,state.method);};
const muteAccountOff=account.subscribe(syncMutes);syncMutes();
const customEmojis=new CustomEmojiStore((key,kind,signal,identifier)=>stop.queryEmoji(key,kind,signal,identifier),{clear:preferences.clearCustomEmojiEvents,load:key=>preferences.customEmojiEvents(key),save:(key,events)=>preferences.saveCustomEmojiEvents(key,events)},{account,publish:(event,urls,signal)=>stop.publish(event,urls,signal)});
const composer=new ComposerController(account,account.getSigner,(event,urls,signal)=>stop.publish(event,urls,signal),{customEmojis,diagnostic,preferences,lookup:(ref,signal)=>stop.getQuote(ref,signal),queryReactions:(owner,targets,known,signal)=>stop.queryOwnReactions(owner,targets,known,signal),knownEvent:id=>stop.peekEvent(id)??store.findEvent(id)});
const followController=new FollowController({account,provider:account.getSigner,query:(owner,signal)=>stop.queryFollowUpdate(owner,3,signal),publish:(event,urls,signal)=>stop.publish(event,urls,signal)});
const timelineBinding=watchFollowTimeline(account,(owner,authors,enabled,open)=>stop.setTimeline(owner,authors,enabled,open),owner=>stop.setReactionAccount(owner));
// Keep notification deduplication across relay changes and BFCache restores.
let pendingFeedback:{failure?:string}={},feedbackOwner:string|undefined;
const syncAwards=()=>{
 const s=account.getSnapshot(),key=JSON.stringify([s.pubkey,s.method,s.relaysReady,s.relays]);
 if(awardKey===key)return;
 awardKey=key;awards?.stop();
 if(feedbackOwner!==s.pubkey){feedbackOwner=s.pubkey;pendingFeedback={};}
 const current=awards=new Awards(s.pubkey??'',account,(...args)=>stop.queryBadges(...args),(...args)=>stop.publish(...args),store.setAwards,
  n=>!s.pubkey||mutes.display(n.pubkey,s.pubkey)==='show',diagnostic,pendingFeedback);
 if(s.relaysReady!==false)queueMicrotask(()=>{if(awards===current)void current.start();});
};
const offAwards=account.subscribe(syncAwards),offAwardMute=mutes.subscribe(()=>awards?.reconsider());
syncAwards();
const syncReplyFilter=()=>{const state=account.getSnapshot();stop.setReplyFilter(state.relaysReady===false?undefined:state.pubkey,composer.getSnapshot().replyFilter,composer.getSnapshot().mentionFilter);};
const replyAccountOff=account.subscribe(syncReplyFilter),replyComposerOff=composer.subscribe(syncReplyFilter);syncReplyFilter();
persistence.bind(account,store,()=>{const owner=account.getSnapshot().pubkey;if(positionOwner!==owner){positionOwner=owner;lastPosition=undefined;}return lastPosition=captureTimelinePosition(lastPosition);});
const rememberPosition=()=>persistence.schedule();window.addEventListener('scroll',rememberPosition,{passive:true});
const background=()=>{if(document.visibilityState==='hidden'){void persistence.flush();polls.suspend();zapReceipts.suspend();}else {if(account.getSnapshot().relaysReady!==false)void awards?.start(false);polls.resume();zapReceipts.resume();}};document.addEventListener('visibilitychange',background);
const coordinateNetwork=bindCoordinateNetwork(account,(ready,reason)=>stop.setCoordinateReady(ready,reason),diagnostic);
let restored:()=>void;
const startup=new Promise<void>(done=>{restored=done;});
const restore=()=>{void coordinateNetwork.restore().finally(restored);};
if(document.readyState==='complete')restore();else window.addEventListener('load',restore,{once:true});
const storage=(event:StorageEvent)=>{if(event.key===SESSION_KEY)account.logout();else if(event.key?.startsWith('nosquerade:zap-history:'))zapReceipts.changed();};
window.addEventListener('storage',storage);
const hide = () => {awards?.stop();awardKey="";preferenceSync.cancel();bookmarks.cancel();pollComposer.suspend();polls.suspend();zapReceipts.suspend();zapController.close();persistence.suspend();muteUpdate.cancel();mutes.suspend();followController.cancel();composer.suspend();account.suspend();stop();};
const show = (event: PageTransitionEvent) => {mutes.resume(); if (event.persisted) {persistence.resume();stop = createTimelineClient(store,{award:receiveAward,coordinateReady:false,diagnostic,onError:(owner,code,relay,source)=>account.errors.add(owner,code,relay,source)});stop.setRelays(account.getSnapshot().relays);profileGeneration++;for(const row of eventSubscriptions){row.end();row.end=stop.getQuote.subscribe?.(row.fn)??(()=>{});row.fn();}for(const row of profileSubscriptions){row.end();row.end=stop.getProfileInfo.subscribe?.(row.key,row.fn)??(()=>{});row.fn();}timelineBinding.sync();syncAwards();syncReplyFilter();coordinateNetwork.sync();if(account.getSnapshot().pubkey){if(account.getSnapshot().relaysReady===false)void account.reloadSettings();else void account.reloadFollows();}}if(document.visibilityState==='visible'){polls.resume();zapReceipts.resume();} };
window.addEventListener('pagehide', hide);
window.addEventListener('pageshow', show);
const getEventPage:Lookup=(reference,signal,context)=>stop.getEventPage(reference,signal,context);
const getEvent: Lookup=(reference,signal,context)=>stop.getEvent(reference,signal,context);
const eventSubscriptions=new Set<{fn:()=>void;end:()=>void}>();
const getQuote:Lookup=Object.assign((reference:Parameters<Lookup>[0],signal:AbortSignal,context?:Parameters<Lookup>[2])=>stop.getQuote(reference,signal,context),{peekReference:(reference:Parameters<Lookup>[0])=>stop.getQuote.peekReference?.(reference),networkRevision:()=>profileGeneration*1000000+(stop.getQuote.networkRevision?.()??0),subscribe:(fn:()=>void)=>{const row={fn,end:stop.getQuote.subscribe?.(fn)??(()=>{})};eventSubscriptions.add(row);return ()=>{row.end();eventSubscriptions.delete(row);};}});
const getKnownEvent=(id:string)=>stop.peekEvent(id)??store.findEvent(id);
const getProfile:ProfileLookup=Object.assign((reference:Parameters<ProfileLookup>[0],signal:AbortSignal)=>stop.getProfile(reference,signal),{peekInfo:(key:string)=>getProfileInfo.peek?.(key),subscribe:(key:string,fn:()=>void)=>getProfileInfo.subscribe!(key,fn)});
const profileSubscriptions=new Set<{key:string;fn:()=>void;end:()=>void}>();
const getProfileInfo:ProfileInfoLookup=Object.assign((reference:Parameters<ProfileInfoLookup>[0],signal:AbortSignal,options?:Parameters<ProfileInfoLookup>[2])=>stop.getProfileInfo(reference,signal,options),{
 revision:()=>profileGeneration*1000000+(stop.getProfileInfo.revision?.()??0),peekVerified:(key:string)=>stop.getProfileInfo.peekVerified?.(key),peek:(key:string)=>stop.getProfileInfo.peek?.(key),subscribe:(key:string,fn:()=>void)=>{const row={key,fn,end:stop.getProfileInfo.subscribe?.(key,fn)??(()=>{})};profileSubscriptions.add(row);return ()=>{row.end();profileSubscriptions.delete(row);};}
});
const root = createRoot(document.getElementById('root')!);
const profileEditPorts={query:(key:string,signal:AbortSignal)=>stop.queryProfile({pubkey:key},signal),peek:(key:string)=>stop.peekProfile(key),accept:(event:import('./timeline/store').Note)=>stop.acceptProfile(event),publish:(event:import('./timeline/store').Note,urls:readonly string[],signal:AbortSignal)=>stop.publish(event,urls,signal),settings:()=>composer.getSnapshot().images};
const zapReceipts=new ZapReceiptStore(account,preferences,(owner,records,signal,discovery)=>stop.queryZapReceipts(owner,records,signal,discovery),{storage:new PublicZapDatabase(),target:(ref,signal)=>stop.publicZapTarget(ref,signal),recipient:(ref,signal)=>stop.publicZapRecipient(ref,signal)});
if(document.visibilityState==='hidden')zapReceipts.suspend();
const pollComposer=new PollComposerController(account,account.getSigner,(event,urls,signal)=>stop.publish(event,urls,signal),{settings:()=>composer.getSnapshot().images});
const polls=new PollController(account,(poll,owner,signal)=>stop.queryPoll(poll,owner,signal),(event,urls,signal)=>stop.publish(event,urls,signal));
if(document.visibilityState==='hidden')polls.suspend();
const zapController=new ZapController(account,{preferences,changed:zapReceipts.changed,peek:key=>getProfileInfo.peek?.(key),profile:(ref,signal)=>stop.queryProfile(ref,signal),confirm:(key,endpoint,signal)=>stop.confirmZap(key,endpoint,signal)});
const getZap:import('./zap/repository').ZapLookup=Object.assign((ref:import('./post/body').ProfileReference,signal:AbortSignal)=>stop.getZap(ref,signal),{subscribe:(key:string,fn:()=>void)=>getProfileInfo.subscribe!(key,fn)});
const preferenceSync=new PreferenceSync(account,composer,bookmarks,zapController,(...args)=>stop.queryAccount(...args),(...args)=>stop.publish(...args));
root.render(<StrictMode><App startFeeds={()=>stop.startFeeds()} startup={startup} getAwards={()=>awards} refreshFeed={(tab,replace)=>stop.refreshFeed(tab,()=>{
  if(tab==='home')lastPosition=undefined;
  replace();
  queueMicrotask(()=>void persistence.flush());
})} openRelay={(...args)=>stop.openRelay(...args)} queryAround={(...args)=>stop.queryAround(...args)} queryTag={(...args)=>stop.queryTag(...args)} preferenceSync={preferenceSync} bookmarks={bookmarks} muteUpdate={muteUpdate} mutes={mutes} getEventPage={getEventPage} pollComposer={pollComposer} polls={polls} zapReceipts={zapReceipts} zapController={zapController} getZap={getZap} profileEditPorts={profileEditPorts} followController={followController} getClientInfo={(reference,signal)=>stop.getClientInfo(reference,signal)} composer={composer} store={store} getEvent={getEvent} getQuote={getQuote} getProfile={getProfile} getProfileInfo={getProfileInfo} getKnownEvent={getKnownEvent} account={account}/></StrictMode>);
if (import.meta.hot) import.meta.hot.dispose(() => {
  offAwards();offAwardMute();awards?.stop();preferenceSync.cancel();bookmarks.dispose();coordinateNetwork.dispose();muteUpdate.dispose();muteAccountOff();mutes.dispose();
  pollComposer.dispose();
  polls.dispose();
  zapReceipts.dispose();
  disposeNosskey();history.scrollRestoration=originalScrollRestoration;document.removeEventListener('visibilitychange',background);persistence.dispose();window.removeEventListener('scroll',rememberPosition);replyAccountOff();replyComposerOff();followController.dispose();composer.dispose();timelineBinding.unsubscribe();account.dispose();stop(); root.unmount();
  window.removeEventListener('load',restore);window.removeEventListener('storage',storage);
  zapController.dispose();
  window.removeEventListener('pagehide', hide);
  window.removeEventListener('pageshow', show);
});
