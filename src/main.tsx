import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import {AccountController} from './account/controller';
import {Preferences,SESSION_KEY} from './account/preferences';
import type {Extension} from './account/nip07';
import { App } from './App';
import { TimelineStore } from './timeline/store';
import { createTimelineClient } from './nostr/client';
import type { Lookup } from './nostr/repository';
import { DEFAULT_RELAYS } from './nostr/config';
import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/post-card.css';

const store = new TimelineStore(Math.floor(Date.now()/1000), DEFAULT_RELAYS);
// Network ownership is outside React render/effects, including StrictMode probes.
let stop = createTimelineClient(store);
const account=new AccountController({
  provider:()=>(window as unknown as {nostr?:Extension}).nostr,
  preferences:new Preferences({getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value),removeItem:key=>localStorage.removeItem(key)}),
  setRelays:relays=>stop.setRelays(relays),
  query:(key,kind,signal)=>stop.queryAccount(key,kind,signal),
});
const restore=()=>{void account.restore();};
if(document.readyState==='complete')restore();else window.addEventListener('load',restore,{once:true});
const storage=(event:StorageEvent)=>{if(event.key===SESSION_KEY)account.logout();};
window.addEventListener('storage',storage);
const hide = () => {account.suspend();stop();};
const show = (event: PageTransitionEvent) => { if (event.persisted) {stop = createTimelineClient(store);stop.setRelays(account.getSnapshot().relays);if(account.getSnapshot().pubkey)void account.reloadFollows();} };
window.addEventListener('pagehide', hide);
window.addEventListener('pageshow', show);
const getEvent: Lookup=(reference,signal)=>stop.getEvent(reference,signal);
const root = createRoot(document.getElementById('root')!);
root.render(<StrictMode><App store={store} getEvent={getEvent} account={account}/></StrictMode>);
if (import.meta.hot) import.meta.hot.dispose(() => {
  account.dispose();stop(); root.unmount();
  window.removeEventListener('load',restore);window.removeEventListener('storage',storage);
  window.removeEventListener('pagehide', hide);
  window.removeEventListener('pageshow', show);
});
