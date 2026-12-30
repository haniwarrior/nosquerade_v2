import {PreviewSpan,ReceivedEmoji} from './EmojiPreview';
import {unicodeEmoji} from '../reaction/events';
import {RelayLink} from './RelayLink';
import {Hashtag} from './Hashtag';
import {hashtagTokens} from '../post/hashtag';
import type {Note} from '../timeline/store';
import {reactionContent} from '../post/reaction';
import {PostBody} from './PostBody';
export function ReactionBody({note,enabled=true,inline=false}:{note:Note;enabled?:boolean;inline?:boolean}){
  const text=reactionContent(note.content),custom=/^:[A-Za-z0-9_-]{1,100}:$/.test(text);
  const Root=inline?'span':'div';
  return <Root className="reaction-body">
    {custom?<ReceivedEmoji.Provider value>
      <PostBody inline={inline} references={false} key={note.id} note={note} enabled={enabled} content={text} truncate={false}/>
    </ReceivedEmoji.Provider>:unicodeEmoji(text)?
      <PreviewSpan key={text} unicode={text}>{text}</PreviewSpan>:
      <span>{hashtagTokens([{type:'text',text}]).map((t,i)=>t.type==='text'&&(
        t.relay?<RelayLink key={i} url={t.relay} text={t.text}/>:
        t.hashtag?<Hashtag key={i} tag={t.hashtag} text={t.text}/>:t.text
      ))}</span>}
  </Root>;
}
