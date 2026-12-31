import {useContext,useEffect,useLayoutEffect,useMemo,useRef,useState,type ComponentProps} from 'react';
import {MuteContext} from '../mute/context';
import {SwipeMenuController} from '../swipeMenu/controller';
import {useSwipeMenuDismiss} from '../swipeMenu/dismiss';
import {PostCard} from './PostCard';
import {SwipeMenuCard} from './SwipeMenuCard';
import type {AroundQuery,Direction} from '../nostr/around';
import {AroundHistory,trimAround,visibleAround,type Position,type Entry} from '../user/aroundCache';
import type {Lookup} from '../nostr/repository';
import '../styles/around.css';

export function AroundPage({anchorId,lookup,waiting,...props}:Omit<ComponentProps<typeof AroundTimeline>,'entry'>&{
 anchorId:string;lookup:Lookup;waiting:boolean;
}){
 const {cache,id}=props;
 const [entry,setEntry]=useState(()=>{
  const saved=cache.get(id);
  return saved?.anchor.id===anchorId?saved:undefined;
 });
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
  if(entry||failed)return;
  const job=new AbortController();
  // Page lookup checks held events and the shared repository before querying by ID.
  queueMicrotask(()=>{
   if(job.signal.aborted)return;
   void lookup({id:anchorId,purpose:'page'},job.signal).then(note=>{
    if(job.signal.aborted)return;
    if(note.id!==anchorId){setFailed(true);return;}
    setEntry(cache.add(id,note));
   },()=>{if(!job.signal.aborted)setFailed(true);});
  });
  return ()=>job.abort();
 },[entry,failed,lookup,anchorId,cache,id]);
 useEffect(()=>{if(failed||entry?.state.loaded)props.startFeeds?.();},[failed,entry,props.startFeeds]);
 if(failed)return <div className="user-page__more around-more"><p role="alert">起点の投稿を取得できませんでした。</p>
  <button className="button-neutral" onClick={()=>setFailed(false)}>再試行</button></div>;
 if(!entry||waiting&&!entry.state.loaded)return <p className="empty" role="status">読み込み中…</p>;
 return <AroundTimeline {...props} entry={entry}/>;
}

function AroundTimeline({entry,id,cache,query,card,onResolved,startFeeds}:{
 startFeeds?:()=>void;
 entry:Entry;id:string;cache:AroundHistory;query:AroundQuery;
 card:Omit<ComponentProps<typeof PostCard>,'note'>;onResolved:()=>void;
}){
 const {anchor}=entry;
 const [state,setState]=useState(entry.state);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const job=useRef<AbortController|undefined>(undefined);
 const root=useRef<HTMLElement>(null);
 const menus=useMemo(()=>new SwipeMenuController(()=>()=>{}),[]);
 useSwipeMenuDismiss(menus,true,id);
 const mute=useContext(MuteContext);
 const visible=visibleAround(state.notes,key=>!mute||mute.store.display(key,card.viewer??null)==='show');
 const known=useMemo(()=>{
  const notes=new Map(state.notes.map(n=>[n.id,n]));
  return (key:string)=>notes.get(key)??card.getKnownEvent?.(key);
 },[state.notes,card.getKnownEvent]);
 const correcting=useRef(true);
 const settle=useRef(0);
 function settleLayout(){
  cancelAnimationFrame(settle.current);
  settle.current=requestAnimationFrame(()=>{settle.current=requestAnimationFrame(()=>{
   correcting.current=false;
  });});
 }
 const position=useRef(entry.position);
 const centering=useRef(!entry.position);
 const cards=()=>Array.from(root.current?.querySelectorAll<HTMLElement>('[data-around-id]')??[]);
 const edge=()=>document.querySelector('.topbar')?.getBoundingClientRect().bottom??0;
 function capture(){
  if(document.body.style.position==='fixed')return;
  const top=edge(),all=cards();
  // Cards are vertically ordered. Measure only logarithmically many boxes on scroll.
  let lo=0,hi=all.length;
  while(lo<hi){
   const mid=(lo+hi)>>>1;
   if(all[mid].getBoundingClientRect().bottom>top)hi=mid;else lo=mid+1;
  }
  const card=all[lo];
  if(card)entry.position=position.current={id:card.dataset.aroundId!,top:card.getBoundingClientRect().top};
 }
 function adjust(){
  if(!root.current||document.body.style.position==='fixed')return;
  const all=cards(),saved=position.current;
  const target=all.find(n=>n.dataset.aroundId===(centering.current?anchor.id:saved?.id))??
   all.find(n=>Number(n.dataset.time)<=anchor.created_at)??all.at(-1);
  if(!target)return;
  const r=target.getBoundingClientRect(),top=edge()+8;
  const dest=centering.current||!saved||saved.id!==target.dataset.aroundId?Math.max(top,(innerHeight+top-r.height)/2):saved.top;
  // Short histories may not have enough room to scroll the anchor into place.
  if(centering.current){
   const section=root.current,previous=parseFloat(section.style.paddingTop)||0;
   const inset=Math.max(0,dest-(scrollY+r.top-previous));
   if(Math.abs(inset-previous)>0.5){section.style.paddingTop=inset+'px';return;}
   const extra=parseFloat(section.style.marginBottom)||0;
   const missing=Math.max(0,innerHeight+scrollY+r.top-dest-document.documentElement.scrollHeight+extra);
   if(Math.abs(missing-extra)>1)section.style.marginBottom=Math.ceil(missing)+'px';
  }
  if(Math.abs(r.top-dest)>0.5){
   correcting.current=true;
   window.scrollBy({top:r.top-dest,behavior:'instant'});
   settleLayout();
  }
 }
 useLayoutEffect(()=>{
  const observer=new ResizeObserver(adjust);
  for(const node of cards())observer.observe(node);
  observer.observe(root.current!);
  adjust();settleLayout();
  return ()=>{observer.disconnect();cancelAnimationFrame(settle.current);};
 },[state,visible.length]);
 useLayoutEffect(()=>{
  cache.save(id,entry);
  const interrupt=()=>{correcting.current=false;centering.current=false;capture();};
  // A corrective scroll from the first layout must not select a different card
  // before the embedded bodies finish measuring.
  const scroll=()=>{if(correcting.current)adjust();else{centering.current=false;capture();}};
  const events=['wheel','touchstart','keydown','pointerdown'];
  events.forEach(name=>window.addEventListener(name,interrupt,{passive:true}));
  window.addEventListener('scroll',scroll,{passive:true});
  const hide=()=>job.current?.abort();
  window.addEventListener('pagehide',hide);
  return ()=>{
   hide();job.current=undefined;
   events.forEach(name=>window.removeEventListener(name,interrupt));
   window.removeEventListener('scroll',scroll);window.removeEventListener('pagehide',hide);
  };
 },[]);
 async function load(d:Direction|'initial'){
  if(job.current)return;
  if(d!=='initial'){centering.current=false;capture();}
  const controller=job.current=new AbortController();
  setBusy(true);setError('');
  try{
   const result=await query(anchor,state,d,controller.signal);
   controller.signal.throwIfAborted();
   if(!centering.current&&!position.current)capture();
   correcting.current=true;
   const bounded=trimAround(result,anchor,d);
   Object.assign(entry,bounded,{updated:Date.now()});
   cache.save(id,entry);setState(bounded.state);onResolved();
  }catch{
   if(!controller.signal.aborted)setError('取得できませんでした。再試行してください。');
  }finally{if(job.current===controller){startFeeds?.();job.current=undefined;setBusy(false);}}
 }
 useEffect(()=>{
  let active=true;
  queueMicrotask(()=>{if(active&&!entry.state.loaded)void load('initial');});
  return ()=>{active=false;};
 },[]);
 function more(d:Direction){
  const e=state[d];
  return <div className="user-page__more around-more">
   {e.warning&&<small role="status">{e.warning}</small>}
   {state.loaded&&!e.end&&<button className="button-neutral" disabled={busy} onClick={()=>void load(d)}>
    {e.pending?'この時間帯の続きを取得':d==='older'?'さらに1時間遡る':'さらに1時間進む'}
   </button>}
  </div>;
 }
 return <section className="user-page around-page" ref={root} aria-label="前後のタイムライン">
  {more('newer')}
  {error&&<p role="alert">{error}</p>}
  {!state.loaded&&!busy&&<button className="button-neutral" onClick={()=>void load('initial')}>再試行</button>}
  {busy&&<span role="status" className="around-status">読み込み中…</span>}
  {visible.map(note=><div key={note.id} data-around-id={note.id} data-time={note.created_at}>
   {note.id===anchor.id&&<small className="around-origin">起点</small>}
   <SwipeMenuCard id={note.id} note={note} fixed controller={menus}><PostCard {...card} getKnownEvent={known} note={note} articleMode={note.kind===30023||note.kind===30030||note.kind===30078?'fixed':undefined}/></SwipeMenuCard>
  </div>)}
  {more('older')}
 </section>;
}
