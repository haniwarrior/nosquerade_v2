import {useSyncExternalStore} from 'react';
import {ERROR_MESSAGES,type CommunicationHistory,type CommunicationError} from '../communication/history';
import type {RelayView} from '../timeline/store';
const none:readonly CommunicationError[]=[],empty=()=>none,subscribe=()=>()=>{};
export function CommunicationErrors({history,connections}:{history?:CommunicationHistory;connections:readonly RelayView[]}){
 const rows=useSyncExternalStore(history?.subscribe??subscribe,history?.getSnapshot??empty,history?.getSnapshot??empty);
 return <details className="communication-history"><summary>通信エラー履歴</summary>
 <button type="button" onClick={()=>history?.clear()} disabled={!rows.length}>履歴を消去</button>
 {!rows.length?<p>通信エラーはありません</p>:<ol className="communication-history__rows">{rows.map((row,index)=><li key={`${row.time}-${index}`}><time dateTime={new Date(row.time).toISOString()}>{new Date(row.time).toLocaleString()}</time>{row.relay&&<div>{row.relay}</div>}<p>{ERROR_MESSAGES[row.code]}{row.count>1?`（${row.count}件）`:''}</p></li>)}</ol>}
 <details><summary>使用中の接続先（{connections.length}件）</summary><ul className="relay-status">{connections.map(r=><li key={r.url}>{r.url} — {r.state}{r.closed?'（購読終了）':''}</li>)}</ul></details>
 </details>;
}
