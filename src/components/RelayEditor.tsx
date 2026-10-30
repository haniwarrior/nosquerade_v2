import {relayDraft,relayDraftReducer} from '../account/relayDraft';
import {useEffect,useRef,useState,useReducer} from 'react';
import type {AccountController,AccountState} from '../account/controller';
import type {RelaySetting} from '../account/relays';
import type {RelayView} from '../timeline/store';
import {CommunicationErrors} from './CommunicationErrors';
export function RelayRows({value,onChange,prefix}:{value:RelaySetting[];onChange:(next:RelaySetting[])=>void;prefix:string}){
  const update=(index:number,patch:Partial<RelaySetting>)=>onChange(value.map((r,i)=>i===index?{...r,...patch}:r));
  const [page,setPage]=useState(0),previous=useRef(value.length);
  useEffect(()=>{setPage(current=>value.length>previous.current?Math.max(0,Math.ceil(value.length/20)-1):Math.min(current,Math.max(0,Math.ceil(value.length/20)-1)));previous.current=value.length;},[value.length,previous]);
  return <><p className="fine-print">{value.length}件</p><div className="relay-rows">{value.slice(page*20,(page+1)*20).map((relay,offset)=>{const index=page*20+offset;return <div className="relay-row" key={index}>
    <input aria-label={`${prefix} ${index+1} URL`} type="url" placeholder="wss://relay.example" value={relay.url} onChange={e=>update(index,{url:e.target.value})}/>
    <div className="relay-flags"><label><input type="checkbox" checked={relay.read} onChange={e=>update(index,{read:e.target.checked})}/>read</label><label><input type="checkbox" checked={relay.write} onChange={e=>update(index,{write:e.target.checked})}/>write</label><button onClick={()=>onChange(value.filter((_,i)=>i!==index))}>削除</button></div>
  </div>;})}</div>{value.length>20&&<div className="panel-actions"><button disabled={page===0} onClick={()=>setPage(page-1)}>前のリレー</button><span>{page+1}/{Math.ceil(value.length/20)}</span><button disabled={(page+1)*20>=value.length} onClick={()=>setPage(page+1)}>次のリレー</button></div>}</>;
}
export function RelayEditor({controller,state,connections,onCancel}:{controller:AccountController;state:AccountState;connections:readonly RelayView[];onCancel:()=>void}){
 const app=state.appRelays??(state.relayMode==='nip65'?[]:state.relays);
 const [draft,dispatch]=useReducer(relayDraftReducer,state,relayDraft),mode=draft.mode,rows=draft.rows[mode],url=draft.input[mode],error=draft.error;
 useEffect(()=>{dispatch({type:'reset',state});},[state.relaySaved,state.relayMode]);
 useEffect(()=>{dispatch({type:'sync',mode:'app',rows:app});},[state.appRelays,state.relays]);
 useEffect(()=>{if(state.server.event)dispatch({type:'sync',mode:'nip65',rows:state.server.relays??[]});},[state.server.event]);
 const update=(rows:RelaySetting[])=>dispatch({type:'rows',rows});
 const cancel=()=>{if(state.busy)return;controller.cancelRelayEditing();dispatch({type:'reset',state});onCancel();};
 const add=()=>dispatch({type:'add'});
 return <>
 <div className="panel-title"><h2>リレー設定</h2><button type="button" disabled={state.busy} onClick={cancel}>← 設定へ戻る</button></div>
 <fieldset className="relay-editor__source" disabled={state.busy}><legend>使用する設定</legend>{([{id:'nip65',label:'kind:10002の設定を利用'},{id:'app',label:'アプリ内の設定を利用'}] as const).map(item=><label key={item.id}><input type="radio" name="relay-source" checked={mode===item.id} onChange={()=>{dispatch({type:'select',mode:item.id});if(item.id==='nip65'&&controller.getSnapshot().server.status!=='loading')void controller.readServer();}}/>{item.label}</label>)}</fieldset>
 <p className="fine-print">選択・編集だけでは接続先は変わりません。保存するまで、使用中の設定を維持します。</p>
 {mode==='nip65'&&<><p className="fine-print">現在のReadリレーと既定リレーから最大8件を検索し、確認できた中の最新イベントを使います。</p><button type="button" disabled={state.busy||state.server.status==='loading'} onClick={()=>void controller.readServer()}>サーバーから読み込む</button>
 {state.server.status==='loading'&&<p role="status">kind:10002を取得中…{state.server.event?'前回の検証済み設定を表示しています。':''}</p>}
 {!state.server.event&&<p role="status">kind:10002は未取得です。空の設定とは異なります。読み込むか、新しいリレーを追加してください。</p>}
 {state.server.error&&<p role="alert">{state.server.error}</p>}{state.server.event&&<p className="fine-print">取得イベント：{new Date(state.server.event.created_at*1000).toLocaleString()}{state.server.partial?'（一部のリレーのみ確認）':''}</p>}
 {!!state.server.excluded&&<p className="account-warning">不正・未対応のrタグを{state.server.excluded}件除外しました。</p>}</>}
 <fieldset className="relay-editor__rows" disabled={state.busy}><legend>{mode==='app'?'アプリ内のリレー一覧':'kind:10002のリレー一覧'}</legend>
 <RelayRows key={mode} value={rows??[]} onChange={update} prefix={mode==='app'?'アプリ内リレー':'kind:10002リレー'}/>
 </fieldset>
 <div className="relay-editor__add"><input type="url" aria-label="追加するリレーURL" placeholder="wss://relay.example" value={url} disabled={state.busy} onChange={e=>dispatch({type:'input',value:e.target.value})} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();add();}}}/><button type="button" disabled={state.busy} onClick={add}>追加</button></div>
 {rows&&!rows.some(r=>r.read)&&<p className="account-warning">Readが0件です。フォロー投稿は受信しません。</p>}{rows&&!rows.some(r=>r.write)&&<p className="account-warning">Writeが0件です。投稿は送信できません。別のリレーへ自動送信しません。</p>}
 {(error||state.relaySaveError)&&<p role="alert">{error??state.relaySaveError}</p>}
 <div className="panel-actions relay-editor__actions"><button type="button" className="relay-cancel" disabled={state.busy} onClick={cancel}>キャンセル</button><button type="button" className="relay-save" disabled={state.busy||rows===undefined} onClick={()=>rows&&void controller.saveRelaySettings(mode,rows)}>{state.busy?'保存処理中…':'保存'}</button></div>
 {state.relaySaveResult&&<p role="status">公開結果：{state.relaySaveResult.relays.filter(r=>r.status==='accepted').length}件で受理／{state.relaySaveResult.relays.filter(r=>r.status!=='accepted').length}件で拒否・失敗・未確認。{state.relaySaveResult.accepted?'受理済みイベントは再署名せず再利用します。':'使用中の設定は変更していません。'}</p>}
 {!!state.relaySaved&&!state.relaySaveError&&!draft.edited.app&&!draft.edited.nip65&&mode===(state.relayMode??'app')&&<p role="status">設定を保存しました。</p>}
 <CommunicationErrors history={controller.errors} connections={connections}/>
 </>;
}
