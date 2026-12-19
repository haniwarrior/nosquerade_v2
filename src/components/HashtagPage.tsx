import {useContext,useEffect,useLayoutEffect,useMemo,useRef,useState,type ComponentProps} from 'react';
import {MuteContext} from '../mute/context';
import {SwipeMenuController} from '../swipeMenu/controller';
import {useSwipeMenuDismiss} from '../swipeMenu/dismiss';
import {orderPosts,type TagQuery} from '../user/pageQuery';
import {readUserPage,saveUserPage,USER_CACHE_NOTES,USER_CACHE_BYTES,type UserPageState} from '../user/pageCache';
import {PostCard} from './PostCard';
import {SwipeMenuCard} from './SwipeMenuCard';

export function HashtagPage({tag,cache,query,card,onResolved}:{
 tag:string;cache:Map<string,UserPageState>;query:TagQuery;
 card:Omit<ComponentProps<typeof PostCard>,'note'>;onResolved:()=>void;
}){
 const key='#'+tag;
 const [state,setState]=useState<UserPageState>(()=>readUserPage(cache,key)??{
  notes:[],until:Math.floor(Date.now()/1000)+600,more:true,loaded:false
 });
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 const job=useRef<AbortController|undefined>(undefined);
 const menus=useMemo(()=>new SwipeMenuController(()=>()=>{}),[]);
 useSwipeMenuDismiss(menus,true,key);
 const mute=useContext(MuteContext);
 const known=useMemo(()=>{
  const byId=new Map(state.notes.map(n=>[n.id,n]));
  return (id:string)=>byId.get(id)??card.getKnownEvent?.(id);
 },[state.notes,card.getKnownEvent]);
 const visible=state.notes.filter(note=>mute?.store.display(note.pubkey,card.viewer??null)!=='muted');
 async function load(){
  if(job.current)return;
  const controller=new AbortController();job.current=controller;
  setBusy(true);setError('');
  try{
   const page=await query(tag,state.until,new Set(state.notes.map(n=>n.id)),controller.signal);
   if(controller.signal.aborted)return;
   const notes=[...state.notes,...page.notes].sort(orderPosts);
   const encoder=new TextEncoder();
   let bytes=encoder.encode(JSON.stringify(notes)).length;
   const capped=notes.length>=USER_CACHE_NOTES||bytes>=USER_CACHE_BYTES;
   while(notes.length&&(notes.length>USER_CACHE_NOTES||bytes>USER_CACHE_BYTES)){
    bytes-=encoder.encode(JSON.stringify(notes.pop())).length+1;
   }
   const next={notes,loaded:true,until:page.nextUntil??state.until,more:page.more,warning:page.warning};
   if(capped){
    next.more=false;next.warning='表示上限に達しました。';
   }
   setState(next);saveUserPage(cache,key,next);onResolved();
  }catch(e){
   if(!controller.signal.aborted)setError(e instanceof Error?e.message:'投稿を取得できませんでした。');
  }finally{
   if(job.current===controller){job.current=undefined;setBusy(false);}
  }
 }
 useLayoutEffect(()=>()=>{
  job.current?.abort();job.current=undefined;
 },[]);
 useEffect(()=>{
  if(!state.loaded)void load();
  const hide=()=>{job.current?.abort();};
  const show=(e:PageTransitionEvent)=>{if(e.persisted&&!state.loaded)void load();};
  window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show);
  return ()=>{window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show);};
 },[state.loaded]);
 return <section className="user-page" aria-label="ハッシュタグ">
  <h2 className="post-card hashtag-title">{key}</h2>
  {visible.map(note=><SwipeMenuCard key={note.id} id={note.id} note={note} controller={menus}><PostCard {...card} getKnownEvent={known} note={note}/></SwipeMenuCard>)}
  {(error||state.warning)&&<p role="alert">{error||state.warning}</p>}
  <div className="user-page__more">{busy?<p role="status">読み込み中…</p>:state.more?
   <button className="button-neutral" onClick={()=>void load()}>{error||state.warning?'再試行':'さらに読み込む'}</button>:
   !visible.length&&!state.warning?<p>投稿はありません。</p>:null}</div>
 </section>;
}
