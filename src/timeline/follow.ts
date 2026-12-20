import {FOLLOW_MAX_AGE} from '../persistence/data';
import type {AccountController,AccountState} from '../account/controller';
export interface FollowTimeline {
  owner?:string; authors:readonly string[];
  status:'guest'|'loading'|'error'|'missing'|'empty'|'ready';
  message?:string;
}
/** A failed refresh is not an empty list. Only this account's known event can be retained. */
export function followTimeline(state:AccountState):FollowTimeline {
  if(!state.pubkey)return {authors:[],status:state.busy?'loading':'guest'};
  const owner=state.pubkey,follow=state.follow;
  if(follow.event?.pubkey!==owner||follow.event.kind!==3) {
    return {owner,authors:[],status:follow.status==='error'?'error':follow.status==='missing'?'missing':'loading',message:follow.error};
  }
  return {owner,authors:follow.keys,status:follow.keys.length?'ready':'empty',message:follow.streamExpired?'保存済みフォローリストの暫定期限を過ぎたためフォロー購読を停止しています。表示済み投稿は閲覧できます。':follow.status==='error'?'フォローリストの再取得に失敗しました。前回取得したリストで受信を続けています。':follow.partial?'一部のリレーを確認できませんでした。取得できたフォローリストを使用しています。':undefined};
}
/** Network ownership stays outside React. Publishing unrelated account UI state is a no-op in the client. */
export function watchFollowTimeline(account:AccountController,setTarget:(owner:string|undefined,authors:readonly string[],enabled?:boolean,yaminabe?:boolean)=>void,setReactionAccount?:(owner:string|undefined)=>void) {
  const sync=()=>{
    const state=account.getSnapshot(),target=followTimeline(state);
    const open=!!target.owner&&state.yaminabe===true;
    const expired=state.follow.streamExpired||(state.follow.provisional&&state.follow.verifiedAt!==undefined&&Date.now()-state.follow.verifiedAt>=FOLLOW_MAX_AGE);
    setTarget(target.owner,target.authors,state.relaysReady!==false&&(open||!expired),open);
    setReactionAccount?.(state.relaysReady===false||target.status==='loading'?undefined:target.owner);
  };
  const unsubscribe=account.subscribe(sync);sync();return {sync,unsubscribe};
}
