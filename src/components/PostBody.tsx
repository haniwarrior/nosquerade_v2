import {PreviewSpan,ReceivedEmoji,emojiText} from './EmojiPreview';
import {articleTagMask} from '../article/markdown';
import {RelayLink} from './RelayLink';
import {Hashtag} from '../components/Hashtag';
import {hashtagTokens} from '../post/hashtag';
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
import {MAX_BODY_TOKENS,type BodyToken,type ProfileReference} from '../post/body';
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
function CustomEmoji({token,enabled,measuring,state,changed,preview}:{preview:boolean;token:Extract<BodyToken,{type:'emoji'}>;enabled:boolean;measuring:boolean;state?:ImageState;changed:(url:string,value:ImageState)=>void}){
  const {ref,visible}=useVisible(enabled&&!state);
  useEffect(()=>{if(visible&&!state)changed(token.url,{phase:'started'});},[visible,state,changed,token.url]);
  const Span=preview&&!measuring&&state?.phase!=='failed'?PreviewSpan:'span';
  return <Span ref={ref} className={state?.phase==='failed'?'post-emoji post-emoji--fallback':'post-emoji emoji-inline'} style={state?.phase==='failed'?undefined:{width:`${state?.width??3}em`}}>{state?.phase==='failed'?`:${token.shortcode}:`:measuring?<span className="post-emoji__image"/>:<img className="post-emoji__image" src={state?token.url:undefined} alt={`:${token.shortcode}:`} loading="lazy" decoding="async" referrerPolicy="no-referrer"
    onLoad={e=>changed(token.url,{phase:'loaded',width:Math.min(3,1.25*e.currentTarget.naturalWidth/Math.max(1,e.currentTarget.naturalHeight))})} onError={()=>changed(token.url,{phase:'failed'})}/>}</Span>;
}
export function ArticleEmoji({token,enabled}:{token:Extract<BodyToken,{type:'emoji'}>;enabled:boolean}){
 const [state,setState]=useState<ImageState>();
 return <CustomEmoji token={token} preview enabled={enabled} measuring={false} state={state} changed={(_,next)=>setState(next)}/>;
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
interface FoldLayout {head:BodyCut;tail:BodyCut;tailEnd?:BodyCut;max:number;headHeight:number;tailHeight:number}
/** One live token tree; measurement replaces it briefly, never keeps a hidden full copy. */
export const PostBody=memo(function PostBody({note,content=note.content,enabled=true,truncate=true,references=true,inline=false}:{note:Note|{kind:0;id:string;pubkey:string;tags:string[][];content:string};content?:string;enabled?:boolean;truncate?:boolean;references?:boolean;inline?:boolean}){
  const referenceUI=useContext(ReferenceContext);
  const kotatsu=useContext(KotatsuContext)&&([1,20,21,22,1068,1111].includes(note.kind));
  const sourceTokens=useMemo(()=>hashtagTokens(referenceTokens(note,content),
    note.kind===30023&&(content.includes('#')||/wss:/i.test(content))?{plain:content,mask:articleTagMask(note)}:undefined),[note,content]);
  const lines=useMemo(()=>kotatsu?kotatsuLines(sourceTokens):undefined,[kotatsu,sourceTokens]);
  const tokens=lines?.tokens??sourceTokens;
  const {names,request}=useProfileNames(enabled);
  const lookup=references?referenceUI?.lookup:undefined;
  const embedded=!!referenceUI&&references&&tokens.some(t=>t.type==='event'&&!t.linkOnly);
  // A hidden card keeps only its measured height. Its preview is never mounted
  // just to measure the parent, and visible cards retain their React keys.
  const heights=useMemo(()=>new Map<number,number>(),[tokens]);
  const mounted=useRef(new Set<number>());
  const openMedia=useContext(MediaContext);
  const root=useRef<HTMLDivElement & HTMLSpanElement>(null),measure=useRef<HTMLDivElement>(null);
  const [images,setImages]=useState<Record<string,ImageState>>({});
  const [layout,setLayout]=useState<FoldLayout>(),[expanded,setExpanded]=useState(false),[measuring,setMeasuring]=useState(()=>truncate&&typeof window!=='undefined'),[revision,setRevision]=useState(0);
  const lastHeight=useRef(0);

  // Measurement and folding may move token components. Keep their in-flight work
  // attached to the body, so these display-only changes never cancel/restart it.
  const changed=useCallback((url:string,value:ImageState)=>setImages(old=>old[url]?.phase===value.phase&&old[url]?.width===value.width?old:{...old,[url]:value}),[]);
  useLayoutEffect(()=>{if(truncate&&!expanded)setMeasuring(true);},[truncate,expanded,tokens,names,images,embedded,revision]);
  useLayoutEffect(()=>{
    if(!truncate||expanded||!measuring||!root.current||root.current.getBoundingClientRect().width<1)return;
    const element=embedded?root.current:measure.current!;
    const rect=element.getBoundingClientRect(),budget=foldBudget(rect.height,viewportHeight());
    if(!budget)setLayout(undefined);
    else {
      const head=lineCut(element,tokens,rect.top+budget.head);
      let tail=lineCut(element,tokens,rect.bottom-budget.tail,true);
      let tailEnd:BodyCut|undefined;
      // A final oversized card followed only by whitespace would leave a
      // blank tail. Take the last lines before that card, without splitting it.
      if(embedded&&bodyPieces(tokens,tail).every(p=>p.token.type==='text'&&!p.text?.trim())){
        const last=Array.from(element.querySelectorAll<HTMLElement>(':scope > .post-reference-block')).at(-1);
        if(last&&last.getBoundingClientRect().top>rect.top+budget.head+budget.tail){
          tailEnd={index:Number(last.dataset.bodyToken),offset:0};
          tail=lineCut(element,tokens,last.getBoundingClientRect().top-budget.tail,true);
        }
      }
      setLayout({head,tail,tailEnd,max:budget.max,headHeight:budget.head,tailHeight:budget.tail});
    }
    setMeasuring(false);
  },[truncate,expanded,measuring,tokens,names,images,embedded,revision]);
  useLayoutEffect(()=>{
    if(!embedded||!truncate||expanded||measuring||!root.current)return;
    const cards=root.current.querySelectorAll<HTMLElement>(':scope > .post-reference-block');
    mounted.current=new Set(Array.from(cards,card=>Number(card.dataset.bodyToken)));
    if(!cards.length||typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(entries=>{
      let dirty=false;
      for(const {target,contentRect} of entries){
        if(!target.isConnected||!contentRect.width||!contentRect.height)continue;
        const index=Number((target as HTMLElement).dataset.bodyToken);
        if(Math.abs((heights.get(index)??0)-contentRect.height)>.5){
          heights.set(index,contentRect.height);dirty=true;
        }
      }
      if(dirty)setRevision(v=>v+1);
    });
    cards.forEach(card=>observer.observe(card));
    return ()=>observer.disconnect();
  },[embedded,truncate,expanded,measuring,heights,layout]);
  useEffect(()=>{
    if(!truncate||!root.current)return;const changed=()=>setRevision(v=>v+1),endWidth=observeBodyWidth(root.current,changed),endViewport=observeViewport(changed);
    return ()=>{endWidth();endViewport();};
  },[truncate]);
  useLayoutEffect(()=>{
    if(measuring&&truncate&&!expanded)return;
    lastHeight.current=root.current?.getBoundingClientRect().height??0;
  });
  const measuringNow=truncate&&!expanded&&measuring,folded=!!layout&&!expanded&&truncate;
  const Root=inline?'span':'div';
  const received=useContext(ReceivedEmoji);
  const preview=note.kind!==0&&(note.kind!==7||received);
  const budget={remaining:MAX_BODY_TOKENS};
  // The fold algorithm measures unmodified text nodes before adding interactive spans.
  const render=(pieces:BodyPiece[],cut:BodyCut={index:0,offset:0})=>pieces.map(({token,index,text})=>{
    if(embedded&&token.type==='event'&&!token.linkOnly){
      const line=lines?.prefixes.get(index);
      const placeholder=measuringNow&&!mounted.current.has(index);
      const height=placeholder?heights.get(index):undefined;
      return <Root key={index} className="post-reference-block" data-body-token={index} style={height===undefined?undefined:{height}}>
        {height===undefined&&<>
          {line!==undefined&&<span className="kotatsu-aa" aria-hidden="true" data-aa={kotatsuVariant(note.id,line)+' '}/>}
          {placeholder?<div className="quote-card"><span className="quote-card__status">参照先を読み込んでいます…</span></div>:
            <QuotePreview reference={token.reference} lookup={lookup} enabled={enabled} compact label="参照先"/>}
        </>}
      </Root>;
    }
    return <Fragment key={index===cut.index&&cut.offset?index+'-tail':index}>{lines?.prefixes.has(index)&&(index!==cut.index||cut.offset===0)&&<><span className="kotatsu-aa" aria-hidden="true" data-aa={kotatsuVariant(note.id,lines.prefixes.get(index)!)+' '} />{token.type==='url'&&<wbr/>}</>}{token.type==='event'?<Root data-body-token={index}><ReferenceLink reference={token.reference} origin={note.id}/></Root>:<span data-body-token={index} key={index}>{token.type==='text'?token.relay?<RelayLink url={token.relay} text={text??token.text}/>:token.hashtag?<Hashtag tag={token.hashtag} text={token.text}/>:preview&&!measuringNow&&text?emojiText(text,budget):text:token.type==='profile'?<ProfileMention token={token} enabled={enabled&&!measuringNow} known={names[token.reference.pubkey]} request={request}/>:token.type==='url'?(note.kind===0?<a href={token.url} target="_blank" rel="noopener noreferrer">{token.url}</a>:token.category==='web'?<a className="post-url" href={token.url} target="_blank" rel="noopener noreferrer">{token.text}</a>:openMedia&&note.kind!==7?<button type="button" className="post-url post-url--media" aria-haspopup="dialog" onClick={event=>openMedia({author:note.pubkey,url:token.url,kind:token.category as 'image'|'video'},event.currentTarget)}>{token.text}</button>:<span className="post-url">{token.text}</span>):<CustomEmoji preview={preview} token={token} enabled={enabled&&!measuringNow} measuring={measuringNow} state={images[token.url]} changed={changed}/>}</span>}</Fragment>;
  });
  const start={index:0,offset:0},end={index:tokens.length,offset:0};
  const toggle=<button key="expand" type="button" className="post-body__toggle" aria-expanded={false} aria-label="全文を表示" onClick={()=>{setMeasuring(false);setExpanded(true);}}><strong>全文を表示</strong></button>;
  const mode=measuringNow?'measuring':folded?'collapsed':expanded&&truncate?'expanded':'full';
  if(embedded){
    // No overflow clip around a live card. ResizeObserver updates the cuts
    // when a loading placeholder becomes a resolved or expanded preview.
    const pieces=folded&&!measuringNow
      ? [...render(bodyPieces(tokens,start,layout.head)),toggle,...render(bodyPieces(tokens,layout.tail,layout.tailEnd??end),layout.tail)]
      : render(bodyPieces(tokens));
    return <Root ref={root} className="post-body" data-body-mode={mode}>{pieces}</Root>;
  }
  const style=measuringNow?{height:lastHeight.current,position:'relative'} as CSSProperties:undefined;
  return <Root ref={root} className="post-body" data-body-mode={mode} style={style}>
    {measuringNow?<div ref={measure} className="post-body__measure">{render(bodyPieces(tokens,start,end))}</div>:folded?<div className="post-body__fold" style={{'--fold-max':`${layout.max}px`,'--fold-head':`${layout.headHeight}px`,'--fold-tail':`${layout.tailHeight}px`} as CSSProperties}>
      <div className="post-body__head">{render(bodyPieces(tokens,start,layout.head))}</div>
      {toggle}
      <div className="post-body__tail">{render(bodyPieces(tokens,layout.tail,end),layout.tail)}</div>
    </div>:render(bodyPieces(tokens,start,end))}
  </Root>;
});
