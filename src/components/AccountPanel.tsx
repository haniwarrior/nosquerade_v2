import {ReactionDiagnostics} from './ReactionDiagnostics';
import {RepostSettings} from './RepostSettings';
import type {ComposerController} from '../compose/controller';
import {ImageSettingsPanel} from './ImageSettings';
import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {AccountController,AccountState,ServerState} from '../account/controller';
import type {RelaySetting} from '../account/relays';
import {npub} from '../account/nip07';
import type {RelayView,TimelineReport,ReactionReport} from '../timeline/store';
export type AccountPanelKind='home'|'settings'|'follows'|undefined;
export function AccountHeader({controller,openPanel}:{controller:AccountController;openPanel:(panel:AccountPanelKind)=>void}){
  const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
  return <div className="header-controls">
    <button onClick={()=>openPanel('home')}>設定</button>
    {state.pubkey?<button onClick={controller.logout}>ログアウト</button>:
      <button disabled={state.busy} onClick={controller.login}>{state.busy?'確認中…':'NIP-07でログイン'}</button>}
    {state.busy&&!state.pubkey&&<button onClick={controller.logout}>中止</button>}
  </div>;
}
function RelayRows({value,onChange,prefix}:{value:RelaySetting[];onChange:(next:RelaySetting[])=>void;prefix:string}){
  const update=(index:number,patch:Partial<RelaySetting>)=>onChange(value.map((r,i)=>i===index?{...r,...patch}:r));
  const [page,setPage]=useState(0),previous=useRef(value.length);
  useEffect(()=>{setPage(current=>value.length>previous.current?Math.max(0,Math.ceil(value.length/20)-1):Math.min(current,Math.max(0,Math.ceil(value.length/20)-1)));previous.current=value.length;},[value.length,previous]);
  return <><p className="fine-print">{value.length}件</p><div className="relay-rows">{value.slice(page*20,(page+1)*20).map((relay,offset)=>{const index=page*20+offset;return <div className="relay-row" key={index}>
    <input aria-label={`${prefix} ${index+1} URL`} type="url" placeholder="wss://relay.example" value={relay.url} onChange={e=>update(index,{url:e.target.value})}/>
    <div className="relay-flags"><label><input type="checkbox" checked={relay.read} onChange={e=>update(index,{read:e.target.checked})}/>read</label><label><input type="checkbox" checked={relay.write} onChange={e=>update(index,{write:e.target.checked})}/>write</label><button onClick={()=>onChange(value.filter((_,i)=>i!==index))}>削除</button></div>
  </div>;})}</div>{value.length>20&&<div className="panel-actions"><button disabled={page===0} onClick={()=>setPage(page-1)}>前のリレー</button><span>{page+1}/{Math.ceil(value.length/20)}</span><button disabled={(page+1)*20>=value.length} onClick={()=>setPage(page+1)}>次のリレー</button></div>}</>;
}
const labels:Record<string,string>={connected:'接続中',initialized:'待機',connecting:'接続中…',retrying:'再接続中', 'waiting-for-retrying':'再接続待ち',dormant:'待機',error:'接続失敗',rejected:'拒否',terminated:'終了'};
export function AccountArea({controller,panel,openPanel,close,connections,reports,reactionReports=[],composer}:{composer?:ComposerController;controller:AccountController;panel:AccountPanelKind;openPanel:(panel:AccountPanelKind)=>void;close:()=>void;connections:readonly RelayView[];reactionReports?:readonly ReactionReport[];reports?:readonly TimelineReport[]}){
  const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
  return <AccountContent key={state.pubkey??'guest'} controller={controller} panel={panel} openPanel={openPanel} close={close} connections={connections} reports={reports} reactionReports={reactionReports} composer={composer} state={state}/>;
}
function AccountContent({controller,panel,openPanel,close,connections,reports,reactionReports=[],state,composer}:{composer?:ComposerController;controller:AccountController;panel:AccountPanelKind;openPanel:(panel:AccountPanelKind)=>void;close:()=>void;connections:readonly RelayView[];reactionReports?:readonly ReactionReport[];reports?:readonly TimelineReport[];state:AccountState}){
  // This account-keyed component stays mounted across screens; drafts never apply on navigation.
  const [draft,setDraft]=useState(state.relays),[page,setPage]=useState(0);
  const [preview,setPreview]=useState<{source:ServerState;relays:RelaySetting[]}>({source:state.server,relays:state.server.relays??[]});
  const candidate=preview.source===state.server?preview.relays:state.server.relays??[];
  const setCandidate=(relays:RelaySetting[])=>setPreview({source:state.server,relays});
  useEffect(()=>setDraft(state.relays.map(r=>({...r}))),[state.pubkey,state.relays]);
  useEffect(()=>setPage(0),[state.follow.keys]);
  return <>
    {state.error&&<p className="notice" role="alert">{state.error}</p>}
    {state.notice&&<p className="account-notice" role="status">{state.notice}</p>}
    {panel==='home'&&<section className="account-panel" aria-label="設定トップ">
      <div className="panel-title"><h2>設定</h2><button onClick={close}>← タイムラインへ戻る</button></div>
      {state.pubkey?<p className="account-key">現在のアカウント：<code>{npub(state.pubkey)}</code></p>:<p>ログインすると、アカウント固有のリレー設定とフォローリストを利用できます。</p>}
      <nav className="settings-menu" aria-label="設定メニュー">
        {([{panel:'settings',label:'リレー設定'},{panel:'follows',label:'フォローリスト'}] as const).map(item=><button key={item.panel} disabled={!state.pubkey} onClick={()=>openPanel(item.panel)}><span>{item.label}</span><span aria-hidden="true">›</span></button>)}
      </nav>
      {state.pubkey&&composer&&<><hr/><RepostSettings controller={composer}/><hr/><ImageSettingsPanel controller={composer}/></>}
    </section>}
    {state.pubkey&&<><section hidden={panel!=='settings'} className="account-panel" aria-label="リレー設定">
      <div className="panel-title"><h2>リレー設定</h2><button onClick={()=>openPanel('home')}>← 設定へ戻る</button></div>
        <p className="fine-print">保存前の編集は画面を移動しても保持します。保存・適用するまで接続先は変わりません。</p>
        <p>使用中：{{manual:'公開鍵別の保存済み設定',extension:'ブラウザー拡張',default:'デフォルト'}[state.source]}</p>
        <details><summary>使用中の接続先（{state.relays.length}件）</summary><ul className="relay-status">{state.relays.map(relay=><li key={relay.url}><span>{relay.url}</span> — {relay.read?(connections.find(r=>r.url===relay.url)?.closed?'購読終了':labels[connections.find(r=>r.url===relay.url)?.state??'initialized']):'read無効（未接続）'}{reports?.find(r=>r.url.replace(/\/$/,'')===relay.url.replace(/\/$/,''))?.error&&<p className="account-warning">{reports.find(r=>r.url.replace(/\/$/,'')===relay.url.replace(/\/$/,''))!.error}</p>}</li>)}</ul></details>
        <ReactionDiagnostics composer={composer} reports={reactionReports}/>
        <p>readは受信、writeは投稿の送信先の設定です。</p>
        <RelayRows value={draft} onChange={setDraft} prefix="手動リレー"/>
        {!draft.some(r=>r.read)&&<p className="account-warning">readが0件です。タイムラインの受信を停止します。</p>}
        <div className="panel-actions"><button disabled={state.busy} onClick={()=>setDraft([...draft,{url:'',read:true,write:true}])}>リレーを追加</button><button disabled={state.busy} onClick={()=>controller.saveRelays(draft)}>設定を保存して適用</button><button disabled={state.busy} onClick={controller.reloadSettings}>保存済み設定を読み直す</button><button disabled={state.busy} onClick={controller.useExtensionDefaults}>手動設定を解除して再選択</button></div>
        <p className="fine-print">空の一覧も保存できます。設定は現在の公開鍵にだけ保存します。</p>
        <hr/><h3>サーバーのリレーリスト（kind:10002）</h3>
        <p className="fine-print">現在のreadリレーとデフォルト3件を検索します。明示的に適用するまで接続先は変更しません。</p>
        <button disabled={state.busy||state.server.status==='loading'} onClick={controller.readServer}>サーバーから読み込む</button>
        {state.server.status==='loading'&&<p role="status">サーバーから読み込んでいます…</p>}
        {state.server.status==='missing'&&<p role="status">確認したリレーにリレーリストは登録されていません。</p>}
        {state.server.error&&<p role="alert">{state.server.error}</p>}
        {state.server.status==='ready'&&<div className="server-preview"><h3>適用前の確認</h3>
          <p>イベント日時：{new Date(state.server.event!.created_at*1000).toLocaleString()}</p>
          {state.server.partial&&<p className="account-warning">一部のリレーを確認できませんでした。取得できた中の最新候補です。</p>}
          {!!state.server.excluded&&<p>不正・未対応のタグを{state.server.excluded}件除外しました。</p>}
          <RelayRows value={candidate} onChange={setCandidate} prefix="サーバー候補"/>
          {!candidate.length&&<p>空のリストです。適用するとタイムライン受信を停止します。</p>}
          <button disabled={state.busy} onClick={()=>controller.applyServer(candidate,state.server.event!.id)}>確認して手動設定に適用</button>
        </div>}
        <hr/><button disabled={state.busy} onClick={controller.login}>アカウントを切り替える</button>
      </section><section hidden={panel!=='follows'} className="account-panel" aria-label="フォローリスト">
        <div className="panel-title"><h2>フォローリスト</h2><button onClick={()=>openPanel('home')}>← 設定へ戻る</button></div>
        <button disabled={state.follow.status==='loading'} onClick={()=>controller.reloadFollows()}>フォローリストを再読み込み</button>
        {state.follow.status==='loading'&&<p role="status">フォローリストを取得中…</p>}
        {state.follow.status==='missing'&&<p role="status">確認したリレーにフォローリストは未登録です。</p>}
        {state.follow.error&&<p role="alert">{state.follow.error}</p>}
        {state.follow.event&&<>
          <p>{state.follow.status==='error'||state.follow.status==='loading'?'前回取得：':''}{state.follow.keys.length}件{state.follow.keys.length===0?'（登録済みの空リスト）':''}</p>
          {state.follow.partial&&<p className="account-warning">一部のリレーを確認できませんでした。取得できた中の最新リストです。</p>}
          <ul className="follow-list">{state.follow.keys.slice(page*100,(page+1)*100).map(key=><li key={key}><code>{npub(key)}</code></li>)}</ul>
          {state.follow.keys.length>100&&<div className="panel-actions"><button disabled={page===0} onClick={()=>setPage(page-1)}>前へ</button><span>{page+1}/{Math.ceil(state.follow.keys.length/100)}</span><button disabled={(page+1)*100>=state.follow.keys.length} onClick={()=>setPage(page+1)}>次へ</button></div>}
        </>}
    </section></>}
  </>;
}
