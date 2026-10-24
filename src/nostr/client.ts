import { createRxNostr, type RxNostrConfig } from 'rx-nostr';
import { verifier } from '@rx-nostr/crypto';
import { Subscription } from 'rxjs';
import { DEFAULT_RELAYS, MAX_EVENT_BYTES } from './config';
import {subscribeTimeline} from './timelineSubscription';
import type {Diagnostic} from '../diagnostics';
import {validKey} from '../account/preferences';
import type { RelaySetting } from '../account/relays';
import { replaceableQuery } from './replaceable';
import { EventRepository } from './repository';
import { eventLookup } from './lookup';
import { TimelineStore } from '../timeline/store';

export function createTimelineClient(store: TimelineStore, options: {
  diagnostic?:Diagnostic; relays?: readonly string[]; websocketCtor?: RxNostrConfig['websocketCtor'];
} = {}) {
  const rx = createRxNostr({
    websocketCtor: options.websocketCtor,
    // Reject oversized/invalid payloads before expensive cryptographic work.
    verifier: async event => {
      if (!Number.isSafeInteger(event.created_at) || event.created_at < 0 || event.created_at > Math.floor(Date.now()/1000) + 600) return false;
      if (new TextEncoder().encode(JSON.stringify(event)).length > (event.kind === 3 ? 512*1024 : MAX_EVENT_BYTES)) return false;
      try { return await verifier(event); } catch { return false; }
    },
    signer: { getPublicKey: async () => { throw new Error('Read-only client'); }, signEvent: async () => { throw new Error('Read-only client'); } },
    connectionStrategy: 'lazy',
    disconnectTimeout: 100,
    retry: { strategy: 'exponential', initialDelay: 1000, maxCount: 5 },
    // No authenticator: AUTH challenges never invoke NIP-07.
  });
  rx.setDefaultRelays((options.relays ?? DEFAULT_RELAYS).map(url => ({url, read: true, write: true})));
  const repository = new EventRepository(store.findEvent, eventLookup(rx));
  const subscriptions = new Subscription();
  let stopped=false,owner:string|undefined,authors:readonly string[]=[],target='';
  let endSubscription:(()=>void)|undefined;
  subscriptions.add(rx.createConnectionStateObservable().subscribe(({from,state})=>{
    store.connection(from,state);options.diagnostic?.('relay.connection',{relay:from,state});
  }));
  let readUrls=[...(options.relays??DEFAULT_RELAYS)].map(url=>new URL(url).href).sort();
  const endTimeline=()=>{endSubscription?.();endSubscription=undefined;};
  const startTimeline=()=>{
    if(!authors.length||!readUrls.length||stopped)return;
    options.diagnostic?.('timeline.start',{authors:authors.length,relays:readUrls.length});
    endSubscription=subscribeTimeline(rx,store,authors,readUrls,options.diagnostic);
  };
  const setTimeline=(nextOwner:string|undefined,values:readonly string[])=>{
    if(stopped)return;
    // Fail closed even if a caller bypasses the account selector.
    const nextAuthors=nextOwner&&validKey(nextOwner)&&values.every(validKey)?[...new Set(values)].sort():[];
    const fingerprint=JSON.stringify([nextOwner,nextAuthors]);if(target===fingerprint)return;
    const changedOwner=owner!==nextOwner;
    target=fingerprint;owner=nextOwner;authors=nextAuthors;endTimeline();store.reset();
    if(changedOwner)repository.clear();
    startTimeline();
  };
  const stop=()=>{
    if(stopped)return;stopped=true;endTimeline();
    repository.dispose();subscriptions.unsubscribe();rx.dispose();
  };
  let fingerprint=JSON.stringify((options.relays ?? DEFAULT_RELAYS).map(url=>({url,read:true,write:true})));
  const setRelays=(relays:RelaySetting[])=>{
    if(stopped)return;
    const next=JSON.stringify(relays);if(next===fingerprint)return;fingerprint=next;
    const nextRead=[...new Set(relays.filter(r=>r.read).map(r=>new URL(r.url).href))].sort();
    const changedRead=JSON.stringify(nextRead)!==JSON.stringify(readUrls);
    if(changedRead)endTimeline();
    store.setRelayUrls(relays.filter(r=>r.read).map(r=>r.url),changedRead);
    rx.setDefaultRelays(relays);readUrls=nextRead;
    if(changedRead)startTimeline();
    for(const relay of relays) { const state=rx.getRelayStatus(relay.url)?.connection;if(state)store.connection(relay.url,state); }
  };
  return Object.assign(stop, {getEvent: repository.get, getQuote:repository.getPreview, setTimeline, setRelays, queryAccount:replaceableQuery(rx,8000,DEFAULT_RELAYS,options.diagnostic)});
}
