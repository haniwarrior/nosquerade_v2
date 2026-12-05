import {ProfileUser} from './ProfileUser';
import type {ProfileInfoLookup} from '../profile/query';
import '../styles/user-info.css';
import {useId,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {focusForInput,modalFocusInput} from '../detail/focus';
import {watchComposeViewport} from '../compose/viewport';
import {FollowDialog} from './FollowSwitch';
import {warningUnfollow} from '../downrating/unfollow';
import type {SwipeAction} from '../swipeMenu/context';
import type {AccountController} from '../account/controller';
import type {FollowController} from '../follow/controller';
import type {MuteUpdateController} from '../mute/update';
import type {MuteStore} from '../mute/store';
import type {RatingStorage} from '../downrating/database';
export interface RatingWarning {owner:string;target:string;action:SwipeAction;release:()=>void}
const none=()=>()=>{};
export function RatingWarningModal({warning,account,follow,mute,mutes,storage,lookup,onClose,onNotice}:{lookup?:ProfileInfoLookup;warning:RatingWarning;account:AccountController;follow?:FollowController;mute?:MuteUpdateController;mutes?:MuteStore;storage:RatingStorage;onClose:()=>void;onNotice:(s:string)=>void}){
 const {owner,target,action}=warning,dialog=useRef<HTMLDialogElement>(null),first=useRef<HTMLButtonElement>(null),unfollowButton=useRef<HTMLButtonElement>(null),id=useId(),busyRef=useRef(false),muteOwned=useRef(false),done=useRef(new Set<string>()),pendingNotice=useRef<string|undefined>(undefined),alive=useRef(true),job=useRef(new AbortController()),[busy,setBusy]=useState(false),[error,setError]=useState<string>(),[followingOperation,setFollowingOperation]=useState(false);
 const a=useSyncExternalStore(account.subscribe,account.getSnapshot),f=useSyncExternalStore(follow?.subscribe??none,follow?.getSnapshot??(()=>undefined));
 useLayoutEffect(()=>{alive.current=true;job.current=new AbortController();const el=dialog.current!,input=modalFocusInput(el,action.keyboard),y=scrollY,owns=document.body.style.position!=='fixed',original={position:document.body.style.position,top:document.body.style.top,width:document.body.style.width,overflow:document.body.style.overflow};const unblock=action.controller.protectDismiss(()=>{});if(owns){document.body.style.position='fixed';document.body.style.top=`-${y}px`;document.body.style.width='100%';document.body.style.overflow='hidden';}const stop=watchComposeViewport(el);el.setAttribute('closedby','none');el.showModal();focusForInput(first.current!,action.keyboard);return ()=>{alive.current=false;job.current.abort();if(muteOwned.current&&mute?.getSnapshot().target===target)mute.cancel();stop();input.dispose();el.close();if(owns){Object.assign(document.body.style,original);scrollTo({top:y,behavior:'instant'});}unblock();const focus=action.opener.isConnected&&action.opener.getBoundingClientRect().height>0?action.opener:document.querySelector<HTMLElement>('dialog[open] .close-control, .header-controls button');if(focus?.isConnected)focusForInput(focus,input.keyboard());};},[warning]);
 const current=()=>alive.current&&!job.current.signal.aborted&&account.getSnapshot().pubkey===owner;
 async function act(choice:'unfollow'|'mute'|'nothing'){
  if(busyRef.current||!current())return;busyRef.current=true;setBusy(true);setError(undefined);
  try{if(!done.current.has(choice)){
   if(choice==='unfollow'){if(!follow)throw Error('フォロー管理を利用できません。');setFollowingOperation(true);await warningUnfollow(follow,owner,target,job.current.signal);setFollowingOperation(false);if(!current())return;done.current.add(choice);}
   if(choice==='mute'){if(!mute||!mutes)throw Error('ミュート機能を利用できません。');if(mutes.check(target).muted!==true){muteOwned.current=true;const accepted=await mute.addPrivate(target);muteOwned.current=false;if(!accepted)throw Error(mute.getSnapshot().error??'ミュート処理を実行できませんでした。');}if(!current())return;done.current.add(choice);if(mute.getSnapshot().notice)pendingNotice.current=mute.getSnapshot().notice;}
  }if(!current())return;await storage.clear(owner,target);if(current()){if(pendingNotice.current)onNotice(pendingNotice.current);onClose();}}
  catch(e){if(current()){setFollowingOperation(false);setError(e instanceof Error?e.message:'操作に失敗しました。');}}
  finally{busyRef.current=false;if(current())setBusy(false);}
 }
 return <><dialog ref={dialog} className="compose-modal swipe-action-modal rating-warning" aria-labelledby={id} onKeyDownCapture={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();}}} onCancel={e=>{e.preventDefault();e.stopPropagation();}}>
 <header className="compose-modal__header modal-titlebar"><h2 id={id}>警告</h2></header><div className="swipe-action-modal__choices" aria-busy={busy}><p>このユーザーとは相性が悪いかもしれません</p><div className="user-info__row" data-pubkey={target}><ProfileUser reference={{pubkey:target}} lookup={lookup} priority={0} showNip05={false} readOnly/></div>{a.follow.keys.includes(target)&&<button ref={el=>{unfollowButton.current=el;if(!first.current)first.current=el;}} type="button" className="button-neutral" disabled={busy} onClick={()=>void act('unfollow')}>フォロー解除</button>}<button ref={el=>{if(!first.current)first.current=el;}} type="button" className="button-neutral" disabled={busy} onClick={()=>void act('mute')}>ミュート</button><button type="button" className="button-neutral" disabled={busy} onClick={()=>void act('nothing')}>何もしない</button>{error&&<p role="alert">{error}</p>}</div></dialog>
 {followingOperation&&follow&&f?.target===target&&['login','confirm','fetch-error','error'].includes(f.phase)&&<FollowDialog controller={follow} opener={unfollowButton.current}/>}
 </>;
}
