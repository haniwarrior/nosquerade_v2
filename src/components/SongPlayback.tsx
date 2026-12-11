import {createContext,useCallback,useContext,useEffect,useMemo,useSyncExternalStore} from 'react';
import {ReactionPress} from '../reaction/press';
import {songPlayer,type PlaybackState} from '../song/player';
import type {SongScore} from '../song/data';
export const SongNoticeContext=createContext<(message:string)=>void>(()=>{});
const noSubscribe=()=>()=>{};
const inactive:PlaybackState=Object.freeze({status:'stopped',progress:0});
/** Shared card control; the player, gesture and notice can also serve a future floating control. */
export function SongPlayback({id,author,score,visible,children}:{id:string;author:string;score:SongScore;visible:boolean;children:React.ReactNode}){
 const snapshot=useCallback(()=>{const state=songPlayer.getSnapshot();return state.id===id?state:inactive;},[id]);
 const state=useSyncExternalStore(visible?songPlayer.subscribe:noSubscribe,snapshot,snapshot),notify=useContext(SongNoticeContext),own=state.id===id,status=own?state.status:'stopped';
 const stop=()=>{if(songPlayer.stopEvent(id))notify('停止しました');};
 const press=useMemo(()=>new ReactionPress(stop),[id,notify]);
 useEffect(()=>{const cancel=()=>press.cancel();window.addEventListener('scroll',cancel,true);window.addEventListener('blur',cancel);return ()=>{press.cancel();window.removeEventListener('scroll',cancel,true);window.removeEventListener('blur',cancel);};},[press]);
 const label=status==='playing'?'一時停止':status==='paused'?'再開':status==='starting'?'再生を開始しています':'再生';
 return <span className="song-playback" data-playback-state={status}>
  <span className="song-playback__row"><button className="song-playback__button button-neutral" type="button" aria-label={`${label}（長押しまたはShift+Enterで完全停止）`} aria-busy={status==='starting'}
   onPointerDown={e=>{e.stopPropagation();if(e.button!==0||!e.isPrimary){press.cancel();return;}press.down(e.pointerId,e.clientX,e.clientY);}}
   onPointerMove={e=>press.move(e.pointerId,e.clientX,e.clientY)} onPointerUp={()=>press.up()} onPointerCancel={()=>press.cancel()} onPointerLeave={()=>press.leave()}
   onContextMenu={e=>{e.preventDefault();e.stopPropagation();}} onKeyDown={e=>{if(e.key==='Enter'&&e.shiftKey){e.preventDefault();e.stopPropagation();if(!e.repeat)stop();}}}
   onClick={e=>{e.stopPropagation();if(e.detail>0&&press.suppress)return;if(status==='starting')return;void songPlayer.play(id,author,score);}}>{status==='playing'?'⏸':status==='starting'?'…':'▶'}</button><span className="song-playback__info">{children}</span></span>
  <span className="song-playback__progress" role="progressbar" aria-label="演奏の進捗" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((own?state.progress:0)*100)}><span style={{transform:`scaleX(${own?state.progress:0})`}}/></span>
  {own&&state.error&&<span className="song-card__status" role="alert">{state.error}</span>}
 </span>;
}
