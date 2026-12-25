// Guest defaults and explicit NIP-65 discovery bootstrap.
export const DEFAULT_RELAYS = [
  'wss://yabu.me',
  'wss://nos.lol',
  'wss://relay.nostr.wirednet.jp',
  'wss://mrelay.nosquerade.app',
] as const;
export const HISTORY_LIMIT = 100;
export const VISIBLE_LIMIT = 200;
export const PENDING_LIMIT = 200;
export const SEEN_LIMIT = 2000;
export const MAX_EVENT_BYTES = 64 * 1024;
export const LIST_BYTES = 4 * 1024 * 1024;
