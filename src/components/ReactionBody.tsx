import type {Note} from '../timeline/store';
import {reactionContent} from '../post/reaction';
import {PostBody} from './PostBody';
export function ReactionBody({note,enabled=true,inline=false}:{note:Note;enabled?:boolean;inline?:boolean}){
  const text=reactionContent(note.content),custom=/^:[A-Za-z0-9_-]{1,100}:$/.test(text);
  const Root=inline?'span':'div';
  return <Root className="reaction-body">{custom?<PostBody inline={inline} references={false} key={note.id} note={note} enabled={enabled} content={text} truncate={false}/>:<span>{text}</span>}</Root>;
}
