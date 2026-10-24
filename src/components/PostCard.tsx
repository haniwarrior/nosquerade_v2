import {PostBody} from './PostBody';
import { memo } from 'react';
import type { Note } from '../timeline/store';
import type { EventReference } from '../post/reply';
import { postPresentation, type PostDisplayState } from '../post/presentation';
import {localTime} from '../post/time';
import {quotePresentation} from '../post/quote';
import type {Lookup} from '../nostr/repository';
import {repostTarget} from '../post/repost';
import {QuotePreview} from './QuotePreview';
export const PostCard = memo(function PostCard({ note, onReply, onQuote, onRepost, getQuote, quoteEnabled=true, displayState }: {
  note: Note; onRepost?:(reference:EventReference,origin:string)=>void; getQuote?:Lookup;quoteEnabled?:boolean;onQuote?:(reference:EventReference,origin:string)=>void;onReply?: (reference: EventReference, origin:string)=>void; displayState?:PostDisplayState;
}) {
  const date = new Date(note.created_at * 1000);
  const presentation=postPresentation(note);
  const quote=quotePresentation(note);
  const repost=repostTarget(note);
  const state=displayState ?? presentation.state;
  return <article className="post-card" data-event-id={note.id}>
    <div className="post-top" data-state={state.header}>
      <time dateTime={date.toISOString()} title={date.toISOString()}>{localTime(note.created_at)}</time>
      <span className="post-badges">{note.kind===6&&<button type="button" className="repost-badge" aria-label="リポスト元の投稿を表示" disabled={!repost||!onRepost} onClick={()=>repost&&onRepost?.(repost,note.id)}>⇄ Repost</button>}{presentation.reply && onReply && <button className="reply-badge" aria-label="返信先の投稿を表示"
        onClick={()=>onReply(presentation.reply!,note.id)}>↩ Reply</button>}
      {quote.target&&onQuote&&<button className="quote-badge" aria-label="引用元の投稿を表示" onClick={()=>onQuote(quote.target!,note.id)}>❝ ❞ Quote</button>}</span>
    </div>
    {note.kind!==6&&<PostBody note={note} content={quote.target&&onQuote?quote.content:note.content} enabled={quoteEnabled}/>}
    {note.kind===6&&(repost?<QuotePreview reference={repost} lookup={getQuote} enabled={quoteEnabled} label="元投稿"/>:<div className="quote-card"><span className="quote-card__status">元投稿の参照が無効です。</span></div>)}
    {quote.target&&onQuote&&<QuotePreview reference={quote.target} lookup={getQuote} enabled={quoteEnabled}/>}
  </article>;
});
