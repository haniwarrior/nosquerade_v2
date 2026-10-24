import { memo } from 'react';
import type { Note } from '../timeline/store';
import type { EventReference } from '../post/reply';
import { postPresentation, type PostDisplayState } from '../post/presentation';
import {localTime} from '../post/time';
import {quotePresentation} from '../post/quote';
import type {Lookup} from '../nostr/repository';
import {QuotePreview} from './QuotePreview';
export const PostCard = memo(function PostCard({ note, onReply, onQuote, getQuote, quoteEnabled=true, displayState }: {
  note: Note; getQuote?:Lookup;quoteEnabled?:boolean;onQuote?:(reference:EventReference,origin:string)=>void;onReply?: (reference: EventReference, origin:string)=>void; displayState?:PostDisplayState;
}) {
  const date = new Date(note.created_at * 1000);
  const presentation=postPresentation(note);
  const quote=quotePresentation(note);
  const state=displayState ?? presentation.state;
  return <article className="post-card" data-event-id={note.id}>
    <div className="post-top" data-state={state.header}>
      <time dateTime={date.toISOString()} title={date.toISOString()}>{localTime(note.created_at)}</time>
      <span className="post-badges">{presentation.reply && onReply && <button className="reply-badge" aria-label="返信先の投稿を表示"
        onClick={()=>onReply(presentation.reply!,note.id)}>↩ Reply</button>}
      {quote.target&&onQuote&&<button className="quote-badge" aria-label="引用元の投稿を表示" onClick={()=>onQuote(quote.target!,note.id)}>❝ ❞ Quote</button>}</span>
    </div>
    <div className="post-body">{quote.target&&onQuote?quote.content:note.content}</div>
    {quote.target&&onQuote&&<QuotePreview reference={quote.target} lookup={getQuote} enabled={quoteEnabled} onOpen={()=>onQuote(quote.target!,note.id)}/>}
  </article>;
});
