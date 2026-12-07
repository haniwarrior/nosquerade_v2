import type {AccountController} from './controller';
import type {Diagnostic} from '../diagnostics';
/** Shared by automatic previews and manual details through the current network client. */
export function bindCoordinateNetwork(account:AccountController,setReady:(ready:boolean,reason:string)=>void,diagnostic?:Diagnostic){
 let startupComplete=false,disposed=false,last:string|undefined;
 const sync=()=>{
  if(disposed)return;
  const s=account.getSnapshot();
  const discovering=!!s.pubkey&&s.relayMode==='nip65'&&!s.server.event&&['idle','loading'].includes(s.server.status);
  const selecting=!!s.pubkey&&s.relaysReady===false||!s.pubkey&&s.busy;
  const ready=startupComplete&&!discovering&&!selecting;
  const reason=!startupComplete?'startup-restore':discovering?'nip65-relays-pending':selecting?'account-relays-pending':s.pubkey?'account-relays-ready':'guest-ready';
  const signature=JSON.stringify([ready,reason,s.relaysReady,discovering]);
  if(last!==signature){last=signature;diagnostic?.('coordinate.startup',{ready,reason,restored:startupComplete,relaysReady:s.relaysReady,discovery:discovering});}
  setReady(ready,reason);
 };
 const off=account.subscribe(sync);sync();
 return {sync,restore:async()=>{try{await account.restore();}finally{startupComplete=true;sync();}},dispose:()=>{disposed=true;off();}};
}
