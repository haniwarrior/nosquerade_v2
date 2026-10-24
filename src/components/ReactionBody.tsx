import type {Note} from '../timeline/store';
import {reactionContent} from '../post/reaction';
import {PostBody} from './PostBody';
export function ReactionBody({note,enabled=true}:{note:Note;enabled?:boolean}){
  const text=reactionContent(note.content),custom=/^:[A-Za-z0-9_-]{1,100}:$/.test(text);
  return <div className="reaction-body">{custom?<PostBody key={note.id} note={note} enabled={enabled} content={text} truncate={false}/>:<span>{text}</span>}</div>;
}
