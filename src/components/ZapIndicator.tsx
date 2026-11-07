import {createContext,useContext,useEffect,useMemo,useRef,useState} from 'react';
import type {Note} from '../timeline/store';
import {zapRecipient,type ZapResult} from '../zap/data';
import type {ZapLookup} from '../zap/repository';
import {watchProfileRange} from '../profile/visible';
export const ZapContext=createContext<ZapLookup|undefined>(undefined);
export function ZapIndicator({target,enabled=true}:{target?:Note;enabled?:boolean}){
 const lookup=useContext(ZapContext),element=useRef<HTMLSpanElement>(null),recipient=useMemo(()=>target?zapRecipient(target):undefined,[target]);
 const key=recipient?JSON.stringify([target?.id,recipient]):'',[result,setResult]=useState<{key:string;value:ZapResult}>();
 useEffect(()=>{if(!enabled||!recipient||!lookup||!element.current)return;let visible=false,alive=true,job:AbortController|undefined,timer:ReturnType<typeof setTimeout>|undefined,version=0;
  const run=()=>{const generation=++version;job?.abort();clearTimeout(timer);setResult(undefined);if(!visible||!alive)return;queueMicrotask(()=>{if(!alive||generation!==version)return;const controller=new AbortController();job=controller;setResult({key,value:{state:'checking'}});void lookup(recipient,controller.signal).then(value=>{if(!alive||controller.signal.aborted)return;setResult({key,value});if(value.state==='supported')timer=setTimeout(()=>setResult(undefined),Math.max(0,value.expiresAt-Date.now()));},()=>{if(alive&&!controller.signal.aborted)setResult({key,value:{state:'error'}});});});};
  const unsubscribe=lookup.subscribe?.(recipient.pubkey,run),off=watchProfileRange(element.current,rank=>{const next=rank<9;if(next!==visible){visible=next;run();}});
  return ()=>{alive=false;version++;unsubscribe?.();off();job?.abort();clearTimeout(timer);};
 },[lookup,recipient,key,enabled]);
 const supported=enabled&&result?.key===key&&result.value.state==='supported';
 return <span ref={element} className="post-action post-action--zap" data-post-action="zap" data-state={supported?'supported':'standard'} style={{visibility:supported?'visible':'hidden'}} aria-hidden={!supported} role={supported?'img':undefined} aria-label={supported?'Zap対応（送金は未実装）':undefined}>{supported?'⚡':''}</span>;
}
