import {AwardCard,useAwardLabel} from './AwardCard';
import {EmojiSetBody} from './EmojiSetBody';
import {reactionDisplayTarget} from './ReactionAction';
import {SongCardBody} from './SongCardBody';
import {isSfxSongEvent} from '../song/data';
import {MuteGate,MutedPlaceholder,useMuteDisplay,useMuteActive} from '../mute/context';
import type {ComponentProps} from 'react';
import type {DisplayReference} from '../post/coordinate';
import {isUnsupportedEvent} from '../event/display';
import {eventDisplaySupported} from '../event/data';
import {EventKindBadge} from './EventKindBadge';
import {ContentWarning} from './ContentWarning';
import {PollCardBody} from './PollCardBody';
import {mediaPostKind,mediaPostContent} from '../post/mediaPost';
import {verifiedEvent} from '../nostr/validation';
import {articleReferences} from '../article/references';
import {lazy,Suspense,Component,type ReactNode} from 'react';
import {articleMarkdown} from '../article/markdown';
import type {ArticleMode} from '../article/data';
import {repostEvidence} from '../post/repostEvidence';
import {ReferenceContext} from '../reference/context';
import {referencePresentation} from '../post/reference';
import {zapTarget} from '../zap/data';
import {watchAuthor} from '../profile/visible';
import type {ProfileInfoLookup} from '../profile/query';
import {ClientAttribution} from './ClientAttribution';
import {PostBody} from './PostBody';
import {UserInfoContext} from '../user/context';
import {mentionReferences} from '../post/mention';
import {PostFooter} from './PostFooter';
import { memo, useContext, useCallback, useState, useRef, useEffect, type Ref } from 'react';
import type { Note } from '../timeline/store';
import type { EventReference } from '../post/reply';
import { postPresentation, type PostDisplayState } from '../post/presentation';
import {localTime} from '../post/time';
import {quotePresentation} from '../post/quote';
import type {Lookup} from '../nostr/repository';
import {repostTarget} from '../post/repost';
import {ReactionBody} from './ReactionBody';
import {reactionReference,reactionEventReference,type KnownEvent} from '../post/reaction';
import {QuotePreview} from './QuotePreview';
const ArticleBody=lazy(()=>import('../article/ArticleBody'));
class ArticleFallback extends Component<{children:ReactNode;fallback:ReactNode},{failed:boolean}>{state={failed:false};static getDerivedStateFromError(){return {failed:true};}render(){return this.state.failed?this.props.fallback:this.props.children;}}
const VisiblePostCard = memo(function PostCard({ note, articleMode, profileLookup,prefetchAuthor=false,onReply, onQuote, onRepost, onReaction, getQuote, quoteEnabled=true, truncate=true, detail=false, reactionDetail=false, bodyRef, onBodyScroll, viewer, getKnownEvent, displayState }: {
  note: Note;articleMode?:ArticleMode;profileLookup?:ProfileInfoLookup;prefetchAuthor?:boolean;onReaction?:(reference:EventReference,origin:string,opener?:HTMLElement)=>void;viewer?:string;getKnownEvent?:KnownEvent; detail?:boolean;reactionDetail?:boolean;bodyRef?:Ref<HTMLDivElement>;onBodyScroll?:()=>void;truncate?:boolean; onRepost?:(reference:EventReference,origin:string,opener?:HTMLElement)=>void; getQuote?:Lookup;quoteEnabled?:boolean;onQuote?:(reference:DisplayReference,origin:string,opener?:HTMLElement)=>void;onReply?: (reference: EventReference, origin:string,opener?:HTMLElement)=>void; displayState?:PostDisplayState;
}) {
  const award=useAwardLabel();
  const song=isSfxSongEvent(note),unsupported=isUnsupportedEvent(note),unknown=!eventDisplaySupported(note);
  const authorElement=useRef<HTMLElement>(null);
  useEffect(()=>{if(!song&&prefetchAuthor&&!detail&&profileLookup&&authorElement.current)return watchAuthor(authorElement.current,note.pubkey,profileLookup);},[song,prefetchAuthor,detail,profileLookup,note.pubkey]);
  const openUsers=useContext(UserInfoContext),referenceUI=useContext(ReferenceContext);
  const article=note.kind===30023?articleReferences(note):undefined;
  const references=article?.references??(note.kind===1||note.kind===1111||mediaPostKind(note.kind)?referencePresentation(note).references:[]);
  const mentions=article?.mentions??mentionReferences(note);
  const date = new Date(note.created_at * 1000);
  const [reference,setReference]=useState<Note|undefined>(()=>repostEvidence(note));
  const resolved=useCallback((event:Note)=>{void verifiedEvent(event).then(valid=>{if(valid)setReference(event);});},[]);
  const quote=unknown||song||note.kind===8||note.kind===30030?{content:note.content}:quotePresentation(note);
  const repost=repostTarget(note);
  const presentation=postPresentation(unknown||song||note.kind===30030?{...note,content:'',tags:[]}:note,viewer,reference,getKnownEvent,{quote:quote.target,repost});
  const reaction=detail||reactionDetail?reactionEventReference(note,getKnownEvent):reactionReference(note,viewer,getKnownEvent);
  const innerDisplay=useMuteDisplay(reference?.pubkey),muteActive=useMuteActive();
  const state=displayState ?? presentation.state;
  const articleFallback=<div className="post-body">{note.kind===30023?articleMarkdown(note).plain:note.content}</div>;
  const body=unknown?<p role="status">{unsupported?'未対応のイベントです':'イベントを表示できませんでした。'}</p>:<>
    {note.kind===8?<AwardCard bind={award.bind} note={note} large={!truncate} enabled={quoteEnabled}/>:note.kind===30030?<EmojiSetBody note={note}/>:song?<SongCardBody note={note} enabled={quoteEnabled}/>:note.kind===30023?<ArticleFallback key={note.id} fallback={articleFallback}><Suspense fallback={articleFallback}><ArticleBody note={note} enabled={quoteEnabled}/></Suspense></ArticleFallback>:note.kind===7?<ReactionBody note={note} enabled={quoteEnabled}/>:note.kind!==6&&note.kind!==16&&<PostBody key={note.id} note={note} truncate={truncate} content={quote.target&&onQuote?quote.content:mediaPostContent(note)} enabled={quoteEnabled}/>}
    {note.kind===1068&&<PollCardBody note={note} viewer={viewer} enabled={quoteEnabled}/>}
    {(note.kind===6||note.kind===16)&&(repost?<QuotePreview displayReference={false} known={note.kind===16?repostEvidence(note):undefined} reference={repost} lookup={getQuote} onResolved={resolved} enabled={quoteEnabled} truncate={truncate} label="元投稿"/>:<div className="quote-card"><span className="quote-card__status">元投稿の参照が無効です。</span></div>)}
    {quote.target&&onQuote&&<QuotePreview reference={quote.target} lookup={getQuote} onResolved={resolved} enabled={quoteEnabled} truncate={truncate}/>}
    {note.kind!==7&&<ClientAttribution note={note} enabled={quoteEnabled}/> }
  </>;
  return <article ref={authorElement} className={detail?"post-card post-card--detail":"post-card"} data-event-id={note.id} data-reaction-target={reactionDisplayTarget(note)?.id}>
    <div className="post-top" data-state={state.header}>
      <time dateTime={date.toISOString()} title={date.toISOString()}>{localTime(note.created_at)}</time>
      <span className="post-badges">{note.kind===8&&award.label}{unsupported&&<EventKindBadge note={note}/>} {note.kind===7&&<button type="button" className="reaction-badge" aria-label="リアクション対象の投稿を表示" disabled={!reaction||!onReaction} onClick={event=>reaction&&onReaction?.(reaction,note.id,event.currentTarget)}>♡ Reaction</button>}{(note.kind===6||note.kind===16)&&<button type="button" className="repost-badge" aria-label="リポスト元の投稿を表示" disabled={!repost||!onRepost} onClick={event=>repost&&onRepost?.(repost,note.id,event.currentTarget)}>⇄ Repost</button>}{presentation.reply && onReply && <button className="reply-badge" aria-label="返信先の投稿を表示"
        onClick={event=>onReply(presentation.reply!,note.id,event.currentTarget)}>↩︎ Reply</button>}
      {quote.target&&onQuote&&<button className="quote-badge" aria-label="引用元の投稿を表示" onClick={event=>onQuote(quote.target!,note.id,event.currentTarget)}>“ ” Quote</button>}{(article?mentions.length>0:presentation.mention)&&<button type="button" className="mention-badge" aria-haspopup="dialog" disabled={!openUsers} onClick={event=>openUsers?.(mentions,event.currentTarget,event.detail===0,'mention')}>@ Mention</button>}{references.length>0&&<button type="button" className="reference-badge" aria-haspopup="dialog" disabled={!referenceUI} onClick={e=>referenceUI?.open(references,note.id,e.currentTarget)}>📎 Reference</button>}</span>
    </div>
    {detail?<div ref={bodyRef} className="post-card__content" onScroll={onBodyScroll}><ContentWarning note={note}>{body}</ContentWarning></div>:<ContentWarning note={note}>{body}</ContentWarning>}
    <PostFooter pubkey={note.pubkey} actionAuthor={(note.kind===6||note.kind===16)?reference?.pubkey:note.pubkey} authorOnly={unknown||(muteActive&&(note.kind===6||note.kind===16)&&(!reference||innerDisplay!=='show'))} articleMode={articleMode} note={note} zapTarget={zapTarget(note,reference)} zapEnabled={quoteEnabled}/>
  </article>;
});

export const PostCard=memo(function PostCard(props:ComponentProps<typeof VisiblePostCard>){return <MuteGate pubkey={props.note.pubkey} fallback={<article className={props.detail?'post-card post-card--detail':'post-card'} data-event-id={props.note.id}><MutedPlaceholder/></article>}><VisiblePostCard {...props}/></MuteGate>;});
