import {createContext,useContext,useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {Note} from '../timeline/store';
import type {ZapInfo} from '../zap/data';
import type {ZapController} from '../zap/controller';
import {currentKeyboard,focusForInput,modalFocusInput} from '../detail/focus';
import {DEFAULT_ZAP,sats,type ZapSettings} from '../zap/settings';
export const ZapActionContext=createContext<{controller:ZapController;open:(target:Note,info:ZapInfo,custom:boolean,opener:HTMLElement)=>void}|undefined>(undefined);
export function ZapSettingsPanel(){
 const action=useContext(ZapActionContext);return action?<ZapSettingsFields controller={action.controller}/>:null;
}
/** Commit one field against the latest synchronous Preferences-backed snapshot. */
export function saveZapSetting(controller:ZapController,owner:string,key:keyof ZapSettings,raw:string){
 const current=controller.getSnapshot(),value=sats(raw);
 if(current.owner!==owner||current.phase!=='idle'||value===undefined)return;
 if(current.settings?.[key]===value)return;
 controller.saveSettings({...current.settings??DEFAULT_ZAP,[key]:value});
}
function ZapSettingField({controller,owner,field,label,value,disabled}:{controller:ZapController;owner:string;field:keyof ZapSettings;label:string;value:number;disabled:boolean}){
 const [draft,setDraft]=useState(String(value)),[invalid,setInvalid]=useState(false);
 // Only this field's persisted value resets its draft; the other field may still be edited.
 useEffect(()=>{setDraft(String(value));setInvalid(false);},[value]);
 const commit=()=>{if(controller.getSnapshot().owner!==owner)return;setInvalid(sats(draft)===undefined);saveZapSetting(controller,owner,field,draft);};
 return <label>{label}<input type="text" inputMode="numeric" value={draft} disabled={disabled} aria-invalid={invalid||undefined} onChange={e=>{setDraft(e.target.value);setInvalid(false);}} onBlur={commit} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();commit();}}}/>{invalid&&<span role="alert">正の整数（上限100,000,000 sats）を入力してください。</span>}</label>;
}
function ZapSettingsFields({controller}:{controller:ZapController}){
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot),settings=state.settings??DEFAULT_ZAP;
 return <div className="image-settings zap-settings">
 <ZapSettingField key={(state.owner??'')+':default'} controller={controller} owner={state.owner??''} field="defaultSats" label="デフォルトのZap額（sats）" value={settings.defaultSats} disabled={!state.owner||state.phase!=='idle'}/>
 <ZapSettingField key={(state.owner??'')+':warning'} controller={controller} owner={state.owner??''} field="warningSats" label="Zap警告額（sats）" value={settings.warningSats} disabled={!state.owner||state.phase!=='idle'}/>
 <p className="fine-print">警告額を超えた場合は請求書発行前に確認します。最終支払額と手数料は外部ウォレットで確認してください。</p>{state.settingsError&&<p role="alert">{state.settingsError}</p>}</div>;
}
export function ZapModal({controller,opener,onAcquire,onRelease}:{controller:ZapController;opener:HTMLElement;onAcquire:()=>void;onRelease:()=>void}){
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot),dialog=useRef<HTMLDialogElement>(null),close=useRef<HTMLButtonElement>(null),[copyError,setCopyError]=useState('');
 useLayoutEffect(()=>{
  const el=dialog.current!,input=modalFocusInput(el,currentKeyboard()),y=scrollY,owns=document.body.style.position!=='fixed',saved={position:document.body.style.position,top:document.body.style.top,width:document.body.style.width,overflow:document.body.style.overflow};
  onAcquire();if(owns){document.body.style.position='fixed';document.body.style.top=`-${y}px`;document.body.style.width='100%';document.body.style.overflow='hidden';}el.showModal();if(close.current)focusForInput(close.current,input.keyboard());
  return ()=>{const keyboard=input.keyboard();input.dispose();el.close();if(owns){Object.assign(document.body.style,saved);window.scrollTo({top:y,behavior:'instant'});}onRelease();queueMicrotask(()=>{if(opener.isConnected&&!document.querySelector('.zap-modal[open]'))focusForInput(opener,keyboard);});};
 },[opener,onAcquire,onRelease]);
 const busy=['preparing','signing','callback'].includes(state.phase),invoice=state.invoice,expired=invoice?Date.now()>=invoice.expiresAt*1000:false;
 const [expiredNow,setExpired]=useState(false);useEffect(()=>{setExpired(false);if(!invoice)return;const timer=setTimeout(()=>setExpired(true),Math.min(2147483647,Math.max(0,invoice.expiresAt*1000-Date.now())));return ()=>clearTimeout(timer);},[invoice]);
 return <dialog ref={dialog} className="zap-modal" aria-label="Zap" onCancel={e=>{if(e.target!==e.currentTarget)return;e.preventDefault();e.stopPropagation();controller.close();}} onClick={e=>{if(e.target!==e.currentTarget)return;const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)controller.close();}}>
 <header><h2>Zap</h2><button ref={close} type="button" className="close-control" aria-label="Zapを閉じる" onClick={controller.close}>×</button></header>
 {state.phase==='amount'&&<form onSubmit={e=>{e.preventDefault();controller.submit();}}><label>Zap額（sats）<input type="text" inputMode="numeric" value={state.amount} onChange={e=>controller.changeAmount(e.target.value)}/></label><div className="panel-actions"><button type="button" className="button-secondary" onClick={controller.close}>キャンセル</button><button className="button-primary" type="submit">続行</button></div></form>}
 {state.phase==='warning'&&<><p>警告額を超えています。</p><p><strong>{state.amount} sats</strong> → {state.recipientName}</p><p>手数料を含む最終支払額は外部ウォレットで確認してください。</p><div className="panel-actions"><button className="button-secondary" onClick={controller.close}>キャンセル</button><button className="button-primary" onClick={controller.continue}>続行</button></div></>}
 {busy&&<p role="status">{state.phase==='signing'?'署名を確認しています…':state.phase==='callback'?'請求書を取得しています…（自動再試行は行いません）':'受取先と金額を再確認しています…'}</p>}
 {state.error&&<p role="alert">{state.error}</p>}{state.diagnostic&&<details><summary>Zap検証情報</summary><p className="fine-print">ハッシュ値・長さ・キー順だけを表示します。署名済みJSONや請求書本体は含みません。</p><textarea aria-label="Zap検証情報" readOnly rows={12} value={JSON.stringify(state.diagnostic,null,2)}/></details>}
 {state.phase==='ready'&&invoice&&<><p>{state.amount} satsの請求書を取得しました。まだ支払いは確認していません。</p>{expired||expiredNow?<p role="alert">請求書の有効期限が切れています。閉じて改めて操作してください。</p>:<div className="panel-actions"><a className="zap-wallet" href={`lightning:${invoice.pr}`} onClick={e=>{e.stopPropagation();if(Date.now()>=invoice.expiresAt*1000){e.preventDefault();setExpired(true);return;}controller.mark('wallet-requested',invoice.pr);}}>ウォレットで開く</a><button onClick={()=>{void (async()=>{try{if(!navigator.clipboard)throw Error('clipboard unavailable');await navigator.clipboard.writeText(invoice.pr);controller.mark('copied',invoice.pr);}catch{setCopyError('コピーできませんでした。下の請求書を選択してコピーしてください。');}})();}}>請求書をコピー</button></div>}<p className="fine-print">ウォレットが開かない場合は、請求書をコピーして対応ウォレットへ貼り付けてください。</p><textarea aria-label="BOLT11請求書" readOnly value={invoice.pr}/>{copyError&&<p role="alert">{copyError}</p>}{state.notice&&<p role="status">{state.notice}</p>}</>}
 </dialog>;
}
