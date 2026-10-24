import {useEffect,useRef,useState} from 'react';
import type {Lookup} from '../nostr/repository';
import type {EventReference} from '../post/reply';
import type {Note} from '../timeline/store';
import {quoteDisplayContent} from '../post/quote';
import {localTime} from '../post/time';
export function QuotePreview({reference,lookup,enabled,onOpen}:{reference:EventReference;lookup?:Lookup;enabled:boolean;onOpen:()=>void}){
  const element=useRef<HTMLButtonElement>(null),finished=useRef('');
  const [state,setState]=useState<{id:string;status:'idle'|'loading'|'ready'|'error';note?:Note}>({id:reference.id,status:'idle'});
  useEffect(()=>{
    if(!enabled||!lookup||finished.current===reference.id||!element.current||typeof IntersectionObserver==='undefined')return;
    let alive=true,request:AbortController|undefined;
    const observer=new IntersectionObserver(entries=>{
      if(!alive||finished.current===reference.id)return;
      if(!entries.some(entry=>entry.isIntersecting)){request?.abort();request=undefined;setState({id:reference.id,status:'idle'});return;}
      if(request)return;const controller=new AbortController();request=controller;setState({id:reference.id,status:'loading'});
      lookup(reference,controller.signal).then(note=>{
        if(!alive||controller.signal.aborted)return;finished.current=reference.id;setState({id:reference.id,status:'ready',note});observer.disconnect();
      },()=>{
        if(!alive||controller.signal.aborted)return;finished.current=reference.id;setState({id:reference.id,status:'error'});observer.disconnect();
      });
    },{rootMargin:'0px',threshold:0});
    observer.observe(element.current);
    return ()=>{alive=false;observer.disconnect();request?.abort();};
  },[reference.id,reference.relayHint,lookup,enabled]);
  const note=state.id===reference.id?state.note:undefined;
  return <button ref={element} type="button" className="quote-card" aria-label="引用元の投稿を表示" onClick={onOpen}>
    {note?<><time className="quote-card__time" dateTime={new Date(note.created_at*1000).toISOString()}>{localTime(note.created_at)}</time><span className="post-body">{quoteDisplayContent(note)}</span></>:<span className="quote-card__status" role="status">{state.id===reference.id&&state.status==='error'?'引用元を取得できませんでした。押すと詳細を確認できます。':!lookup||typeof IntersectionObserver==='undefined'?'押すと引用元の投稿を表示します。':'引用元を読み込んでいます…'}</span>}
  </button>;
}
