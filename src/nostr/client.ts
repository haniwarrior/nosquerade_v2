import { createRxNostr, createRxForwardReq, type RxNostrConfig } from 'rx-nostr';
import { verifier } from '@rx-nostr/crypto';
import { Subscription } from 'rxjs';
import { DEFAULT_RELAYS, HISTORY_LIMIT, MAX_EVENT_BYTES } from './config';
import { TimelineStore } from '../timeline/store';

export function createTimelineClient(store: TimelineStore, options: {
  relays?: readonly string[]; websocketCtor?: RxNostrConfig['websocketCtor'];
} = {}) {
  const rx = createRxNostr({
    websocketCtor: options.websocketCtor,
    // Reject oversized/invalid payloads before expensive cryptographic work.
    verifier: async event => {
      if (!Number.isSafeInteger(event.created_at) || event.created_at < 0 || event.created_at > Math.floor(Date.now()/1000) + 600) return false;
      if (new TextEncoder().encode(JSON.stringify(event)).length > MAX_EVENT_BYTES) return false;
      try { return await verifier(event); } catch { return false; }
    },
    signer: { getPublicKey: async () => { throw new Error('Read-only client'); }, signEvent: async () => { throw new Error('Read-only client'); } },
    connectionStrategy: 'lazy',
    retry: { strategy: 'exponential', initialDelay: 1000, maxCount: 5 },
    // No authenticator: AUTH challenges never invoke NIP-07.
  });
  rx.setDefaultRelays((options.relays ?? DEFAULT_RELAYS).map(url => ({url, read: true, write: false})));
  const subscriptions = new Subscription();
  const req = createRxForwardReq();
  subscriptions.add(rx.createConnectionStateObservable().subscribe(({from, state}) => store.connection(from, state)));
  subscriptions.add(rx.createAllMessageObservable().subscribe(packet => {
    if (packet.type === 'CLOSED') store.closeSubscription(packet.from);
  }));
  subscriptions.add(rx.use(req).subscribe(({ event }) => store.receive(event)));
  // One subscription per relay covers bounded history AND future events.
  // EOSE does not close a forward request. Reconnect replays at most 50 history
  // events per relay; retained/seen IDs remove replay duplicates.
  req.emit({ kinds: [1], limit: HISTORY_LIMIT });
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    subscriptions.unsubscribe();
    rx.dispose();
  };
}
