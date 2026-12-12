import {useEffect,useMemo,useRef} from 'react';
import {ReactionPress} from '../reaction/press';
import type {PlaybackStatus} from '../song/player';
/** The same pointer/keyboard gesture for card and floating controls. */
export function SongControlButton({id,status,onToggle,onStop,className='song-playback__button button-neutral',onStopped}:{id:string;status:PlaybackStatus;onToggle:()=>void;onStop:()=>boolean;className?:string;onStopped?:(button:HTMLButtonElement,keyboard:boolean)=>void}){
 const callbacks=useRef({onToggle,onStop,onStopped});callbacks.current={onToggle,onStop,onStopped};
 const identity=useRef(id);identity.current=id;
 const press=useMemo(()=>new ReactionPress(()=>{if(identity.current!==id)return;if(callbacks.current.onStop())callbacks.current.onStopped?.(element.current!,false);}),[id]);
 const element=useRef<HTMLButtonElement>(null);
 useEffect(()=>{const cancel=()=>press.cancel();window.addEventListener('scroll',cancel,true);window.addEventListener('blur',cancel);return ()=>{press.cancel();window.removeEventListener('scroll',cancel,true);window.removeEventListener('blur',cancel);};},[press]);
 const label=status==='playing'?'一時停止':status==='paused'?'再開':status==='starting'?'再生を開始しています':'再生';
 return <button ref={element} className={className} type="button" aria-label={`${label}（長押しまたはShift+Enterで完全停止）`} aria-busy={status==='starting'}
  onPointerDown={e=>{e.stopPropagation();if(e.button!==0||!e.isPrimary){press.cancel();return;}press.down(e.pointerId,e.clientX,e.clientY);}}
  onPointerMove={e=>press.move(e.pointerId,e.clientX,e.clientY)} onPointerUp={()=>press.up()} onPointerCancel={()=>press.cancel()} onPointerLeave={()=>press.leave()}
  onContextMenu={e=>{e.preventDefault();e.stopPropagation();}} onKeyDown={e=>{if(e.key==='Enter'&&e.shiftKey){e.preventDefault();e.stopPropagation();if(!e.repeat&&callbacks.current.onStop())callbacks.current.onStopped?.(e.currentTarget,true);}}}
  onClick={e=>{e.stopPropagation();if(e.detail>0&&press.suppress)return;if(status!=='starting')callbacks.current.onToggle();}}>{status==='starting'?'…':<svg className="song-control__icon" data-song-icon={status==='playing'?'pause':'play'} viewBox="0 0 16 16" width="1em" height="1em" fill="currentColor" aria-hidden="true" focusable="false"><path d={status==='playing'?'M3 2h4v12H3zM9 2h4v12H9z':'M4 2l10 6-10 6z'}/></svg>}</button>;
}
