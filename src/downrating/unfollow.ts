import type {FollowController} from '../follow/controller';
/** Reuse normal conflict confirmation, retry, signature and positive-OK handling. */
export async function warningUnfollow(controller:FollowController,owner:string,target:string,signal:AbortSignal){
 if(controller.account.getSnapshot().pubkey!==owner)throw Error('アカウントが変更されました。');
 if(!controller.account.getSnapshot().follow.keys.includes(target))return;
 if(controller.getSnapshot().phase!=='idle')throw Error('別のフォロー処理中です。');
 const release=controller.acquireUi();
 try{await new Promise<void>((resolve,reject)=>{let started=false;const end=(error?:Error)=>{off();signal.removeEventListener('abort',abort);if(error)reject(error);else resolve();};const check=()=>{if(!started)return;const s=controller.getSnapshot();if(controller.account.getSnapshot().pubkey!==owner){end(Error('アカウントが変更されました。'));return;}if(s.phase==='idle')end(controller.account.getSnapshot().follow.keys.includes(target)?Error('フォロー解除は完了していません。'):undefined);};const abort=()=>{if(controller.getSnapshot().target===target)controller.cancel();end(Error('操作を中止しました。'));};const off=controller.subscribe(check);signal.addEventListener('abort',abort,{once:true});if(signal.aborted){abort();return;}started=true;void controller.start(target,false).then(check,e=>end(e));});}finally{release();}
}
