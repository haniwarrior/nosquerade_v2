import {articleTagMask} from '../article/markdown';
import {Hashtag} from '../components/Hashtag';
import {hashtagTokens} from '../post/hashtag';
import {coordinateOf,referenceKey} from '../post/coordinate';
import {ReferenceLink} from './ReferenceLink';
import {ReferenceContext} from '../reference/context';
import {referenceTokens} from '../post/reference';
import {QuotePreview} from './QuotePreview';
import {UserInfoContext} from '../user/context';
import {profileLabel} from '../profile/data';
import {ProfileText} from './ProfileIdentity';
import {useSyncExternalStore} from 'react';
import {createContext,Fragment,memo,useMemo,useCallback,useContext,useEffect,useLayoutEffect,useRef,useState,type CSSProperties} from 'react';
import {KotatsuContext,kotatsuLines,kotatsuVariant} from '../post/kotatsu';
import type {Note} from '../timeline/store';
import {type BodyToken,type ProfileReference} from '../post/body';
import {bodyPieces,foldBudget,lineCut,type BodyCut,type BodyPiece} from '../post/fold';
import type {ProfileLookup} from '../profile/query';
import {MediaContext} from '../media/context';
import {useVisible} from './visibility';
import {observeBodyWidth,observeViewport,viewportHeight} from './bodyObservers';
export const ProfileContext=createContext<ProfileLookup|undefined>(undefined);
interface ImageState {phase:'started'|'loaded'|'failed';width?:number}
export function ProfileMention({token,enabled,known,request}:{token:Extract<BodyToken,{type:'profile'}>;enabled:boolean;known?:{name?:string};request:(reference:ProfileReference)=>void}){
  const profile=useContext(ProfileContext),openUsers=useContext(UserInfoContext);
  const subscribe=useCallback((fn:()=>void)=>profile?.subscribe?.(token.reference.pubkey,fn)??(()=>{}),[profile,token.reference.pubkey]);
  const peek=useCallback(()=>profile?.peekInfo?.(token.reference.pubkey),[profile,token.reference.pubkey]);
  const info=useSyncExternalStore(subscribe,peek,peek),name=profileLabel(info)??known?.name;
  const {ref,visible}=useVisible(enabled);
  useEffect(()=>{if(visible&&!known)request(token.reference);},[visible,known,token.reference,request]);
  return <span ref={ref} className="post-profile"><button type="button" className="about-profile" aria-haspopup="dialog" disabled={!openUsers} onClick={e=>openUsers?.([token.reference],e.currentTarget,e.detail===0,'mention')}>{name?<>@<ProfileText text={name} emojis={info?.emojis} enabled={visible}/></>:token.fallback}</button></span>;
}
function CustomEmoji({token,enabled,measuring,state,changed}:{token:Extract<BodyToken,{type:'emoji'}>;enabled:boolean;measuring:boolean;state?:ImageState;changed:(url:string,value:ImageState)=>void}){
  const {ref,visible}=useVisible(enabled&&!state);
  useEffect(()=>{if(visible&&!state)changed(token.url,{phase:'started'});},[visible,state,changed,token.url]);
  return <span ref={ref} className={state?.phase==='failed'?'post-emoji post-emoji--fallback':'post-emoji emoji-inline'} style={state?.phase==='failed'?undefined:{width:`${state?.width??3}em`}}>{state?.phase==='failed'?`:${token.shortcode}:`:measuring?<span className="post-emoji__image"/>:<img className="post-emoji__image" src={state?token.url:undefined} alt={`:${token.shortcode}:`} loading="lazy" decoding="async" referrerPolicy="no-referrer"
    onLoad={e=>changed(token.url,{phase:'loaded',width:Math.min(3,1.25*e.currentTarget.naturalWidth/Math.max(1,e.currentTarget.naturalHeight))})} onError={()=>changed(token.url,{phase:'failed'})}/>}</span>;
}
/** Shared name lifecycle: repository queue/cache, one pending request per key, cancellation on hide. */
export function useProfileNames(enabled:boolean){
  const lookup=useContext(ProfileContext),pending=useRef(new Map<string,AbortController>());
  const [names,setNames]=useState<Record<string,{name?:string}>>({});
  const resolved=useCallback((key:string,name?:string)=>setNames(old=>old[key]?old:{...old,[key]:{name}}),[]);
  const request=useCallback((reference:ProfileReference)=>{
    if(!lookup||!enabled||pending.current.has(reference.pubkey))return;
    const controller=new AbortController();pending.current.set(reference.pubkey,controller);
    lookup(reference,controller.signal).then(name=>{if(!controller.signal.aborted)resolved(reference.pubkey,name);},()=>{if(!controller.signal.aborted)resolved(reference.pubkey);}).finally(()=>{
      if(pending.current.get(reference.pubkey)===controller)pending.current.delete(reference.pubkey);
    });
  },[lookup,enabled,resolved]);
  useEffect(()=>()=>{for(const controller of pending.current.values())controller.abort();pending.current.clear();},[lookup,enabled]);
  return {names,request};
}
interface FoldLayout {head:BodyCut;tail:BodyCut;max:number;headHeight:number;tailHeight:number}
/** One live token tree; measurement replaces it briefly, never keeps a hidden full copy. */
export const PostBody=memo(function PostBody({note,content=note.content,enabled=true,truncate=true,references=true,singleLine=false,inline=false}:{note:Note;content?:string;enabled?:boolean;truncate?:boolean;references?:boolean;singleLine?:boolean;inline?:boolean}){
  const openMedia=useContext(MediaContext),referenceUI=useContext(ReferenceContext);
  const {names,request}=useProfileNames(enabled);
  const kotatsu=useContext(KotatsuContext)&&([1,20,21,22,1068,1111].includes(note.kind));
  const sourceTokens=useMemo(()=>hashtagTokens(referenceTokens(note,content),
    note.kind===30023&&content.includes('#')?{plain:content,mask:articleTagMask(note)}:undefined),[note,content]);
  const lines=useMemo(()=>kotatsu?kotatsuLines(sourceTokens):undefined,[kotatsu,sourceTokens]);
  const tokens=lines?.tokens??sourceTokens,root=useRef<HTMLDivElement & HTMLSpanElement>(null),measure=useRef<HTMLDivElement>(null);
  const [referenceNotes,setReferenceNotes]=useState<Record<string,Note>>({});
  const resolvedReference=useCallback((event:Note,key=event.id)=>setReferenceNotes(old=>old[key]?.id===event.id?old:{...old,[key]:event}),[]);
  const hiddenReference=useCallback((id:string)=>setReferenceNotes(old=>{if(!old[id])return old;const next={...old};delete next[id];return next;}),[]);
  const [images,setImages]=useState<Record<string,ImageState>>({});
  const [layout,setLayout]=useState<FoldLayout>(),[expanded,setExpanded]=useState(false),[measuring,setMeasuring]=useState(()=>truncate&&typeof window!=='undefined'),[revision,setRevision]=useState(0);
  const lastHeight=useRef(0);

  // Measurement and folding may move token components. Keep their in-flight work
  // attached to the body, so these display-only changes never cancel/restart it.
  const changed=useCallback((url:string,value:ImageState)=>setImages(old=>old[url]?.phase===value.phase&&old[url]?.width===value.width?old:{...old,[url]:value}),[]);
  useLayoutEffect(()=>{if(truncate&&!expanded)setMeasuring(true);},[truncate,expanded,tokens,names,images,referenceNotes,revision]);
  useLayoutEffect(()=>{
    if(!truncate||expanded||!measuring||!measure.current||!root.current||root.current.getBoundingClientRect().width<1)return;
    const element=measure.current,rect=element.getBoundingClientRect(),budget=foldBudget(rect.height,viewportHeight());
    setLayout(budget?{head:lineCut(element,tokens,rect.top+budget.head),tail:lineCut(element,tokens,rect.bottom-budget.tail,true),max:budget.max,headHeight:budget.head,tailHeight:budget.tail}:undefined);
    setMeasuring(false);
  },[truncate,expanded,measuring,tokens,names,images,referenceNotes,revision]);
  useEffect(()=>{
    if(!truncate||!root.current)return;const changed=()=>setRevision(v=>v+1),endWidth=observeBodyWidth(root.current,changed),endViewport=observeViewport(changed);
    return ()=>{endWidth();endViewport();};
  },[truncate]);
  useLayoutEffect(()=>{
    if(measuring&&truncate&&!expanded)return;
    lastHeight.current=root.current?.getBoundingClientRect().height??0;
  });
  const measuringNow=truncate&&!expanded&&measuring,folded=!!layout&&!expanded&&truncate;
  const EventTag=inline?'span':'div';
  const render=(pieces:BodyPiece[],cut:BodyCut={index:0,offset:0})=>pieces.map(({token,index,text})=><Fragment key={index}>{lines?.prefixes.has(index)&&(index!==cut.index||cut.offset===0)&&<><span className="kotatsu-aa" aria-hidden="true" data-aa={kotatsuVariant(note.id,lines.prefixes.get(index)!)+' '} />{token.type==='url'&&<wbr/>}</>}{token.type==='event'?<EventTag className={references&&referenceUI&&!token.linkOnly?'post-reference-block':undefined} data-body-token={index}>{references&&referenceUI&&!token.linkOnly?<QuotePreview reference={token.reference} lookup={referenceUI.lookup} enabled={enabled&&!measuringNow} compact label="参照先" known={referenceNotes[referenceKey(token.reference)]} onResolved={coordinateOf(token.reference)?event=>resolvedReference(event,referenceKey(token.reference)):resolvedReference} onHidden={hiddenReference}/>:<ReferenceLink reference={token.reference} origin={note.id}/>}</EventTag>:<span data-body-token={index} key={index}>{token.type==='text'?token.hashtag?<Hashtag tag={token.hashtag} text={token.text}/>:text:token.type==='profile'?<ProfileMention token={token} enabled={enabled&&!measuringNow} known={names[token.reference.pubkey]} request={request}/>:token.type==='url'?(token.category==='web'?<a className="post-url" href={token.url} target="_blank" rel="noopener noreferrer">{token.text}</a>:openMedia&&note.kind!==7?<button type="button" className="post-url post-url--media" aria-haspopup="dialog" onClick={event=>openMedia({author:note.pubkey,url:token.url,kind:token.category as 'image'|'video'},event.currentTarget)}>{token.text}</button>:<span className="post-url">{token.text}</span>):<CustomEmoji token={token} enabled={enabled&&!measuringNow} measuring={measuringNow} state={images[token.url]} changed={changed}/>}</span>}</Fragment>);
  const Root=inline?'span':'div';
  const start={index:0,offset:0},end={index:tokens.length,offset:0};
  const style=measuringNow?{height:lastHeight.current,position:'relative'} as CSSProperties:undefined;
  return <Root ref={root} className={singleLine?"post-body post-body--single-line":"post-body"} data-body-mode={measuringNow?'measuring':folded?'collapsed':expanded&&truncate?'expanded':'full'} style={style}>
    {measuringNow?<div ref={measure} className="post-body__measure">{render(bodyPieces(tokens))}</div>:folded?<div className="post-body__fold" style={{'--fold-max':`${layout.max}px`,'--fold-head':`${layout.headHeight}px`,'--fold-tail':`${layout.tailHeight}px`} as CSSProperties}>
      <div className="post-body__head">{render(bodyPieces(tokens,start,layout.head))}</div>
      <button type="button" className="post-body__toggle" aria-expanded={false} aria-label="全文を表示" onClick={()=>{setMeasuring(false);setExpanded(true);}}><strong>全文を表示</strong></button>
      <div className="post-body__tail">{render(bodyPieces(tokens,layout.tail,end),layout.tail)}</div>
    </div>:render(bodyPieces(tokens))}
  </Root>;
});
