import {useState,useSyncExternalStore} from 'react';
import {createPortal} from 'react-dom';
import type {Operation,PreferenceSync} from '../preferenceSync/controller';
import {ConfirmDialog} from './ConfirmDialog';

export function PreferenceControls({sync,notice}:{sync:PreferenceSync;notice:(text:string)=>void}){
 const busy=useSyncExternalStore(sync.subscribe,sync.busy,sync.busy);
 const [pending,setPending]=useState<{operation:Operation;opener:HTMLElement}>();
 const save=pending?.operation==='save';
 const close=()=>setPending(undefined);
 async function confirm(){
  if(!pending||sync.busy())return;
  close();
  const result=await sync.run(pending.operation);
  if(result)notice(result);
 }
 return <><hr/><section aria-labelledby="preference-heading">
  <h3 id="preference-heading">設定を同期する</h3>
  <div className="panel-actions preference-sync" aria-busy={busy}>
   <button type="button" aria-disabled={busy} onClick={e=>!sync.busy()&&setPending({operation:'restore',opener:e.currentTarget})}>リレーから読み込む</button>
   <button type="button" aria-disabled={busy} onClick={e=>!sync.busy()&&setPending({operation:'save',opener:e.currentTarget})}>リレーに保存する</button>
  </div>
  {pending&&createPortal(<ConfirmDialog opener={pending.opener} onClose={close} titleId="preference-title">{cancel=><>
   <h2 id="preference-title">{save?'設定の保存':'設定の復元'}</h2>
   <div className="follow-confirm__body">{save?<><p>現在の設定をリレーに保存します。保存済みの設定は上書きされます。</p><p>設定は暗号化されず、リレーのURLなどを第三者が閲覧できます。</p></>:<p>リレーに保存されている設定を読み込み、現在の同期対象設定を上書きします。</p>}</div>
   <div className="panel-actions follow-confirm__actions">
    <button type="button" className="button-secondary" ref={cancel} onClick={close}>キャンセル</button>
    <button type="button" className="button-primary" disabled={busy} onClick={confirm}>{save?'保存する':'復元する'}</button>
   </div>
  </>}</ConfirmDialog>,document.body)}
 </section></>;
}
