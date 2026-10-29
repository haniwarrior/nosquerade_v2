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

const diagnostic=import.meta.env.DEV&&new URLSearchParams(location.search).get('diagnostics')==='1'?createDiagnostics(record=>console.debug('[nosquerade]',record)):undefined;
const store = new TimelineStore(Math.floor(Date.now()/1000), DEFAULT_RELAYS);
// Network ownership is outside React render/effects, including StrictMode probes.
let stop = createTimelineClient(store,{diagnostic});
const preferences=new Preferences({getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value),removeItem:key=>localStorage.removeItem(key)});
const account=new AccountController({diagnostic,
  provider:()=>(window as unknown as {nostr?:Extension}).nostr,
  preferences,
  setRelays:relays=>stop.setRelays(relays),
  query:(key,kind,signal)=>stop.queryAccount(key,kind,signal),
});
const composer=new ComposerController(account,()=>(window as unknown as {nostr?:Extension}).nostr,(event,urls,signal)=>stop.publish(event,urls,signal),{preferences,queryReactions:(owner,targets,known,signal)=>stop.queryOwnReactions(owner,targets,known,signal),knownEvent:id=>stop.peekEvent(id)??store.findEvent(id)});
const timelineBinding=watchFollowTimeline(account,(owner,authors)=>stop.setTimeline(owner,authors),owner=>stop.setReactionAccount(owner));
const restore=()=>{void account.restore();};
if(document.readyState==='complete')restore();else window.addEventListener('load',restore,{once:true});
const storage=(event:StorageEvent)=>{if(event.key===SESSION_KEY)account.logout();};
window.addEventListener('storage',storage);
const hide = () => {composer.suspend();account.suspend();stop();};
const show = (event: PageTransitionEvent) => { if (event.persisted) {stop = createTimelineClient(store,{diagnostic});stop.setRelays(account.getSnapshot().relays);timelineBinding.sync();if(account.getSnapshot().pubkey)void account.reloadFollows();} };
window.addEventListener('pagehide', hide);
window.addEventListener('pageshow', show);
const getEvent: Lookup=(reference,signal)=>stop.getEvent(reference,signal);
const getQuote:Lookup=(reference,signal)=>stop.getQuote(reference,signal);
const getKnownEvent=(id:string)=>stop.peekEvent(id)??store.findEvent(id);
const getProfile:ProfileLookup=(reference,signal)=>stop.getProfile(reference,signal);
const getProfileInfo:ProfileInfoLookup=(reference,signal)=>stop.getProfileInfo(reference,signal);
const root = createRoot(document.getElementById('root')!);
root.render(<StrictMode><App getClientInfo={(reference,signal)=>stop.getClientInfo(reference,signal)} composer={composer} store={store} getEvent={getEvent} getQuote={getQuote} getProfile={getProfile} getProfileInfo={getProfileInfo} getKnownEvent={getKnownEvent} account={account}/></StrictMode>);
if (import.meta.hot) import.meta.hot.dispose(() => {
  composer.dispose();timelineBinding.unsubscribe();account.dispose();stop(); root.unmount();
  window.removeEventListener('load',restore);window.removeEventListener('storage',storage);
  window.removeEventListener('pagehide', hide);
  window.removeEventListener('pageshow', show);
});
