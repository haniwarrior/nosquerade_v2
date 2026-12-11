import {useContext,useLayoutEffect,useSyncExternalStore} from 'react';
import {songPlayer,type PlaybackStatus} from '../song/player';
import {floatingSongSnapshot} from '../song/control';
import {SongNoticeContext} from './SongPlayback';
import {SongControlButton} from './SongControlButton';
import {focusForInput} from '../detail/focus';
import '../styles/song-floating.css';
const snapshot=()=>floatingSongSnapshot(songPlayer.getSnapshot());
export function SongFloating(){
 const state=useSyncExternalStore(songPlayer.subscribe,snapshot,snapshot),notify=useContext(SongNoticeContext);
 useLayoutEffect(()=>{if(state)document.documentElement.dataset.songFloating='true';else delete document.documentElement.dataset.songFloating;return ()=>{delete document.documentElement.dataset.songFloating;};},[state]);
 if(!state)return null;
 const [id,status]=JSON.parse(state) as [string,PlaybackStatus];
 return <SongControlButton key={id} id={id} status={status} className="song-floating" onToggle={()=>{if(songPlayer.getSnapshot().id!==id)return;if(songPlayer.getSnapshot().status==='playing')void songPlayer.pause();else if(songPlayer.getSnapshot().status==='paused')void songPlayer.resume();}}
  onStop={()=>{if(!songPlayer.stopEvent(id))return false;notify('停止しました');return true;}}
  onStopped={(button,keyboard)=>{if(!keyboard||document.activeElement!==button&&document.activeElement!==document.body)return;requestAnimationFrame(()=>{if(document.querySelector('dialog[open]'))return;const target=document.querySelector<HTMLElement>('.feed-tabs [aria-selected="true"],.compose-floating:not(:disabled),main .page-navigation button');if(target)focusForInput(target,true);else{const main=document.querySelector<HTMLElement>('main');if(main){const previous=main.getAttribute('tabindex');main.tabIndex=-1;focusForInput(main,true);main.addEventListener('blur',()=>{if(previous===null)main.removeAttribute('tabindex');else main.setAttribute('tabindex',previous);},{once:true});}}});}}/>;
}
