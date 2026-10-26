import {ComposeContext} from '../compose/context';
import type {Note} from '../timeline/store';
import {useContext} from 'react';
import {UserInfoContext} from '../user/context';
import {validKey} from '../account/preferences';
const actions=[
  {id:'reply',label:'Reply',symbol:'↩\uFE0E'},
  {id:'repost',label:'Repost',symbol:'⇄'},
  {id:'quote',label:'Quote',symbol:'“ ”'},
  {id:'like',label:'Like',symbol:'♡'},
  {id:'reaction',label:'リアクション',symbol:'🎭'},
] as const;
/** Compose and author controls share existing contexts; repost/like remain display-only. */
export function PostFooter({pubkey,note}:{pubkey?:string;note?:Note}){
  const compose=useContext(ComposeContext);
  const openUsers=useContext(UserInfoContext);
  return <footer className="post-card__footer"><div className="post-actions" role="group" aria-label="投稿操作">
    {actions.map((action,index)=>index===4?<button key={action.id} type="button" className="post-action post-action--right" data-post-action={action.id} aria-label="投稿者の情報を表示" aria-haspopup="dialog" disabled={!openUsers||!validKey(pubkey)} onClick={event=>pubkey&&openUsers?.([{pubkey}],event.currentTarget,event.detail===0,'author')}>{action.symbol}</button>:(action.id==='reply'||action.id==='quote')&&compose&&note?<button key={action.id} type="button" className="post-action" data-post-action={action.id} aria-label={action.id==='reply'?'返信する':'引用する'} onClick={event=>compose(action.id as 'reply'|'quote',note,event.currentTarget)}>{action.symbol}</button>:<span key={action.id} className="post-action" data-post-action={action.id} role="img" aria-label={`${action.label}（未実装）`}>{action.symbol}</span>)}
  </div></footer>;
}
