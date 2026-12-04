import {useContext,useEffect,useState,useSyncExternalStore} from 'react';
import {MuteContext} from '../mute/context';
import {ProfileUser} from './ProfileUser';
import type {ProfileInfoLookup} from '../profile/query';
const none=()=>()=>{},empty=()=>undefined;
export function UnmuteButton({target}:{target:string}){
 const context=useContext(MuteContext),update=context?.update;
 const state=useSyncExternalStore(update?.subscribe??none,update?.getSnapshot??empty,update?.getSnapshot??empty);
 const mute=useSyncExternalStore(context?.store.subscribe??none,context?.store.getSnapshot??empty,context?.store.getSnapshot??empty);
 if(!context?.viewer||mute?.owner!==context.viewer||!update||context.store.check(target).muted!==true)return null;
 const busy=!!state&&!['idle','error','saved'].includes(state.phase);
 return <button type="button" className="button-neutral mute-remove" disabled={busy} aria-busy={busy&&state?.target===target} onClick={()=>void update.remove(target)}>ミュート解除</button>;
}
/** Only explicit operation errors are surfaced, never background fetch/decryption status. */
export function UnmuteFeedback({target}:{target?:string}){
 const update=useContext(MuteContext)?.update,state=useSyncExternalStore(update?.subscribe??none,update?.getSnapshot??empty,update?.getSnapshot??empty);
 if(!state||target&&state.target!==target)return null;
 return state.error?<p className="composer__error" role="alert">{state.error}</p>:state.notice?<p className="fine-print" role="status">{state.notice}</p>:null;
}
export function MuteList({active,back,lookup}:{active:boolean;back:()=>void;lookup?:ProfileInfoLookup}){
 const context=useContext(MuteContext),state=useSyncExternalStore(context?.store.subscribe??none,context?.store.getSnapshot??empty,context?.store.getSnapshot??empty),[page,setPage]=useState(0);
 useEffect(()=>{if(active&&context?.viewer&&context.store.getSnapshot().owner===context.viewer)void context.store.refresh();},[active,context?.store,context?.viewer]);
 const keys=state?.owner===context?.viewer?state?.keys??[]:[];
 useEffect(()=>setPage(p=>Math.min(p,Math.max(0,Math.ceil(keys.length/15)-1))),[keys.length]);
 const index=Math.min(page,Math.max(0,Math.ceil(keys.length/15)-1));
 return <section hidden={!active} className="account-panel" aria-label="ミュートリスト"><div className="panel-title"><h2>ミュートリスト</h2><button type="button" onClick={back}>← 戻る</button></div>
 {keys.length===0?<p>ミュート中のユーザーはいません</p>:<><p>{keys.length}件</p><ul className="follow-list mute-list">{active&&keys.slice(index*15,(index+1)*15).map(key=><li className="user-info__row" key={key}><ProfileUser reference={{pubkey:key}} lookup={lookup} priority={1}/><UnmuteButton target={key}/></li>)}</ul>{keys.length>15&&<div className="panel-actions"><button type="button" disabled={index===0} onClick={()=>setPage(index-1)}>前へ</button><span>{index+1}/{Math.ceil(keys.length/15)}</span><button type="button" disabled={(index+1)*15>=keys.length} onClick={()=>setPage(index+1)}>次へ</button></div>}</>}
 {active&&<UnmuteFeedback/>}
 </section>;
}
