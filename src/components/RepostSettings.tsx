import {useSyncExternalStore} from 'react';
import type {ComposerController} from '../compose/controller';
export function RepostSettings({controller}:{controller:ComposerController}){
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
 return <div className="repost-settings"><span id="broadcast-label">リポストと同時にブロードキャストする</span><button type="button" role="switch" aria-labelledby="broadcast-label" aria-checked={state.broadcast} disabled={!state.owner} className="broadcast-switch" onClick={()=>controller.setBroadcast(!state.broadcast)}><span aria-hidden="true"/></button></div>;
}
