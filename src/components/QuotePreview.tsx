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
  const element=useRef<HTMLSpanElement & HTMLDivElement>(null),finished=useRef('');
  const [state,setState]=useState<{id:string;status:'idle'|'loading'|'ready'|'error';note?:Note}>({id:reference.id,status:'idle'});
  useEffect(()=>{
    if(!enabled||!fetch||finished.current===reference.id&&!compact||!element.current||typeof IntersectionObserver==='undefined')return;
    let alive=true,request:AbortController|undefined;
    const observer=new IntersectionObserver(entries=>{
      if(!alive||!compact&&finished.current===reference.id)return;
      if(!entries.some(entry=>entry.isIntersecting)){request?.abort();request=undefined;setState({id:reference.id,status:'idle'});if(compact){finished.current='';onHidden?.(reference.id);}return;}
      if(request||known||finished.current===reference.id)return;const controller=new AbortController();request=controller;setState({id:reference.id,status:'loading'});
      fetch(reference,controller.signal).then(note=>{
        if(!alive||controller.signal.aborted)return;finished.current=reference.id;setState({id:reference.id,status:'ready',note});if(!compact)observer.disconnect();
      },()=>{
        if(!alive||controller.signal.aborted)return;finished.current=reference.id;setState({id:reference.id,status:'error'});if(!compact)observer.disconnect();
      });
    },{rootMargin:'0px',threshold:0});
    observer.observe(element.current);
    return ()=>{alive=false;observer.disconnect();request?.abort();};
  },[reference.id,reference.relayHint,reference.embeddedEvent,fetch,enabled,compact,known,onHidden]);
  const note=known??(state.id===reference.id?state.note:undefined);
  useEffect(()=>{if(note)onResolved?.(note);},[note,onResolved]);
  const Root=inline?'span':'div';
  return <Root ref={element} className={compact?"quote-card quote-card--reference":"quote-card"}>
    {note?<><time className="quote-card__time" dateTime={new Date(note.created_at*1000).toISOString()}>{localTime(note.created_at)}</time><ContentWarning note={note} inline={inline}>{note.kind===30023&&articleMarkdown(note).title&&<h3 className="article-title">{articleMarkdown(note).title}</h3>}{note.kind===7?<ReactionBody inline={inline} note={note} enabled={enabled}/>:<PostBody inline={inline} key={note.id} note={note} references={false} singleLine={compact&&note.kind!==1068} truncate={note.kind===1068?truncate:compact?false:truncate} content={note.kind===30023?articleMarkdown(note).plain:compact&&note.kind!==1068?firstReferenceLine(mediaPostContent({...note,content:quoteDisplayContent(note)})):mediaPostContent({...note,content:quoteDisplayContent(note)})} enabled={enabled}/>}{validPoll(note)&&<PollCardBody note={note} enabled={enabled}/>}</ContentWarning></>:<span className="quote-card__status" role="status">{state.id===reference.id&&state.status==='error'?`${label}を取得できませんでした。`:!lookup||typeof IntersectionObserver==='undefined'?`${label}はバッジから表示できます。`:`${label}を読み込んでいます…`}</span>}
  </Root>;
}
