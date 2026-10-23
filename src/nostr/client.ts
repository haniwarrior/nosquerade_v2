import { createRxNostr, createRxForwardReq, type RxNostrConfig } from 'rx-nostr';
import { verifier } from '@rx-nostr/crypto';
import { Subscription } from 'rxjs';
import { DEFAULT_RELAYS, HISTORY_LIMIT, MAX_EVENT_BYTES } from './config';
import type { RelaySetting } from '../account/relays';
import { replaceableQuery } from './replaceable';
import { EventRepository } from './repository';
import { eventLookup } from './lookup';
import { TimelineStore } from '../timeline/store';

export function createTimelineClient(store: TimelineStore, options: {
  relays?: readonly string[]; websocketCtor?: RxNostrConfig['websocketCtor'];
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
    disconnectTimeout: 0,
    retry: { strategy: 'exponential', initialDelay: 1000, maxCount: 5 },
    // No authenticator: AUTH challenges never invoke NIP-07.
  });
  rx.setDefaultRelays((options.relays ?? DEFAULT_RELAYS).map(url => ({url, read: true, write: true})));
  const repository = new EventRepository(store.findEvent, eventLookup(rx));
  const timelineIds = new Set<string>();
  const subscriptions = new Subscription();
  const req = createRxForwardReq();
  subscriptions.add(rx.createConnectionStateObservable().subscribe(({from, state}) => store.connection(from, state)));
  subscriptions.add(rx.createOutgoingMessageObservable().subscribe(({message}) => {
    if(message[0] === 'REQ' && message.slice(2).some(f => typeof f === 'object' && f !== null && 'limit' in f && f.limit === HISTORY_LIMIT && !('ids' in f))) timelineIds.add(message[1]);
  }));
  subscriptions.add(rx.createAllMessageObservable().subscribe(packet => {
    if (packet.type === 'CLOSED' && timelineIds.has(packet.subId)) store.closeSubscription(packet.from);
  }));
  subscriptions.add(rx.use(req).subscribe(({ event }) => store.receive(event)));
  // One subscription per relay covers bounded history AND future events.
  // EOSE does not close a forward request. Reconnect replays at most 50 history
  // events per relay; retained/seen IDs remove replay duplicates.
  req.emit({ kinds: [1], limit: HISTORY_LIMIT });
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    repository.dispose();
    subscriptions.unsubscribe();
    rx.dispose();
  };
  let fingerprint=JSON.stringify((options.relays ?? DEFAULT_RELAYS).map(url=>({url,read:true,write:true})));
  const setRelays=(relays:RelaySetting[])=>{
    const next=JSON.stringify(relays);if(next===fingerprint)return;fingerprint=next;
    store.setRelayUrls(relays.filter(r=>r.read).map(r=>r.url));
    rx.setDefaultRelays(relays);
    for(const relay of relays) { const state=rx.getRelayStatus(relay.url)?.connection;if(state)store.connection(relay.url,state); }
  };
  return Object.assign(stop, {getEvent: repository.get, setRelays, queryAccount:replaceableQuery(rx)});
}
