import type {EventReference} from './reply';
export const isEventId = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

/** NIP-10 marked tags take precedence; malformed/ambiguous parents never fall back. */
export function nip10ReplyTarget(event: { kind: number; tags: unknown; content?: string }): EventReference | undefined {
  if (event.kind !== 1 || !Array.isArray(event.tags)) return;
  const entries = event.tags.map((tag: unknown, index: number) => ({tag, index}))
    .filter((entry): entry is {tag: unknown[]; index: number} => Array.isArray(entry.tag) && entry.tag[0] === 'e');
  const select = (tags: typeof entries): EventReference | undefined => {
    if (!tags.length || tags.some(({tag}) => !isEventId(tag[1]))) return;
    const ids = new Set(tags.map(({tag}) => tag[1]));
    if (ids.size !== 1) return;
    const id = tags[0].tag[1] as string;
    if ((event as {id?: string}).id === id) return;
    const hint = tags.find(({tag}) => typeof tag[2] === 'string' && tag[2])?.tag[2];
    return {id, ...(typeof hint === 'string' ? {relayHint:hint} : {})};
  };
  const replies = entries.filter(({tag}) => tag[3] === 'reply');
  if (replies.length) return select(replies);
  const roots = entries.filter(({tag}) => tag[3] === 'root');
  if (roots.length) return select(roots);
  // A marked mention/unknown marker does not become a positional reply.
  if (entries.some(({tag}) => tag[3] !== undefined && tag[3] !== '')) return;
  if (!entries.length || entries.some(({tag}) => !isEventId(tag[1]))) return;
  const last = entries[entries.length - 1];
  if (event.tags.some((tag: unknown) => Array.isArray(tag) && tag[0] === 'q' && tag[1] === last.tag[1])) return;
  // Deprecated #[tag-index] explicitly used in the text is evidence of a mention.
  if (event.content?.includes(`#[${last.index}]`)) return;
  return select([last]);
}

import type {Note} from '../timeline/store';
import {safeRelayHint} from '../nostr/relayHint';
import {validKey} from '../account/preferences';
/** Root inheritance is conservative: marked ambiguity never becomes a positional root. */
export function nip10Root(event:Note):{id:string;hint?:string;author?:string}|undefined {
 const es=event.tags.filter(t=>t[0]==='e');
 const marked=es.filter(t=>t[3]==='root');
 let roots=marked;
 if(!roots.length){if(es.some(t=>!!t[3])||!nip10ReplyTarget(event)||event.content.includes(`#[${event.tags.indexOf(es[0])}]`))return;roots=es.slice(0,1);}
 if(!roots.length||roots.some(t=>!isEventId(t[1])||t[1]===event.id)||new Set(roots.map(t=>t[1])).size!==1)return;
 const authors=roots.map(t=>t[4]).filter(validKey);
 return {id:roots[0][1],hint:roots.map(t=>safeRelayHint(t[2])).find(Boolean),author:new Set(authors).size===1?authors[0]:undefined};
}

/** Ambiguous thread tags cannot establish that an event is a thread origin. */
export function nip10IsRoot(event:Note):boolean {
 return event.kind===1&&!nip10ReplyTarget(event)&&event.tags.filter(t=>t[0]==='e').every(t=>t[3]==='mention'||!t[3]&&event.tags.some(q=>q[0]==='q'&&q[1]===t[1]));
}
