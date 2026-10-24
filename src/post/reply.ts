export interface EventReference { id: string; relayHint?: string; embeddedEvent?: string; expectedAuthor?: string }
export const isEventId = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

/** NIP-10 marked tags take precedence; malformed/ambiguous parents never fall back. */
export function replyTarget(event: { kind: number; tags: unknown; content?: string }): EventReference | undefined {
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
