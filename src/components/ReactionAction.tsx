import {addressTarget,targetKind} from '../post/addressTarget';
import {MuteContext} from '../mute/context';
import {PostBody} from './PostBody';
import {repostEvidence} from '../post/repostEvidence';
import {reactionCustomChoices,type ReactionSelection} from '../reaction/events';
import {useContext,useEffect,useRef,useSyncExternalStore} from 'react';
import {RepostContext} from '../compose/repostContext';
import {EmojiPickerContext} from '../reaction/context';
import {ReactionPress} from '../reaction/press';
import {reactionContent} from '../post/reaction';
import {repostTarget} from '../post/repost';
import type {Note} from '../timeline/store';
const noSubscribe=()=>()=>{},noValue=()=>undefined;
/** Display uses the same original kind/id as reaction submission, never the wrapper kind. */
export function reactionDisplayTarget(note:Note):{id:string;kind:1|7|8|1068|1111|30023|30030|30078}|undefined{
 const reference=repostTarget(note),kind=reference?(reference.expectedKind??1):note.kind,id=reference?.id??note.id;
 return ([1,7,8,1068,1111].includes(kind)||targetKind(kind)&&addressTarget(repostEvidence(note)??note))?{id,kind:kind as 1|7|8|1068|1111|30023|30030|30078}:undefined;
}
export function ReactionAction({note,targetAuthor}:{note:Note;targetAuthor?:string}){
 const mute=useContext(MuteContext);const canRun=()=>!mute||mute.store.display(targetAuthor??note.pubkey,mute.viewer??null)==='show';
 const action=useContext(RepostContext),picker=useContext(EmojiPickerContext),button=useRef<HTMLButtonElement>(null);
 const displayTarget=reactionDisplayTarget(note),target=displayTarget?.id,targetKind=displayTarget?.kind;
 const get=()=>target?action?.controller.ownReactions.latest(target,targetKind,targetKind===30023?repostEvidence(note)??note:undefined):undefined;
 const reaction=useSyncExternalStore(action?.controller.ownReactions.subscribe??noSubscribe,get,noValue);
 const snap=()=>{const s=action?.controller.getSnapshot();return s?JSON.stringify([s.owner,s.busy,s.writeReady,!!s.uploading,s.defaultReaction,s.reacting===note.id,s.reactionAccepted,s.reactionOrigin===note.id?s.reactionError:undefined]):'';};
 useSyncExternalStore(action?.controller.subscribe??noSubscribe,snap,snap);const state=action?.controller.getSnapshot();
 const choices=reactionCustomChoices(repostEvidence(note)??note,reaction);
 const run=(emoji:ReactionSelection)=>{if(action&&canRun()){action.before();void action.controller.react(note,emoji,action.lookup);}};
 const open=()=>{if(button.current&&!button.current.disabled){action?.controller.reactionTrace('picker-open');picker?.(button.current,run,choices);}};
 const latest=useRef(open);latest.current=open;const press=useRef(new ReactionPress(()=>latest.current())).current;
 useEffect(()=>()=>press.cancel(),[press,state?.owner]);
 if(!action)return <span className="post-action" data-post-action="like" role="img" aria-label="Like（未実装）">♡</span>;
 return <><button ref={button} type="button" className="post-action reaction-action" data-post-action="like" data-reacted={!!reaction} aria-label={reaction?`リアクションを変更：${reactionContent(reaction.content)}`:'リアクションする'} aria-description="クリックでデフォルト、長押しまたはShift+Enterで絵文字を選択" disabled={!target||!!state?.busy||!!state?.uploading||state?.writeReady===false} aria-busy={state?.reacting===note.id}
 onPointerDown={e=>{if(e.button===0&&e.isPrimary){action.controller.reactionTrace('pointer-down');press.down(e.pointerId,e.clientX,e.clientY);}}} onPointerMove={e=>{const r=e.currentTarget.getBoundingClientRect();press.move(e.pointerId,e.clientX,e.clientY,e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom);}} onPointerLeave={()=>press.leave()} onPointerCancel={()=>press.cancel()} onPointerUp={()=>press.up()} onContextMenu={e=>e.preventDefault()} onKeyDown={e=>{if(e.key==='Enter'&&e.shiftKey||e.key==='ContextMenu'){e.preventDefault();press.cancel();open();}}}
 onClick={e=>{if(!canRun())return;action.controller.reactionTrace('click');if(e.detail!==0&&press.suppress){action.controller.reactionTrace('click-suppressed');return;}action.before();void action.controller.reactDefault(note,action.lookup);}}>{state?.reacting===note.id&&!state?.reactionAccepted?'…':reaction?(/^:[A-Za-z0-9_-]{1,100}:$/.test(reaction.content)?<PostBody note={reaction} inline truncate={false} references={false}/>:reactionContent(reaction.content)):'♡'}</button></>;
}
