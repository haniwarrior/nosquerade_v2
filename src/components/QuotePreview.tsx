import {RelayText} from './RelayLink';
import {AwardPreview} from './AwardCard';
import {EmojiSetBody} from './EmojiSetBody';
import {SongCardBody} from './SongCardBody';
import {isSfxSongEvent} from '../song/data';
import {MuteGate} from '../mute/context';
import {referenceKey} from '../post/coordinate';
import {LookupError} from '../nostr/repository';
import {isUnsupportedEvent} from '../event/display';
import {EventKindBadge} from './EventKindBadge';
import {referenceMatches} from '../post/comment';
import {eventDisplaySupported} from '../event/data';
import {repostTarget} from '../post/repost';
import {repostEvidence} from '../post/repostEvidence';
import {ContentWarning} from './ContentWarning';
import {PollCardBody} from './PollCardBody';
import {validPoll} from '../poll/data';
import {mediaPostContent} from '../post/mediaPost';
import {ReactionBody} from './ReactionBody';
import {articleMarkdown} from '../article/markdown';
import {referenceLookup,unsupportedFromError,referenceFailure} from '../reference/lookup';
import {PostBody} from './PostBody';
import {useEffect,useRef,useState,useMemo,useSyncExternalStore,useCallback} from 'react';
import type {Lookup} from '../nostr/repository';
import type {DisplayReference} from '../post/coordinate';
import type {Note} from '../timeline/store';
import {localTime} from '../post/time';
const noSubscribe=()=>()=>{};
// compact retains the viewport-bound Reference lifecycle, not a different body layout.
export function QuotePreview({reference,lookup,enabled,truncate=true,label='引用元',onResolved,compact=false,known,displayReference=true,inline=false}:{inline?:boolean;displayReference?:boolean;reference:DisplayReference;lookup?:Lookup;enabled:boolean;truncate?:boolean;label?:string;onResolved?:(note:Note)=>void;compact?:boolean;known?:Note}){
  const fetch=useMemo(()=>lookup&&(displayReference?referenceLookup(lookup):lookup),[lookup,displayReference]);
  const subscribe=enabled?(fetch?.subscribe??noSubscribe):noSubscribe;
  // A modal pauses subscriptions and requests, but cached previews remain visible.
  const cacheSnapshot=useCallback(()=>fetch?.peekReference?.(reference),[fetch,reference]);
  const cached=useSyncExternalStore(subscribe,cacheSnapshot,cacheSnapshot);
  const network=useSyncExternalStore(subscribe,fetch?.networkRevision??(()=>0),fetch?.networkRevision??(()=>0));
  const available=cached??known;
  const identity=JSON.stringify([referenceKey(reference),reference.expectedKind,reference.expectedAuthor,network]);
  const element=useRef<HTMLSpanElement & HTMLDivElement>(null),finished=useRef('');
  const [state,setState]=useState<{id:string;status:'idle'|'loading'|'ready'|'error';note?:Note;message?:string}>({id:identity,status:'idle'});
  useEffect(()=>{
    if(!enabled||!fetch||finished.current===identity&&!compact||!element.current||typeof IntersectionObserver==='undefined')return;
    let alive=true,request:AbortController|undefined;
    const observer=new IntersectionObserver(entries=>{
      if(!alive||!compact&&finished.current===identity)return;
      if(!entries.some(entry=>entry.isIntersecting)){request?.abort();request=undefined;setState({id:identity,status:'idle'});if(compact)finished.current='';return;}
      if(request||available&&(eventDisplaySupported(available)||isUnsupportedEvent(available))&&referenceMatches(reference.address?reference:{...reference,purpose:'reference'},available)||finished.current===identity)return;const controller=new AbortController();request=controller;setState({id:identity,status:'loading'});
      fetch(reference,controller.signal).then(async note=>{
        if(!referenceMatches(reference.address?reference:{...reference,purpose:'reference'},note))throw new LookupError('invalid');
        if(!eventDisplaySupported(note)&&!isUnsupportedEvent(note)){const verified=await unsupportedFromError(new LookupError('unsupported',note.kind,undefined,note),reference,controller.signal);if(!verified)throw new LookupError('invalid');return verified;}
        return note;
      }).then(note=>{
        if(!alive||controller.signal.aborted)return;finished.current=identity;setState({id:identity,status:'ready',note});if(!compact)observer.disconnect();
      },async error=>{
        const note=await unsupportedFromError(error,reference,controller.signal);if(!alive||controller.signal.aborted)return;finished.current=identity;setState(note?{id:identity,status:'ready',note}:{id:identity,status:'error',message:referenceFailure(error,label)});if(!compact)observer.disconnect();
      });
    },{rootMargin:'0px',threshold:0});
    observer.observe(element.current);
    return ()=>{alive=false;observer.disconnect();request?.abort();};
  },[identity,reference.relayHint,reference.embeddedEvent,fetch,enabled,compact,available]);
  const matches=(n:Note)=>referenceMatches(reference.address?reference:{...reference,purpose:'reference'},n);
  const note=available&&(eventDisplaySupported(available)||isUnsupportedEvent(available))&&matches(available)?available:state.id===identity&&state.note&&matches(state.note)?state.note:undefined;
  useEffect(()=>{if(note&&(eventDisplaySupported(note)||isUnsupportedEvent(note)))onResolved?.(note);},[note,onResolved]);
  const Root=inline?'span':'div';
  return <Root ref={element} className={compact?"quote-card quote-card--reference":"quote-card"}>
    {note&&(eventDisplaySupported(note)||isUnsupportedEvent(note))?<MuteGate pubkey={note.pubkey}><ResolvedPreview note={note} lookup={lookup} enabled={enabled} compact={compact} truncate={truncate} inline={inline}/></MuteGate>:<span className="quote-card__status" role="status">{state.id===identity&&state.status==='error'?state.message??`${label}を取得できませんでした。`:!lookup||typeof IntersectionObserver==='undefined'?`${label}はバッジから表示できます。`:`${label}を読み込んでいます…`}</span>}
  </Root>;
}

function ResolvedPreview({note,lookup,enabled,compact,truncate,inline}:{note:Note;lookup?:Lookup;enabled:boolean;compact:boolean;truncate:boolean;inline:boolean}){
 if(note.kind===8)return <AwardPreview note={note} enabled={enabled} inline={inline}/>;
 const repost=(note.kind===6||note.kind===16)?repostTarget(note):undefined;
 return <>{isUnsupportedEvent(note)?<span className="quote-card__header quote-card__time"><time dateTime={new Date(note.created_at*1000).toISOString()}>{localTime(note.created_at)}</time><EventKindBadge note={note}/></span>:<time className="quote-card__time" dateTime={new Date(note.created_at*1000).toISOString()}>{localTime(note.created_at)}</time>}<ContentWarning note={note} inline={inline}>{isUnsupportedEvent(note)?<span className="quote-card__status">未対応のイベントです</span>:note.kind===30030?<EmojiSetBody note={note}/>:isSfxSongEvent(note)?<SongCardBody note={note} enabled={enabled} compact/>:(note.kind===6||note.kind===16)?repost?<QuotePreview reference={note.kind===6?{...repost,expectedKind:1}:repost} lookup={lookup} enabled={enabled} known={note.kind===16?repostEvidence(note):undefined} compact={compact} truncate={truncate} displayReference={false} inline={inline} label="元投稿"/>:<span>元投稿の参照が無効です。</span>:<>{note.kind===30023&&articleMarkdown(note).title&&<h3 className="article-title"><RelayText text={articleMarkdown(note).title??''}/></h3>}{note.kind===7?<ReactionBody inline={inline} note={note} enabled={enabled}/>:<PostBody inline={inline} key={note.id} note={note} references={false} truncate={truncate} content={note.kind===30023?articleMarkdown(note).plain:mediaPostContent(note)} enabled={enabled}/>}{validPoll(note)&&<PollCardBody note={note} enabled={enabled}/>}</>}</ContentWarning></>;
}
