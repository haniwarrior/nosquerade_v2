import {lazy,Suspense,useEffect,useLayoutEffect,useRef,useState,type Dispatch,type RefObject,type SetStateAction} from 'react';
import type {ProfileInfoLookup} from '../profile/query';
import {BADGE_LIMIT,type Badge} from '../user/badges';
import type {PageTransport,UserPageState} from './UserPage';


export const BadgeDetails=lazy(()=>import('./BadgeDetails'));
const noop=()=>{};
type Props={owner:string;query:RefObject<PageTransport|undefined>;state:UserPageState;
 setState:Dispatch<SetStateAction<UserPageState>>;lookup?:ProfileInfoLookup;onAcquire?:()=>void;onRelease?:()=>void};
export type Selection={badge:Badge;opener:HTMLElement;keyboard:boolean};

export function BadgeImage({url,name}:{url?:string;name:string}){
 const [failed,setFailed]=useState(false);
 return url&&!failed?<img src={url} alt={name} decoding="async" loading="lazy" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>:
  <span className="badge-fallback" aria-label={name}>{Array.from(name)[0]}</span>;
}
export function ProfileBadges({owner,query,state,setState,lookup,onAcquire,onRelease}:Props){
 const grid=useRef<HTMLDivElement>(null),anchor=useRef<number|undefined>(undefined);
 const [columns,setColumns]=useState(0),[selection,select]=useState<Selection>();
 const expanded=!!state.badgesExpanded,capacity=columns*2;
 const page=state.badges?.owner===owner?state.badges:undefined;
 const items=page&&page.expires>Date.now()?page.items:[];
 const previous=useRef(page);previous.current=page;
 useLayoutEffect(()=>{
  const el=grid.current!;
  const measure=()=>{
   const style=getComputedStyle(el),size=parseFloat(style.getPropertyValue('--badge-size')),gap=parseFloat(style.columnGap);
   if(el.clientWidth)setColumns(Math.max(1,Math.floor((el.clientWidth+gap)/(size+gap))));
  };
  measure();const observer=new ResizeObserver(measure);observer.observe(el);
  return ()=>observer.disconnect();
 },[]);
 const target=expanded?BADGE_LIMIT:Math.min(BADGE_LIMIT,capacity+1);
 useEffect(()=>{
  if(!columns)return;
  const controller=new AbortController();
  void (async()=>{
   await Promise.resolve();
   const transport=query.current;
   if(controller.signal.aborted||!transport?.badges)return;
   const next=await transport.badges(target,controller.signal,previous.current);
   if(controller.signal.aborted||!next||next.owner!==owner||next===previous.current)return;
   const el=grid.current;
   if(el&&el.getBoundingClientRect().bottom<0)anchor.current=el.getBoundingClientRect().bottom;
   setState(old=>({...old,badges:next}));
  })().catch(noop);
  return ()=>controller.abort();
 },[columns,target,query,owner,setState]);
 useLayoutEffect(()=>{
  if(anchor.current===undefined)return;
  const delta=grid.current!.getBoundingClientRect().bottom-anchor.current;
  anchor.current=undefined;
  window.scrollBy({top:delta,behavior:'instant'});
 },[page,expanded]);
 return <>
  <div className="profile-badges" ref={grid}>
   {items.slice(0,expanded?BADGE_LIMIT:capacity).map(b=><button type="button" key={b.coordinate} title={b.name} aria-label={b.name} aria-haspopup="dialog"
    onClick={e=>select({badge:b,opener:e.currentTarget,keyboard:e.detail===0})}>
    <BadgeImage key={b.small} url={b.small} name={b.name}/>
   </button>)}
  </div>
  {capacity>0&&items.length>capacity&&<div className="badge-toggle"><button className="post-body__toggle" type="button" aria-expanded={expanded} onClick={()=>{
   if(expanded&&grid.current!.getBoundingClientRect().top<0)anchor.current=grid.current!.getBoundingClientRect().bottom;
   setState(old=>({...old,badgesExpanded:!expanded}));
  }}>{expanded?'折りたたむ':'バッジをすべて表示'}</button></div>}
  {selection&&<Suspense fallback={null}><BadgeDetails selection={selection} lookup={lookup} onAcquire={onAcquire} onRelease={onRelease} close={()=>select(undefined)}>
   <BadgeImage url={selection.badge.large} name={selection.badge.name}/>
  </BadgeDetails></Suspense>}
 </>;
}
