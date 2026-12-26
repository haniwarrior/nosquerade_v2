import {MuteList} from './MuteList';
import {CustomEmojiSettings} from './CustomEmojiSettings';
import {ProfileUser} from './ProfileUser';
import type {ProfileInfoLookup} from '../profile/query';
import {RelayEditor} from './RelayEditor';
import {RepostSettings} from './RepostSettings';
import type {ComposerController} from '../compose/controller';
import {ImageSettingsPanel} from './ImageSettings';
import {useEffect,useState,useSyncExternalStore} from 'react';
import type {AccountController,AccountState} from '../account/controller';
import type {RelayView,TimelineReport,ReactionReport} from '../timeline/store';
export type AccountPanelKind='home'|'settings'|'follows'|'mutes'|'bookmarks'|'held'|undefined;
export function AccountHeader({openPanel}:{controller:AccountController;openPanel:(panel:AccountPanelKind)=>void}){
  return <div className="header-controls"><button type="button" aria-label="設定" onClick={()=>openPanel('home')}>⚙️</button></div>;
}
/** Authentication remains owned by AccountController; this is the home-only entry UI. */
export function AccountHomeLogin({controller}:{controller:AccountController}){
  const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
  if(state.pubkey)return null;
  return <div className="home-auth panel-actions" aria-busy={state.busy}>
    <button type="button" disabled={state.busy} onClick={controller.login}>NIP-07でログイン</button>
    <button type="button" disabled={state.busy} onClick={controller.loginNosskey}>NossKeyでログイン</button>
    {state.busy&&<><span className="fine-print" role="status">{state.pendingMethod==='nosskey'?'NossKeyで確認中…':'NIP-07で確認中…'}</span><button type="button" onClick={controller.logout}>中止</button></>}
  </div>;
}
export function AccountArea({hasHeld,syncControls,controller,panel,openPanel,close,connections,reports,reactionReports=[],composer,profileLookup}:{hasHeld?:boolean;syncControls?:React.ReactNode;profileLookup?:ProfileInfoLookup;composer?:ComposerController;controller:AccountController;panel:AccountPanelKind;openPanel:(panel:AccountPanelKind)=>void;close:()=>void;connections:readonly RelayView[];reactionReports?:readonly ReactionReport[];reports?:readonly TimelineReport[]}){
  const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
  return <AccountContent hasHeld={hasHeld} syncControls={syncControls} key={state.pubkey??'guest'} controller={controller} panel={panel} openPanel={openPanel} close={close} connections={connections} reports={reports} reactionReports={reactionReports} composer={composer} state={state} profileLookup={profileLookup}/>;
}
function AccountContent({hasHeld,syncControls,controller,panel,openPanel,close,connections,reports,reactionReports=[],state,composer,profileLookup}:{hasHeld?:boolean;syncControls?:React.ReactNode;profileLookup?:ProfileInfoLookup;composer?:ComposerController;controller:AccountController;panel:AccountPanelKind;openPanel:(panel:AccountPanelKind)=>void;close:()=>void;connections:readonly RelayView[];reactionReports?:readonly ReactionReport[];reports?:readonly TimelineReport[];state:AccountState}){
  // This account-keyed component stays mounted across screens; drafts never apply on navigation.
  const [page,setPage]=useState(0);
  useEffect(()=>setPage(0),[state.follow.keys]);
  return <>
    {state.error&&<p className="notice" role="alert">{state.error}{state.showNosskeyLink&&<> <a href="https://nosskey.app" target="_blank" rel="noopener noreferrer">NossKeyを開く</a></>}</p>}
    {state.notice&&<p className="account-notice" role="status">{state.notice}</p>}
    {panel==='home'&&<section className="account-panel" aria-label="設定トップ">
      <div className="panel-title"><h2>設定</h2><button onClick={close}>← 戻る</button></div>
      {state.pubkey?<div className="user-info__row account-profile"><ProfileUser reference={{pubkey:state.pubkey}} lookup={profileLookup} showNip05={false}/></div>:<p>ログインすると、アカウント固有のリレー設定とフォローリストを利用できます。</p>}
      <nav className="settings-menu" aria-label="設定メニュー">
        {([{panel:'settings',label:'リレー設定'},{panel:'follows',label:'フォローリスト'},{panel:'mutes',label:'ミュートリスト'},{panel:'bookmarks',label:'ブックマークリスト'}] as const).map(item=><button key={item.panel} disabled={!state.pubkey} onClick={()=>openPanel(item.panel)}><span>{item.label}</span><span aria-hidden="true">›</span></button>)}
        {state.pubkey&&hasHeld&&<button onClick={()=>openPanel('held')}><span>保留中のバッジ</span><span aria-hidden="true">›</span></button>}
      </nav>
      {state.pubkey&&composer&&<><hr/><RepostSettings controller={composer} group="posting" account={controller}/>{composer.customEmojis&&<CustomEmojiSettings store={composer.customEmojis}/>}<hr/><RepostSettings controller={composer} group="replies"/><hr/><ImageSettingsPanel controller={composer}/></>}
      {state.pubkey&&syncControls}
      {state.pubkey&&<div className="panel-actions account-logout"><button type="button" onClick={controller.logout}>ログアウト</button></div>}
    </section>}
    {state.pubkey&&<><section hidden={panel!=='settings'} className="account-panel" aria-label="リレー設定">
      <RelayEditor controller={controller} state={state} connections={connections} onCancel={()=>openPanel('home')}/>
      </section><section hidden={panel!=='follows'} className="account-panel" aria-label="フォローリスト">
        <div className="panel-title"><h2>フォローリスト</h2><button onClick={()=>openPanel('home')}>← 設定へ戻る</button></div>
        <button disabled={state.follow.status==='loading'} onClick={()=>controller.reloadFollows()}>フォローリストを再読み込み</button>
        {state.follow.status==='loading'&&<p role="status">フォローリストを取得中…</p>}
        {state.follow.status==='missing'&&<p role="status">確認したリレーにフォローリストは未登録です。</p>}
        {state.follow.error&&<p role="alert">{state.follow.error}</p>}
        {state.follow.event&&<>
          <p>{state.follow.status==='error'||state.follow.status==='loading'?'前回取得：':''}{state.follow.keys.length}件{state.follow.keys.length===0?'（登録済みの空リスト）':''}</p>
          {state.follow.partial&&<p className="account-warning">一部のリレーを確認できませんでした。取得できた中の最新リストです。</p>}
          <ul className="follow-list">{panel==='follows'&&state.follow.keys.slice(page*15,(page+1)*15).map(key=><li className="user-info__row" key={key}><ProfileUser reference={{pubkey:key}} lookup={profileLookup} enabled={panel==='follows'} priority={1}/></li>)}</ul>
          {state.follow.keys.length>15&&<div className="panel-actions"><button disabled={page===0} onClick={()=>setPage(page-1)}>前へ</button><span>{page+1}/{Math.ceil(state.follow.keys.length/15)}</span><button disabled={(page+1)*15>=state.follow.keys.length} onClick={()=>setPage(page+1)}>次へ</button></div>}
        </>}
    </section><MuteList active={panel==='mutes'} back={()=>openPanel('home')} lookup={profileLookup}/></>}
  </>;
}
