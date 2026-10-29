import {useSyncExternalStore} from 'react';
import type {ComposerController} from '../compose/controller';
import type {ReactionReport} from '../timeline/store';
const noSubscribe=()=>()=>{};
/** Explicit diagnostic area only; never an unsolicited screen warning. */
export function ReactionDiagnostics({composer,reports}:{composer?:ComposerController;reports:readonly ReactionReport[]}){
 const notice=useSyncExternalStore(composer?.ownReactions?.subscribe??noSubscribe,()=>composer?.ownReactions?.notice,()=>composer?.ownReactions?.notice);
 return <details><summary>リアクション受信・状態復元の診断</summary>
 {notice&&<p className="fine-print">{notice}</p>}
 <ul className="relay-status">{reports.map(r=><li key={r.url}>{r.url}：{r.message??r.status}</li>)}</ul>
 {!notice&&!reports.length&&<p className="fine-print">診断情報はありません。</p>}
 </details>;
}
