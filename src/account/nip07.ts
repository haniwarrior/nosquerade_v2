import {bech32} from '@scure/base';
import {validKey} from './preferences';
export interface EncryptionApi {encrypt?(pubkey:string,plaintext:string):Promise<string>;decrypt?(pubkey:string,ciphertext:string):Promise<string>}
export interface Extension { nip44?:EncryptionApi; nip04?:EncryptionApi; method?:import('./signer').LoginMethod; getPublicKey():Promise<string>; getRelays?():Promise<unknown>; signEvent?(event:{kind:number;content:string;tags:string[][];created_at:number}):Promise<unknown> }
export function npub(pubkey:string){
  if(!validKey(pubkey))throw Error('公開鍵が不正です。');
  return bech32.encode('npub',bech32.toWords(Uint8Array.from(pubkey.match(/../g)!.map(hex=>parseInt(hex,16)))));
}
/** An extension prompt cannot be cancelled. Only its late result is discarded. */
export function extensionCall<T>(call:()=>Promise<T>,signal:AbortSignal,timeoutMs=15000,preserveError=false):Promise<T>{
  return new Promise((resolve,reject)=>{
    if(signal.aborted){reject(new DOMException('Aborted','AbortError'));return;}
    let done=false;
    const finish=(fn:()=>void)=>{if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',cancel);fn();};
    const cancel=()=>finish(()=>reject(new DOMException('Aborted','AbortError')));
    const timer=setTimeout(()=>finish(()=>reject(Error('拡張の応答がタイムアウトしました。'))),timeoutMs);
    signal.addEventListener('abort',cancel,{once:true});
    Promise.resolve().then(call).then(v=>finish(()=>resolve(v)),error=>finish(()=>reject(preserveError?error:Error('拡張へのアクセスが拒否されたか、処理に失敗しました。'))));
  });
}
