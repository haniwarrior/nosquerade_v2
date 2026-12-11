import {LookupError} from '../nostr/repository';
import {isExpired} from 'rx-nostr';
import {verifiedEvent} from '../nostr/validation';
import {isUnsupportedEvent,markUnsupportedEvent} from '../event/display';
import {eventDisplaySupported} from '../event/data';
import {referenceMatches} from '../post/comment';
import type {DisplayReference} from '../post/coordinate';
import type {Note} from '../timeline/store';
import type {Lookup} from '../nostr/repository';
const wrappers=new WeakMap<Lookup,Lookup>(),wrapped=new WeakSet<Lookup>();
/** One ID-bound display request; no kind probing, and wrapping twice is a no-op. */
export function referenceLookup(lookup:Lookup):Lookup{
 if(wrapped.has(lookup))return lookup;const known=wrappers.get(lookup);if(known)return known;
 const result:Lookup=Object.assign((...args:Parameters<Lookup>)=>lookup({...args[0],purpose:'reference'},args[1],args[2]),{subscribe:lookup.subscribe,networkRevision:lookup.networkRevision,peekReference:lookup.peekReference?(reference:DisplayReference)=>lookup.peekReference!({...reference,purpose:'reference'}):undefined});
 wrappers.set(lookup,result);wrapped.add(result);return result;
}

/** Never promote a kind hint, invalid original, or an unrelated failure into a card. */
export async function unsupportedFromError(error:unknown,reference:DisplayReference,signal:AbortSignal):Promise<Note|undefined>{
 if(!(error instanceof LookupError)||error.code!=='unsupported'||!error.event)return;
 const event=error.event;if(signal.aborted||error.kind!==event.kind||eventDisplaySupported(event)||isExpired(event)||!referenceMatches({...reference,purpose:'reference'},event))return;
 if(!isUnsupportedEvent(event)&&!await verifiedEvent(event))return;
 if(!signal.aborted)return markUnsupportedEvent(event);
}

/** Distinct failure messages without treating missing/invalid evidence as unsupported. */
export function referenceFailure(error:unknown,label='参照先'){
 if(error instanceof LookupError){
  if(error.code==='not-found')return `${label}の投稿が見つかりませんでした。`;
  if(error.code==='timeout')return `${label}の取得がタイムアウトしました。`;
  if(error.code==='invalid'||error.code==='unsupported')return `${label}のイベントを検証できませんでした。`;
  if(error.code==='busy')return `${label}の取得が混み合っています。しばらくしてから開き直してください。`;
  if(error.reason==='closed')return `${label}の取得に失敗しました。リレーが要求を終了しました。`;
 }
 return `${label}の取得に失敗しました。接続先での閲覧制限や通信状態を確認してください。`;
}
