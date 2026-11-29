import {referenceMatches} from '../post/comment';
import {eventPageKind} from '../event/data';
import {LookupError} from '../nostr/repository';
import {repostTarget} from '../post/repost';
import {repostEvidence} from '../post/repostEvidence';
import {ContentWarning} from './ContentWarning';
import {PollCardBody} from './PollCardBody';
import {validPoll} from '../poll/data';
import {mediaPostContent} from '../post/mediaPost';
import {ReactionBody} from './ReactionBody';
import {articleMarkdown} from '../article/markdown';
import {referenceLookup} from '../reference/lookup';
import {firstReferenceLine} from '../post/reference';
import {PostBody} from './PostBody';
import {useEffect,useRef,useState,useMemo} from 'react';
import type {Lookup} from '../nostr/repository';
import type {EventReference} from '../post/reply';
import type {Note} from '../timeline/store';
import {quoteDisplayContent} from '../post/quote';
import {localTime} from '../post/time';
export function QuotePreview({reference,lookup,enabled,truncate=true,label='引用元',onResolved,compact=false,known,onHidden,displayReference=true,inline=false}:{inline?:boolean;displayReference?:boolean;reference:EventReference;lookup?:Lookup;enabled:boolean;truncate?:boolean;label?:string;onResolved?:(note:Note)=>void;compact?:boolean;known?:Note;onHidden?:(id:string)=>void}){
  const fetch=useMemo(()=>lookup&&(displayReference?referenceLookup(lookup):lookup),[lookup,displayReference]);
  const identity=JSON.stringify([reference.id,reference.expectedKind,reference.expectedAuthor]);
  const element=useRef<HTMLSpanElement & HTMLDivElement>(null),finished=useRef('');
  const [state,setState]=useState<{id:string;status:'idle'|'loading'|'ready'|'error';note?:Note;message?:string}>({id:identity,status:'idle'});
  useEffect(()=>{
    if(!enabled||!fetch||finished.current===identity&&!compact||!element.current||typeof IntersectionObserver==='undefined')return;
    let alive=true,request:AbortController|undefined;
    const observer=new IntersectionObserver(entries=>{
      if(!alive||!compact&&finished.current===identity)return;
      if(!entries.some(entry=>entry.isIntersecting)){request?.abort();request=undefined;setState({id:identity,status:'idle'});if(compact){finished.current='';onHidden?.(reference.id);}return;}
      if(request||known&&referenceMatches(reference.address?reference:{...reference,purpose:'reference'},known)||finished.current===identity)return;const controller=new AbortController();request=controller;setState({id:identity,status:'loading'});
      fetch(reference,controller.signal).then(note=>{
        if(!alive||controller.signal.aborted)return;finished.current=identity;setState({id:identity,status:'ready',note});if(!compact)observer.disconnect();
      },error=>{
        if(!alive||controller.signal.aborted)return;finished.current=identity;setState({id:identity,status:'error',message:error instanceof LookupError&&error.code==='unsupported'?'未対応のイベントです。':undefined});if(!compact)observer.disconnect();
      });
    },{rootMargin:'0px',threshold:0});
    observer.observe(element.current);
    return ()=>{alive=false;observer.disconnect();request?.abort();};
  },[identity,reference.relayHint,reference.embeddedEvent,fetch,enabled,compact,known,onHidden]);
  const matches=(n:Note)=>referenceMatches(reference.address?reference:{...reference,purpose:'reference'},n);
  const note=known&&matches(known)?known:state.id===identity&&state.note&&matches(state.note)?state.note:undefined;
  useEffect(()=>{if(note&&eventPageKind(note.kind))onResolved?.(note);},[note,onResolved]);
  const repost=note&&(note.kind===6||note.kind===16)?repostTarget(note):undefined;
  const Root=inline?'span':'div';
  return <Root ref={element} className={compact?"quote-card quote-card--reference":"quote-card"}>
    {note&&eventPageKind(note.kind)?<><time className="quote-card__time" dateTime={new Date(note.created_at*1000).toISOString()}>{localTime(note.created_at)}</time><ContentWarning note={note} inline={inline}>{(note.kind===6||note.kind===16)?repost?<QuotePreview reference={note.kind===6?{...repost,expectedKind:1}:repost} lookup={lookup} enabled={enabled} known={note.kind===16?repostEvidence(note):undefined} compact={compact} truncate={truncate} displayReference={false} inline={inline} label="元投稿"/>:<span>元投稿の参照が無効です。</span>:<>{note.kind===30023&&articleMarkdown(note).title&&<h3 className="article-title">{articleMarkdown(note).title}</h3>}{note.kind===7?<ReactionBody inline={inline} note={note} enabled={enabled}/>:<PostBody inline={inline} key={note.id} note={note} references={false} singleLine={compact&&note.kind!==1068} truncate={note.kind===1068?truncate:compact?false:truncate} content={note.kind===30023?articleMarkdown(note).plain:compact&&note.kind!==1068?firstReferenceLine(mediaPostContent({...note,content:quoteDisplayContent(note)})):mediaPostContent({...note,content:quoteDisplayContent(note)})} enabled={enabled}/>}{validPoll(note)&&<PollCardBody note={note} enabled={enabled}/>}</>}</ContentWarning></>:<span className="quote-card__status" role="status">{note&&!eventPageKind(note.kind)?'未対応のイベントです。':state.id===identity&&state.status==='error'?state.message??`${label}を取得できませんでした。`:!lookup||typeof IntersectionObserver==='undefined'?`${label}はバッジから表示できます。`:`${label}を読み込んでいます…`}</span>}
  </Root>;
}
