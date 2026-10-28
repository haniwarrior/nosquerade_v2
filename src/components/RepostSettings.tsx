import {EmojiPickerContext} from '../reaction/context';
import {useContext,useSyncExternalStore} from 'react';
import type {ComposerController} from '../compose/controller';
const noSubscribe=()=>()=>{};
export function RepostSettings({controller}:{controller:ComposerController}){
 const notice=useSyncExternalStore(controller.ownReactions?.subscribe??noSubscribe,()=>controller.ownReactions?.notice,()=>controller.ownReactions?.notice);
 const picker=useContext(EmojiPickerContext);
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
 return <><div className="repost-settings"><span id="kotatsu-label">こたつをつける</span><button type="button" role="switch" aria-labelledby="kotatsu-label" aria-checked={state.kotatsu??false} disabled={!state.owner} className="broadcast-switch" onClick={()=>controller.setKotatsu(!state.kotatsu)}><span aria-hidden="true"/></button></div>{state.kotatsuError&&<p role="alert">{state.kotatsuError}</p>}<div className="reaction-default"><span>デフォルトのリアクション</span><button type="button" aria-label="デフォルトのリアクションを選択" disabled={!state.owner||!picker} onClick={e=>picker?.(e.currentTarget,emoji=>controller.setDefaultReaction(emoji))}>{state.defaultReaction}</button></div><div className="repost-settings"><span id="broadcast-label">リポストと同時にブロードキャストする</span><button type="button" role="switch" aria-labelledby="broadcast-label" aria-checked={state.broadcast} disabled={!state.owner} className="broadcast-switch" onClick={()=>controller.setBroadcast(!state.broadcast)}><span aria-hidden="true"/></button></div>{notice&&<p className="fine-print">{notice}</p>}</>;
}
