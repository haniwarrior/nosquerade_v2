import { memo } from 'react';
import type { Note } from '../timeline/store';
function localTime(seconds: number) {
  const date = new Date(seconds * 1000);
  const part = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${part(date.getMonth()+1)}-${part(date.getDate())} ${part(date.getHours())}:${part(date.getMinutes())}:${part(date.getSeconds())}`;
}
export const PostCard = memo(function PostCard({ note }: {note: Note}) {
  const date = new Date(note.created_at * 1000);
  return <article className="post-card" data-event-id={note.id}>
    <div className="post-top"><time dateTime={date.toISOString()} title={date.toISOString()}>{localTime(note.created_at)}</time></div>
    <div className="post-body">{note.content}</div>
  </article>;
});
