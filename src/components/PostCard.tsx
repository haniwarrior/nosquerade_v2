import { memo } from 'react';
import type { Note } from '../timeline/store';
import type { EventReference } from '../post/reply';
import { postPresentation, type PostDisplayState } from '../post/presentation';
function localTime(seconds: number) {
  const date = new Date(seconds * 1000);
  const part = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${part(date.getMonth()+1)}-${part(date.getDate())} ${part(date.getHours())}:${part(date.getMinutes())}:${part(date.getSeconds())}`;
}
export const PostCard = memo(function PostCard({ note, onReply, displayState }: {
  note: Note; onReply?: (reference: EventReference, origin:string)=>void; displayState?:PostDisplayState;
}) {
  const date = new Date(note.created_at * 1000);
  const presentation=postPresentation(note);
  const state=displayState ?? presentation.state;
  return <article className="post-card" data-event-id={note.id}>
    <div className="post-top" data-state={state.header}>
      <time dateTime={date.toISOString()} title={date.toISOString()}>{localTime(note.created_at)}</time>
      {presentation.reply && onReply && <button className="reply-badge" aria-label="返信先の投稿を表示"
        onClick={()=>onReply(presentation.reply!,note.id)}>↩ Reply</button>}
    </div>
    <div className="post-body">{note.content}</div>
  </article>;
});
