import {ZapReceiptContext} from '../zap/context';
import {ZapActionContext} from './ZapModal';
import {ReactionPress} from '../reaction/press';
import {createContext,useContext,useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import type {Note} from '../timeline/store';
import {zapRecipient,type ZapResult} from '../zap/data';
import type {ZapLookup} from '../zap/repository';
import {watchProfileRange} from '../profile/visible';
export const ZapContext=createContext<ZapLookup|undefined>(undefined);
export function ZapIndicator({target,enabled=true}:{target?:Note;enabled?:boolean}){
 const receipts=useContext(ZapReceiptContext),lookup=useContext(ZapContext),element=useRef<HTMLElement>(null),recipient=useMemo(()=>target?zapRecipient(target):undefined,[target]);
 const key=recipient?JSON.stringify([target?.id,recipient]):'',[result,setResult]=useState<{key:string;value:ZapResult}>();
 useEffect(()=>{if(!enabled||!recipient||!lookup||!element.current)return;let visible=false,alive=true,job:AbortController|undefined,timer:ReturnType<typeof setTimeout>|undefined,version=0;
  const run=()=>{const generation=++version;job?.abort();clearTimeout(timer);setResult(undefined);if(!visible||!alive)return;queueMicrotask(()=>{if(!alive||generation!==version)return;const controller=new AbortController();job=controller;setResult({key,value:{state:'checking'}});void lookup(recipient,controller.signal).then(value=>{if(!alive||controller.signal.aborted)return;setResult({key,value});if(value.state==='supported')timer=setTimeout(()=>setResult(undefined),Math.max(0,value.expiresAt-Date.now()));},()=>{if(alive&&!controller.signal.aborted)setResult({key,value:{state:'error'}});});});};
  const unsubscribe=lookup.subscribe?.(recipient.pubkey,run),off=watchProfileRange(element.current,rank=>{if(rank===2&&target)receipts?.seeTarget(target.id);const next=rank<9;if(next!==visible){visible=next;run();}});
  return ()=>{alive=false;version++;unsubscribe?.();off();job?.abort();clearTimeout(timer);};
 },[lookup,recipient,key,enabled,receipts,target?.id]);
 const action=useContext(ZapActionContext),snap=useSyncExternalStore(action?.controller.subscribe??(()=>()=>{}),action?.controller.getSnapshot??(()=>undefined),()=>undefined);
 const confirmed=useSyncExternalStore(receipts?.subscribe??(()=>()=>{}),()=>!!target&&!!receipts?.confirmed(target.id,target.kind),()=>!!target&&!!receipts?.confirmed(target.id,target.kind));
 const supported=enabled&&result?.key===key&&result.value.state==='supported';
 const open=(custom:boolean)=>{if(target&&supported&&result?.value.state==='supported'&&element.current)action?.open(target,result.value.info,custom,element.current);};
 const latest=useRef(open);latest.current=open;const press=useRef(new ReactionPress(()=>latest.current(true))).current;
 useEffect(()=>()=>press.cancel(),[press,snap?.owner]);
 const visible=enabled&&(supported||confirmed);
 const shared={className:'post-action post-action--zap','data-post-action':'zap','data-state':confirmed?'confirmed':supported?'supported':'standard',style:{visibility:visible?'visible' as const:'hidden' as const}};
 if(!action)return <span ref={el=>{element.current=el;}} {...shared} aria-hidden={!visible} role={visible?'img':undefined} aria-label={visible?(confirmed?'Zap済み':'Zap対応（送金は未実装）'):undefined}>{visible?'⚡':''}</span>;
 return <button ref={el=>{element.current=el;}} {...shared} type="button" aria-hidden={!visible} tabIndex={visible?0:-1} aria-label={confirmed?(supported?'Zap済み・追加でZapする':'Zap済み（現在は送信できません）'):'Zapする'} aria-description={`${confirmed?'有効なZapレシートを確認済み。':''}${supported?'クリックでデフォルト額、長押しまたはShift+Enterで金額を指定':'現在は追加のZapを送信できません。'}`} disabled={!supported||!snap?.owner||snap.phase!=='idle'}
 onPointerDown={e=>{if(e.button===0&&e.isPrimary)press.down(e.pointerId,e.clientX,e.clientY);}} onPointerMove={e=>{const r=e.currentTarget.getBoundingClientRect();press.move(e.pointerId,e.clientX,e.clientY,e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom);}} onPointerUp={()=>press.up()} onPointerLeave={()=>press.leave()} onPointerCancel={()=>press.cancel()} onContextMenu={e=>e.preventDefault()} onKeyDown={e=>{if(e.key==='Enter'&&e.shiftKey||e.key==='ContextMenu'){e.preventDefault();press.cancel();open(true);}}} onClick={e=>{if(e.detail!==0&&press.suppress)return;open(false);}}>⚡</button>;
}
