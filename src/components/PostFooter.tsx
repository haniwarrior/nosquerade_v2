import {isSfxSongEvent} from '../song/data';
import {mediaPostKind} from '../post/mediaPost';
import {validArticle,type ArticleMode} from '../article/data';
import {repostEvidence} from '../post/repostEvidence';
import {repostableTarget} from '../post/repost';
import {replyableComment,actionableComment} from '../post/comment';
import {ZapIndicator} from './ZapIndicator';
import {ReactionAction} from './ReactionAction';
import {RepostContext} from '../compose/repostContext';
import {ComposeContext} from '../compose/context';
import type {Note} from '../timeline/store';
import {useContext,useSyncExternalStore} from 'react';
import {UserInfoContext} from '../user/context';
import {validKey} from '../account/preferences';
const noSubscribe=()=>()=>{};

const actions=[
  {id:'reply',label:'Reply',symbol:'↩\uFE0E'},
  {id:'repost',label:'Repost',symbol:'⇄'},
  {id:'quote',label:'Quote',symbol:'“ ”'},
  {id:'like',label:'Like',symbol:'♡'},
  {id:'zap',label:'Zap',symbol:'⚡'},
  {id:'reaction',label:'リアクション',symbol:'🎭'},
] as const;
/** Compose and author controls share existing contexts; reaction uses the shared controller. */
export function PostFooter({actionAuthor,pubkey,note,articleMode,zapTarget,zapEnabled=true,authorOnly=false}:{actionAuthor?:string;pubkey?:string;note?:Note;articleMode?:ArticleMode;zapTarget?:Note;zapEnabled?:boolean;authorOnly?:boolean}){
  const repost=useContext(RepostContext);
  // Draft keystrokes must not rerender every timeline footer.
  const snapshot=()=>{const s=repost?.controller.getSnapshot();return s?JSON.stringify([s.busy,s.writeReady,!!s.uploading,s.reposting===note?.id,s.repostOrigin===note?.id?s.repostError:undefined,s.reactionOrigin===note?.id?s.reactionError:undefined]):'';};
  useSyncExternalStore(repost?.controller.subscribe??noSubscribe,snapshot,snapshot);
  const state=repost?.controller.getSnapshot();
  const compose=useContext(ComposeContext);
  const target=note?.kind===16?repostEvidence(note):note;
  const unsupportedTarget=!!target&&(mediaPostKind(target.kind)||target.kind===30023&&!validArticle(target));
  const unsupportedReply=unsupportedTarget||target?.kind===1111&&!replyableComment(target);
  const canRepost=!!target&&(repostableTarget(target)||target.kind===6);
  const openUsers=useContext(UserInfoContext);
  return <footer className="post-card__footer"><div className="post-actions" role="group" aria-label="投稿操作">
    {actions.filter(action=>!authorOnly||action.id==='reaction').map(action=>action.id==='zap'?<ZapIndicator key={action.id} target={zapTarget} enabled={zapEnabled}/>:action.id==='like'&&note?<ReactionAction key={action.id} note={note} targetAuthor={actionAuthor}/>:action.id==='reaction'?<button key={action.id} type="button" className="post-action post-action--right" data-post-action={action.id} aria-label="投稿者の情報を表示" aria-haspopup="dialog" disabled={!openUsers||!validKey(pubkey)} onClick={event=>pubkey&&openUsers?.([{pubkey}],event.currentTarget,event.detail===0,'author')}>{action.symbol}</button>:action.id==='repost'&&repost&&note?<button key={action.id} type="button" className="post-action" data-post-action={action.id} aria-label="リポストする" aria-busy={state?.reposting===note.id} disabled={!canRepost||!!state?.busy||!!state?.uploading||state?.writeReady===false} onClick={()=>{repost.before();void repost.controller.repost(note,repost.lookup,articleMode);}}>{state?.reposting===note.id?'…':action.symbol}</button>:(action.id==='reply'||action.id==='quote')&&compose&&note?<button key={action.id} type="button" className="post-action" data-post-action={action.id} disabled={!!state?.busy||!target||(action.id==='reply'?unsupportedReply:unsupportedTarget||target.kind===1111&&!actionableComment(target))} aria-label={action.id==='reply'?'返信する':'引用する'} onClick={event=>compose(action.id as 'reply'|'quote',note,event.currentTarget,articleMode)}>{action.symbol}</button>:<span key={action.id} className="post-action" data-post-action={action.id} role="img" aria-label={`${action.label}（未実装）`}>{action.symbol}</span>)}
  </div>{note&&state?.repostOrigin===note.id&&state.repostError&&<p className="composer__error" role="alert">{state.repostError}</p>}{note&&state?.reactionOrigin===note.id&&state.reactionError&&<p className="composer__error" role="alert">{state.reactionError}</p>}</footer>;
}
