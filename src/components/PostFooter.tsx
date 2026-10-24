const actions=[
  {id:'reply',label:'Reply',symbol:'↩\uFE0E'},
  {id:'repost',label:'Repost',symbol:'⇄'},
  {id:'quote',label:'Quote',symbol:'“ ”'},
  {id:'like',label:'Like',symbol:'♡'},
  {id:'reaction',label:'リアクション',symbol:'🎭'},
] as const;
/** Display only: no handlers, focus targets, signing or transport dependencies. */
export function PostFooter(){
  return <footer className="post-card__footer"><div className="post-actions" role="group" aria-label="投稿操作（表示のみ・未実装）">
    {actions.map((action,index)=><span key={action.id} className={index===4?'post-action post-action--right':'post-action'} data-post-action={action.id} role="img" aria-label={`${action.label}（未実装）`}>{action.symbol}</span>)}
  </div></footer>;
}
