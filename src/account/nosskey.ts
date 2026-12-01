import {NosskeyIframeClient,NosskeyIframeError} from 'nosskey-iframe';
import type {Extension} from './nip07';
import {focusForInput,currentKeyboard} from '../detail/focus';
export const NOSSKEY_URL='https://nosskey.app/#/iframe',READY_TIMEOUT=15000;
export function nosskeyError(error:unknown):{message:string;link:boolean}{
 if(error instanceof NosskeyIframeError){
  const messages:Record<string,string>={NO_KEY:'NossKeyのパスキーが見つからないか、ストレージアクセスが許可されていません。nosskey.appでパスキーを作成・確認してください。',USER_REJECTED:'NossKeyへの要求が拒否されました。',RATE_LIMITED:'NossKeyへの要求が一時的に制限されています。しばらく待ってから再試行してください。',NOT_AUTHORIZED:'NossKeyの利用が許可されていません。接続の承認を確認してください。',UNKNOWN_METHOD:'NossKeyがこの操作に対応していません。',INVALID_REQUEST:'NossKeyへの要求を処理できませんでした。',INTERNAL:'NossKeyで認証・署名に失敗しました。パスキーとブラウザーの状態を確認してください。'};
  return {message:messages[error.code]??'NossKeyで処理に失敗しました。',link:error.code==='NO_KEY'};
 }
 if(error instanceof Error&&error.message.startsWith('Nosskey iframe request timed out'))return {message:'NossKeyの応答がタイムアウトしました。承認画面が残っている場合は閉じてから再試行してください。',link:false};
 return {message:error instanceof Error?error.message:'NossKeyで処理に失敗しました。',link:false};
}
/** Owns one SDK iframe document. Logout/routes never dispose it or its storage grant. */
export function nosskeyHost(factory=(container:HTMLElement)=>new NosskeyIframeClient({iframeUrl:NOSSKEY_URL,container,theme:'neutral-light',lang:'auto'}),readyTimeout=READY_TIMEOUT){
 let promise:Promise<Extension>|undefined,cleanup:(()=>void)|undefined;
 const get=()=>{
  if(typeof window==='undefined')return Promise.reject(Error('NossKeyはブラウザーで利用してください。'));
  promise??=create().catch(error=>{promise=undefined;throw error;});return promise;
 };
 async function create():Promise<Extension>{
  // Native dialog puts the approval UI above existing native dialogs without moving the iframe.
  const overlay=document.createElement('dialog');overlay.className='nosskey-overlay';overlay.setAttribute('aria-label','NossKeyの承認');document.body.append(overlay);
  let client:ReturnType<typeof factory>|undefined,observer:MutationObserver|undefined,restore:(()=>void)|undefined,timer:ReturnType<typeof setTimeout>|undefined;
  overlay.addEventListener('cancel',event=>{event.preventDefault();event.stopPropagation();});
  const sync=()=>{
   const visible=client!.iframe.style.display!=='none';
   if(visible&&!overlay.open){
    const opener=document.activeElement instanceof HTMLElement?document.activeElement:null,y=window.scrollY,keyboard=currentKeyboard(),owns=document.body.style.position!=='fixed';
    const original={position:document.body.style.position,top:document.body.style.top,width:document.body.style.width,overflow:document.body.style.overflow};
    if(owns)Object.assign(document.body.style,{position:'fixed',top:`-${y}px`,width:'100%',overflow:'hidden'});
    restore=()=>{if(owns){Object.assign(document.body.style,original);window.scrollTo({top:y,behavior:'instant'});}if(opener?.isConnected)focusForInput(opener,keyboard);};
    overlay.showModal();
   }else if(!visible&&overlay.open){overlay.close();restore?.();restore=undefined;}
  };
  const dispose=()=>{clearTimeout(timer);observer?.disconnect();overlay.close();restore?.();restore=undefined;client?.destroy();overlay.remove();};
  try{
   client=factory(overlay);client.iframe.title='NossKeyの承認';
   observer=new MutationObserver(sync);observer.observe(client.iframe,{attributes:true,attributeFilter:['style']});sync();
   await Promise.race([client.ready(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('NossKeyの読み込みがタイムアウトしました。接続を確認して再試行してください。')),readyTimeout);})]);clearTimeout(timer);cleanup=dispose;
   const encryption=(scheme:'nip44'|'nip04')=>({encrypt:async(peer:string,input:string)=>{try{return await client![scheme].encrypt(peer,input);}catch(e){throw Object.assign(Error(nosskeyError(e).message),{code:(e as {code?:unknown})?.code});}},decrypt:async(peer:string,input:string)=>{try{return await client![scheme].decrypt(peer,input);}catch(e){throw Object.assign(Error(nosskeyError(e).message),{code:(e as {code?:unknown})?.code});}}});
   return {nip44:encryption('nip44'),nip04:encryption('nip04'),method:'nosskey',getPublicKey:async()=>{try{return await client!.getPublicKey();}catch(e){throw Object.assign(Error(nosskeyError(e).message),{showNosskeyLink:nosskeyError(e).link});}},signEvent:async event=>{try{return await client!.signEvent(event);}catch(e){throw Object.assign(Error(nosskeyError(e).message),{showNosskeyLink:nosskeyError(e).link});}}};
  }catch(error){dispose();throw error;}
 }
 return {get,dispose:()=>{cleanup?.();cleanup=undefined;promise=undefined;}};
}
const host=nosskeyHost();
export const getNosskeyClient=host.get;
export const disposeNosskey=host.dispose;
