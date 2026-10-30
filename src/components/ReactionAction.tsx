import {useContext,useEffect,useRef,useSyncExternalStore} from 'react';
import {RepostContext} from '../compose/repostContext';
import {EmojiPickerContext} from '../reaction/context';
import {ReactionPress} from '../reaction/press';
import {reactionContent} from '../post/reaction';
import {repostTarget} from '../post/repost';
import type {Note} from '../timeline/store';
const noSubscribe=()=>()=>{},noValue=()=>undefined;
export function ReactionAction({note}:{note:Note}){
 const action=useContext(RepostContext),picker=useContext(EmojiPickerContext),button=useRef<HTMLButtonElement>(null);
 const target=note.kind===1?note.id:repostTarget(note)?.id;
 const get=()=>target?action?.controller.ownReactions.latest(target):undefined;
 const reaction=useSyncExternalStore(action?.controller.ownReactions.subscribe??noSubscribe,get,noValue);
 const snap=()=>{const s=action?.controller.getSnapshot();return s?JSON.stringify([s.owner,s.busy,s.writeReady,!!s.uploading,s.defaultReaction,s.reacting===note.id,s.reactionAccepted,s.reactionOrigin===note.id?s.reactionError:undefined]):'';};
 useSyncExternalStore(action?.controller.subscribe??noSubscribe,snap,snap);const state=action?.controller.getSnapshot();
 const run=(emoji:string)=>{if(action){action.before();void action.controller.react(note,emoji,action.lookup);}};
 const open=()=>{if(button.current&&!button.current.disabled)picker?.(button.current,run);};
 const latest=useRef(open);latest.current=open;const press=useRef(new ReactionPress(()=>latest.current())).current;
 useEffect(()=>()=>press.cancel(),[press,state?.owner]);
 if(!action)return <span className="post-action" data-post-action="like" role="img" aria-label="Like（未実装）">♡</span>;
 return <><button ref={button} type="button" className="post-action reaction-action" data-post-action="like" data-reacted={!!reaction} aria-label={reaction?`リアクションを変更：${reactionContent(reaction.content)}`:'リアクションする'} aria-description="クリックでデフォルト、長押しまたはShift+Enterで絵文字を選択" disabled={!target||!!state?.busy||!!state?.uploading||state?.writeReady===false} aria-busy={state?.reacting===note.id}
 onPointerDown={e=>{if(e.button===0&&e.isPrimary)press.down(e.pointerId,e.clientX,e.clientY);}} onPointerMove={e=>{const r=e.currentTarget.getBoundingClientRect();press.move(e.pointerId,e.clientX,e.clientY,e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom);}} onPointerLeave={()=>press.cancel()} onPointerCancel={()=>press.cancel()} onPointerUp={()=>press.up()} onContextMenu={e=>e.preventDefault()} onKeyDown={e=>{if(e.key==='Enter'&&e.shiftKey||e.key==='ContextMenu'){e.preventDefault();press.cancel();open();}}}
 onClick={e=>{if(e.detail!==0&&press.suppress)return;run(state!.defaultReaction);}}>{state?.reacting===note.id&&!state?.reactionAccepted?'…':reaction?reactionContent(reaction.content):'♡'}</button></>;
}
