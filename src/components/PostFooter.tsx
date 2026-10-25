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
/** Only the final author-info control is interactive; the other four remain display-only. */
export function PostFooter({pubkey}:{pubkey?:string}){
  const openUsers=useContext(UserInfoContext);
  return <footer className="post-card__footer"><div className="post-actions" role="group" aria-label="投稿操作">
    {actions.map((action,index)=>index===4?<button key={action.id} type="button" className="post-action post-action--right" data-post-action={action.id} aria-label="投稿者の情報を表示" aria-haspopup="dialog" disabled={!openUsers||!validKey(pubkey)} onClick={event=>pubkey&&openUsers?.([{pubkey}],event.currentTarget,event.detail===0,'author')}>{action.symbol}</button>:<span key={action.id} className="post-action" data-post-action={action.id} role="img" aria-label={`${action.label}（未実装）`}>{action.symbol}</span>)}
  </div></footer>;
}
