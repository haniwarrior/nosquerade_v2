import {allowedMedia,allowedVideo,maxMediaBytes} from './media';
import {blobHash} from './hash';
export {blobHash} from './hash';
import type {Note} from '../timeline/store';
import {verifiedEvent} from '../nostr/validation';
import {IMAGE_SERVERS,type ImageServer} from './settings';
export interface AuthTemplate {kind:number;content:string;created_at:number;tags:string[][]}
export type ImageSigner=(template:AuthTemplate,signal:AbortSignal)=>Promise<unknown>;
export interface UploadedMedia {url:string;hash:string;type:string}
export type UploadMedia=(blob:Blob,server:ImageServer,owner:string,sign:ImageSigner,signal:AbortSignal)=>Promise<UploadedMedia>;
export function authorization(event:Note,server:ImageServer){
 const bytes=new TextEncoder().encode(JSON.stringify(event));let raw='';for(const b of bytes)raw+=String.fromCharCode(b);const base=btoa(raw);
 return 'Nostr '+(server===IMAGE_SERVERS[0]?base.replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''):base);
}
export function validateUpload(value:unknown,blob:Blob,hash:string):UploadedMedia{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('メディア保存先の応答形式が不正です。');
 const v=value as Record<string,unknown>;let url:URL;
 try{if(typeof v.url!=='string'||v.url.length>8192||/[\\\u0000-\u0020\u007f]/.test(v.url))throw Error();url=new URL(v.url);if(!['https:','http:'].includes(url.protocol)||url.username||url.password||!url.hostname)throw Error();}catch{throw Error('メディア保存先から有効なURLが返りませんでした。');}
 if(v.sha256!==undefined&&v.sha256!==hash)throw Error('保存先のメディアハッシュが一致しません。');
 if(v.size!==undefined&&v.size!==blob.size)throw Error('保存先のメディアサイズが一致しません。');
 if(v.type!==undefined&&v.type!==blob.type)throw Error('保存先のメディア形式が一致しません。');
 // Canonical hash paths must agree even if the optional descriptor hash is absent.
 const pathHash=/^\/([a-f0-9]{64})(?:\.[a-z0-9]+)?$/i.exec(url.pathname)?.[1];if(pathHash&&pathHash.toLowerCase()!==hash)throw Error('メディアURLのハッシュが一致しません。');
 return {url:v.url as string,hash,type:blob.type};
}
/** Fixed destination, one PUT, no compatibility retries, no relay publication. */
export const IMAGE_UPLOAD_TIMEOUT=60000,VIDEO_UPLOAD_TIMEOUT=180000;
export function blossomUploader(fetcher:typeof fetch=fetch,timeoutMs?:number):UploadMedia{return async(blob,server,owner,sign,signal)=>{
 if(!IMAGE_SERVERS.includes(server)||!allowedMedia(blob.type)||!blob.size||blob.size>maxMediaBytes(blob.type))throw Error('メディアまたは保存先が不正です。');signal.throwIfAborted();
 const hash=await blobHash(blob,signal);signal.throwIfAborted();const now=Math.floor(Date.now()/1000);
 const template:AuthTemplate={kind:24242,created_at:now-1,content:`メディアを ${new URL(server).hostname} にアップロードします。`,tags:[['t','upload'],['x',hash],['server',new URL(server).hostname],['expiration',String(now+300)]]};
 const signed=await sign(structuredClone(template),signal) as Note;signal.throwIfAborted();
 if(signed?.pubkey!==owner||signed.kind!==template.kind||signed.created_at!==template.created_at||signed.content!==template.content||JSON.stringify(signed.tags)!==JSON.stringify(template.tags)||!await verifiedEvent(signed))throw Error('メディア認証の署名・公開鍵・内容が一致しません。');
 signal.throwIfAborted();if(now+300<=Math.floor(Date.now()/1000)||signed.created_at>=Math.floor(Date.now()/1000))throw Error('メディア認証の期限または端末時刻を確認してください。');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs??(allowedVideo(blob.type)?VIDEO_UPLOAD_TIMEOUT:IMAGE_UPLOAD_TIMEOUT)),combined=AbortSignal.any([signal,controller.signal]);
 try{
  let response:Response;try{response=await fetcher(server+'/upload',{method:'PUT',body:blob,headers:{Authorization:authorization(signed,server),'X-SHA-256':hash,'Content-Type':blob.type},signal:combined,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});}catch{signal.throwIfAborted();throw Error(controller.signal.aborted?'メディアアップロードがタイムアウトしました。保存済みの可能性があります。':'メディアを送信できませんでした（ネットワークまたはCORS）。');}
  if(!response.ok)throw Error(response.status===401?'メディア保存先の認証に失敗しました（HTTP 401）。':response.status===403?'メディア保存先がアップロードを許可していません（HTTP 403）。':`メディア保存先が送信を拒否しました（HTTP ${response.status}）。`);
  const reader=response.body?.getReader();if(!reader)throw Error('メディア保存先の応答が空です。');
  let text='',length=0;const decoder=new TextDecoder();try{while(true){combined.throwIfAborted();const chunk=await reader.read();if(chunk.done)break;length+=chunk.value.byteLength;if(length>65536){await reader.cancel();throw Error('メディア保存先の応答が大きすぎます。');}text+=decoder.decode(chunk.value,{stream:true});}text+=decoder.decode();}finally{reader.releaseLock();}combined.throwIfAborted();
  let value:unknown;try{value=JSON.parse(text);}catch{throw Error('メディア保存先の応答JSONが不正です。');}return validateUpload(value,blob,hash);
 }catch(error){signal.throwIfAborted();if(controller.signal.aborted)throw Error('メディアアップロードがタイムアウトしました。保存済みの可能性があります。');throw error;}finally{clearTimeout(timer);controller.abort();}
};}

export type UploadedImage=UploadedMedia;
export type UploadImage=UploadMedia;
