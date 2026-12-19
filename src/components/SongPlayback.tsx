import {ReferenceContext} from '../reference/context';
import {MuteContext} from '../mute/context';
import {prepareFork} from '../song/forks';
import {songDuration} from '../song/data';
import type {Note} from '../timeline/store';
import {createContext,useCallback,useContext,useSyncExternalStore} from 'react';
import {SongControlButton} from './SongControlButton';
import {songPlayer,type PlaybackState} from '../song/player';
import type {SongScore} from '../song/data';
export const SongNoticeContext=createContext<(message:string)=>void>(()=>{});
const noSubscribe=()=>()=>{};
const inactive:PlaybackState=Object.freeze({status:'stopped',progress:0});
/** Shared card control; the player, gesture and notice can also serve a future floating control. */
export function SongPlayback({note,score,visible,children}:{note:Note;score?:SongScore;visible:boolean;children:React.ReactNode}){
 const {id,pubkey:author}=note;
 const refs=useContext(ReferenceContext),mute=useContext(MuteContext);
 const play=()=>songPlayer.play(id,author,score??prepareFork(note,refs?.lookup,key=>mute?.store.display(key,mute.viewer??null)==='muted'));
 const snapshot=useCallback(()=>{const state=songPlayer.getSnapshot();return state.id===id?state:inactive;},[id]);
 const state=useSyncExternalStore(visible?songPlayer.subscribe:noSubscribe,snapshot,snapshot),notify=useContext(SongNoticeContext),own=state.id===id,status=own?state.status:'stopped';
 const active=state.fork?.score;
 return <span className="song-playback" data-playback-state={status}>
  <span className="song-playback__row"><SongControlButton id={id} status={status} onToggle={()=>{void play();}} onStop={()=>{if(!songPlayer.stopEvent(id))return false;notify('停止しました');return true;}}/><span className="song-playback__info">{children}
   {active&&<span className="song-card__meta">BPM {active.bpm} · {active.tracks.length}トラック · {songDuration(active.durationSec)} · <span className="song-card__loop">ループ{active.loop?'あり':'なし'}</span></span>}
   {state.fork?.fallback&&<span className="song-card__status" role="status">フォークを検証できないため、この曲のみ再生します</span>}
  </span></span>
  <span className="song-playback__progress" role="progressbar" aria-label="演奏の進捗" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((own?state.progress:0)*100)}><span style={{transform:`scaleX(${own?state.progress:0})`}}/></span>
  {own&&state.error&&<span className="song-card__status" role="alert">{state.error}</span>}
 </span>;
}
