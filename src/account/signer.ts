import {isExpired} from 'rx-nostr';
import {verifiedEvent} from '../nostr/validation';
import type {Note} from '../timeline/store';
import {extensionCall,type Extension} from './nip07';
export type LoginMethod='nip07'|'nosskey';
export interface Session {method:LoginMethod;pubkey:string}
export interface UnsignedEvent {kind:number;created_at:number;content:string;tags:string[][]}
export interface Signer extends Extension {method:LoginMethod;signEvent(event:UnsignedEvent):Promise<Note>}
/** A provider never receives precomputed identity/signature fields or our mutable template. */
export function toUnsigned(event:UnsignedEvent):UnsignedEvent {
 return {kind:event.kind,created_at:event.created_at,content:event.content,tags:structuredClone(event.tags)};
}
/** NossKey has a 60s SDK timeout, plus up to 15s for lazy initialization. */
export function signerCall<T>(provider:Extension,call:()=>Promise<T>,signal:AbortSignal){
 return extensionCall(call,signal,provider.method==='nosskey'?80000:15000,provider.method==='nosskey');
}
export function createSigner(session:Session,provider:()=>Promise<Extension>,current:()=>boolean):Signer {
 const check=()=>{if(!current())throw Error('認証状態が変更されました。ログインし直してください。');};
 return {
  method:session.method,
  getPublicKey:async()=>{check();if(session.method==='nosskey')return session.pubkey;const key=await (await provider()).getPublicKey();check();return key;},
  signEvent:async input=>{
   check();const unsigned=toUnsigned(input),expected=structuredClone(unsigned),p=await provider();check();
   if(!p.signEvent)throw Error('署名機能が見つかりません。');
   const value=await p.signEvent(unsigned) as Note;check();
   if(value?.pubkey!==session.pubkey)throw Error('署名アカウントが異なります。ログインし直してください。');
   if(value.kind!==expected.kind||value.content!==expected.content||value.created_at!==expected.created_at||JSON.stringify(value.tags)!==JSON.stringify(expected.tags)||isExpired(value)||!await verifiedEvent(value))throw Error('署名結果の公開鍵・本文・ID・署名が一致しません。');
   check();return structuredClone(value);
  },
 };
}
