import {SwipeMenuCard} from './SwipeMenuCard';
import {SwipeMenuController} from '../swipeMenu/controller';
import {useSwipeMenuDismiss} from '../swipeMenu/dismiss';
import {UnmuteButton,UnmuteFeedback} from './MuteList';
import {useMuteDisplay} from '../mute/context';
import {LightningAddress} from './LightningAddress';
import {FollowSwitch} from './FollowSwitch';
import type {FollowController} from '../follow/controller';
import {ProfileBadges} from './ProfileBadges';
import {About} from './About';
import {readUserPage,saveUserPage,mergeUserPosts,verifiedUserPosts,type UserPageState} from '../user/pageCache';
import type {ProfileInfoLookup} from '../profile/query';
export type {UserPageState} from '../user/pageCache';
import {useEffect,useMemo,useRef,useState,type ComponentProps} from 'react';
import {UserPageQuery} from '../user/pageQuery';
import {ProfileIdentity} from './ProfileIdentity';
import {UserAvatar} from './ProfileUser';
import {PostCard} from './PostCard';
import {bodyUrlOccurrences} from '../post/body';
import type {ProfileInfo} from '../profile/data';
import type {Note} from '../timeline/store';
export {About} from './About';
export type PageTransport=Pick<UserPageQuery,'info'|'posts'|'dispose'> & Partial<Pick<UserPageQuery,'profile'|'badges'>>;
export type PageTransportFactory=(key:string)=>PageTransport;
const defaultTransport:PageTransportFactory=key=>new UserPageQuery(key);
export function UserPage({resolvedQuery,pubkey,cache,card,createQuery=defaultTransport,profileLookup,seed=[],followController,onAcquire,onRelease,onEdit}:{resolvedQuery?:PageTransport;onEdit?:()=>void;pubkey:string;followController?:FollowController;onAcquire?:()=>void;onRelease?:()=>void;profileLookup?:ProfileInfoLookup;seed?:readonly Note[];createQuery?:PageTransportFactory;cache:Map<string,UserPageState>;card:Omit<ComponentProps<typeof PostCard>,'note'>}){
 const menus=useMemo(()=>new SwipeMenuController(()=>()=>{}),[]);
 useSwipeMenuDismiss(menus,true,JSON.stringify([pubkey,card.viewer]));
 const muteDisplay=useMuteDisplay(pubkey);
 const [state,setState]=useState<UserPageState>(()=>readUserPage(cache,pubkey)??{notes:[],until:Math.floor(Date.now()/1000),more:true,loaded:false});
 const [info,setInfo]=useState<ProfileInfo|undefined>(()=>profileLookup?.peek?.(pubkey)??(!profileLookup?state.info:undefined));
 const latest=useRef(state);latest.current=state;
 const [busy,setBusy]=useState(false),[error,setError]=useState<string>(),query=useRef<PageTransport|undefined>(undefined),job=useRef<AbortController|undefined>(undefined);
 useEffect(()=>{
  const q=resolvedQuery??createQuery(pubkey);query.current=q;let profileJob=new AbortController();
  let revision=profileLookup?.revision?.();
  function refresh(){profileJob.abort();profileJob=new AbortController();const signal=profileJob.signal;
   if(profileLookup)void profileLookup({pubkey},signal,{refresh:true,priority:0,fetch:q.profile?(_r,s)=>q.profile!(s):undefined}).then(value=>{if(!signal.aborted&&!profileLookup.peek)setInfo(value);},()=>{});
   else void q.info(signal).then(value=>{if(!signal.aborted)setInfo(old=>value??old);},()=>{});
  }
  const update=()=>{setInfo(profileLookup?.peek?.(pubkey));const next=profileLookup?.revision?.();if(next!==revision){revision=next;refresh();}};
  const off=profileLookup?.subscribe?.(pubkey,update);if(profileLookup)update();if(!resolvedQuery)refresh();
  if(!state.loaded)void load(q);
  return ()=>{profileJob.abort();job.current?.abort();off?.();if(!resolvedQuery)q.dispose();query.current=undefined;};
 },[pubkey,profileLookup,createQuery,resolvedQuery]);
 useEffect(()=>{if(latest.current.loaded)return;const controller=new AbortController();void verifiedUserPosts(pubkey,seed,controller.signal).then(notes=>{if(!controller.signal.aborted&&notes.length)setState(previous=>({...previous,notes:mergeUserPosts(pubkey,previous.notes,notes)}));});return ()=>controller.abort();},[pubkey,seed]);
 useEffect(()=>{saveUserPage(cache,pubkey,state);},[cache,pubkey,state]);
 async function load(q=query.current){if(!q||job.current&&!job.current.signal.aborted)return;const controller=new AbortController();job.current=controller;setBusy(true);setError(undefined);
  const before=latest.current;
  try{const page=await q.posts(before.until,new Set(before.loaded?before.notes.map(n=>n.id):[]),controller.signal);if(controller.signal.aborted)return;
   const notes=await verifiedUserPosts(pubkey,page.notes,controller.signal);if(controller.signal.aborted)return;
   setState(previous=>({...previous,loaded:true,warning:page.warning,notes:mergeUserPosts(pubkey,previous.notes,notes),until:page.nextUntil??page.notes.at(-1)?.created_at??previous.until,more:page.more}));
  }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'取得できませんでした。');}finally{if(!controller.signal.aborted){job.current=undefined;setBusy(false);}}
 }
 return <section className="user-page" aria-label="ユーザーページ"><div className="post-card user-page__profile"><div className="user-info__row"><UserAvatar picture={info?.picture}/><ProfileIdentity pubkey={pubkey} info={info} priority={0}/><>{card.viewer===pubkey&&onEdit?<button className="user-page__edit" aria-label="プロフィールを編集" onClick={onEdit}>⚙️</button>:<FollowSwitch target={pubkey} controller={followController} lookup={profileLookup} onAcquire={onAcquire} onRelease={onRelease}/>}</></div>
 {muteDisplay==='muted'&&<div className="mute-summary" data-muted-user><span className="fine-print">ミュート中</span><UnmuteButton target={pubkey}/></div>}
 <UnmuteFeedback target={pubkey}/>
 <LightningAddress value={info?.lud16}/>
 {info?.about&&<About text={info.about} emojis={info.emojis} lookup={profileLookup}/>}
 <ProfileBadges owner={pubkey} query={query} state={state} setState={setState} lookup={profileLookup} onAcquire={onAcquire} onRelease={onRelease}/>
 </div>
 {muteDisplay==='show'&&state.notes.map(note=><SwipeMenuCard key={note.id} id={note.id} note={note} controller={menus}><PostCard {...card} note={note}/></SwipeMenuCard>)}
 
 {error&&<p role="alert">{error}</p>}<div className="user-page__more">{busy?<p role="status">読み込み中…</p>:state.more?<button onClick={()=>void load()}>{error?'再試行':'さらに読み込む'}</button>:muteDisplay==='show'&&state.notes.length===0?<p>投稿はありません。</p>:null}</div>
 </section>;
}
