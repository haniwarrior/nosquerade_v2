import {ConfirmDialog} from './ConfirmDialog';
import {useEffect,useRef,useSyncExternalStore} from 'react';
import type {FollowController} from '../follow/controller';import type {ProfileInfoLookup} from '../profile/query';import {profileIdentity,ProfileText} from './ProfileIdentity';
const noSubscribe=()=>()=>{},idle={phase:'idle'} as const;
export function FollowDialog({controller,lookup,onAcquire,onRelease,opener}:{opener:HTMLElement|null;controller:FollowController;lookup?:ProfileInfoLookup;onAcquire?:()=>void;onRelease?:()=>void}){
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
 const login=state.phase==='login',conflict=state.phase==='confirm';
 return <ConfirmDialog opener={opener} onAcquire={onAcquire} onRelease={onRelease} titleId="follow-confirm-title" onClose={controller.cancel}>{cancel=><>
 <h2 id="follow-confirm-title">{login?'ログインが必要です':conflict?'フォローリストに変更があります':state.phase==='fetch-error'?'最新のフォローリストを取得できません':'フォローを更新できません'}</h2>
 <div className="follow-confirm__body">{login?<p>NIP-07でログインした後、改めてスイッチを操作してください。ログインだけではフォローしません。</p>:conflict?<><p>他のクライアントでフォローリストが変更された可能性があります。以下の変更を反映しますか？</p><ul>{state.differences?.map((row,i)=>{const info=lookup?.peek?.(row.key),name=profileIdentity(info,row.key).displayName;return <li key={row.key+':'+i}><ProfileText text={name} emojis={info?.emojis}/>{'　'}{row.follow?'フォロー追加':'フォロー解除'}{row.requested?'（今回の操作）':''}</li>;})}</ul></>:state.error?<p role="alert">{state.error}</p>:<p>正常応答が得られませんでした。設定を確認して再取得してください。</p>}</div>
 <div className="panel-actions follow-confirm__actions"><button className={login?"button-secondary":undefined} ref={cancel} onClick={controller.cancel}>キャンセル</button><button className={login?"button-primary":undefined} disabled={state.confirming} onClick={()=>login?void controller.login():conflict?void controller.continue():controller.retryOperation()}>{login?'NIP-07でログイン':conflict?'続行':'再取得'}</button></div></>}</ConfirmDialog>;
}
export function FollowSwitch({target,controller,lookup,onAcquire,onRelease}:{target:string;controller?:FollowController;lookup?:ProfileInfoLookup;onAcquire?:()=>void;onRelease?:()=>void}){
 const switchButton=useRef<HTMLButtonElement>(null);
 const state=useSyncExternalStore(controller?.subscribe??noSubscribe,controller?.getSnapshot??(()=>idle),controller?.getSnapshot??(()=>idle));
 const account=useSyncExternalStore(controller?.account.subscribe??noSubscribe,controller?.account.getSnapshot??(()=>undefined),controller?.account.getSnapshot??(()=>undefined));
 useEffect(()=>()=>{if(controller?.getSnapshot().target===target)controller.cancel();},[controller,target]);
 const own=account?.pubkey===target,checked=account?.follow.keys.includes(target)??false,busy=state.phase!=='idle';
 return <><div className="follow-control"><span>{own?'自分のページ':checked?'フォロー中':'フォロー'}</span><button ref={switchButton} type="button" role="switch" className="broadcast-switch" aria-label={own?'自分自身のフォロー操作はできません':'このユーザーをフォロー'} aria-checked={checked} aria-busy={['fetching','signing','publishing'].includes(state.phase)} disabled={!controller||own||busy||!!account?.busy||!!account?.followWriting||!!(account?.pubkey&&account.relaysReady===false)} onClick={()=>void controller?.start(target)}><span aria-hidden="true"/></button>{state.target===target&&['fetching','signing','publishing'].includes(state.phase)&&<small role="status">{state.phase==='fetching'?'確認中…':state.phase==='signing'?'署名中…':'送信中…'}</small>}</div>
 {controller&&!controller.externalUi&&state.target===target&&['login','confirm','fetch-error','error'].includes(state.phase)&&<FollowDialog opener={switchButton.current} controller={controller} lookup={lookup} onAcquire={onAcquire} onRelease={onRelease}/>}</>;
}
