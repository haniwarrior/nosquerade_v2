import {isExpired} from 'rx-nostr';
import {bech32} from '@scure/base';
import {lightningAddress} from '../profile/lightning';
import {safeRelayHint} from '../nostr/relayHint';
import {validKey} from '../account/preferences';
import {supportedComment} from '../post/comment';
import {repostTarget} from '../post/repost';
import type {Note} from '../timeline/store';
import type {ProfileReference} from '../post/body';
import type {ProfileInfo} from '../profile/data';
export interface ZapInfo {endpoint:string;callback:string;nostrPubkey:string;minSendable:number;maxSendable:number;metadata:string;commentAllowed?:number}
export type ZapResult={state:'unknown'|'checking'|'unsupported'|'error'}|{state:'supported';info:ZapInfo;expiresAt:number};
/** Reuse the app's public-DNS host restrictions, with HTTPS and no credentials/fragment. */
export function safeZapUrl(raw:unknown):string|undefined{
 if(typeof raw!=='string'||raw.length>4096||/[\s\\\u0000-\u001f\u007f]/.test(raw))return;
 try{const u=new URL(raw);if(u.protocol!=='https:'||u.username||u.password||u.hash||!safeRelayHint('wss://'+u.host)||u.hostname.endsWith('.'))return;return u.href;}catch{return;}
}
export function zapEndpoint(info:ProfileInfo):string|undefined{
 const address=lightningAddress(info.lud16);if(address){const [name,host]=address.split('@');return safeZapUrl(`https://${host}/.well-known/lnurlp/${encodeURIComponent(name)}`);}
 if(typeof info.lud06!=='string'||info.lud06.length>4096)return;
 try{const decoded=bech32.decode(info.lud06 as `lnurl1${string}`,4096);if(decoded.prefix!=='lnurl')return;const url=safeZapUrl(new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(bech32.fromWords(decoded.words))));if(!url)return;const u=new URL(url);if([...u.searchParams.keys()].some(key=>['amount','nostr','lnurl'].includes(key.toLowerCase())))return;return url;}catch{return;}
}
/** A BIP340 key must lift to a secp256k1 point, not merely fit a hex regex. */
export function zapPublicKey(value:unknown):value is string{
 if(typeof value!=='string'||!validKey(value))return false;const p=(1n<<256n)-(1n<<32n)-977n,x=BigInt('0x'+value);if(x>=p)return false;const c=(x*x%p*x+7n)%p;let a=c,b=(p+1n)/4n,y=1n;while(b){if(b&1n)y=y*a%p;a=a*a%p;b>>=1n;}return y*y%p===c;
}
export function zapTarget(note:Note,resolved?:Note):Note|undefined{
 if(isExpired(note))return;
 if(note.kind===6){const ref=repostTarget(note);return ref&&resolved?.id===ref.id&&resolved.kind===1&&!isExpired(resolved)?resolved:undefined;}
 return note.kind===1||note.kind===1111&&supportedComment(note)?note:undefined;
}
export function zapRecipient(note:Note):ProfileReference|undefined{
 if(!(note.kind===1||note.kind===1111&&supportedComment(note)))return;
 const tags=note.tags.filter(t=>t[0]==='zap');if(!tags.length)return validKey(note.pubkey)?{pubkey:note.pubkey}:undefined;
 if(tags.length!==1)return;const tag=tags[0];if(tag.length<3||tag.length>4||!validKey(tag[1]))return;const hint=safeRelayHint(tag[2]);if(!hint)return;
 if(tag.length===4&&(!/^[1-9]\d*$/.test(tag[3])||!Number.isSafeInteger(Number(tag[3]))))return;
 return {pubkey:tag[1],relayHint:hint};
}
export function zapResponse(value:unknown,endpoint:string):ZapInfo|undefined{
 if(!value||typeof value!=='object'||Array.isArray(value))return;const v=value as Record<string,unknown>;
 if(v.tag!=='payRequest'||v.allowsNostr!==true||!zapPublicKey(v.nostrPubkey))return;
 const callback=safeZapUrl(v.callback);if(!callback||!Number.isSafeInteger(v.minSendable)||!Number.isSafeInteger(v.maxSendable)||(v.minSendable as number)<1||(v.maxSendable as number)<(v.minSendable as number)||typeof v.metadata!=='string')return;
 try{const pairs=JSON.parse(v.metadata);if(!Array.isArray(pairs)||!pairs.length||!pairs.every(p=>Array.isArray(p)&&p.length===2&&p.every(x=>typeof x==='string'))||!pairs.some(p=>p[0]==='text/plain'))return;}catch{return;}
 if(v.commentAllowed!==undefined&&(!Number.isSafeInteger(v.commentAllowed)||(v.commentAllowed as number)<0))return;
 return {endpoint,callback,nostrPubkey:v.nostrPubkey,minSendable:v.minSendable as number,maxSendable:v.maxSendable as number,metadata:v.metadata,...(v.commentAllowed!==undefined?{commentAllowed:v.commentAllowed as number}:{})};
}
/** The authenticated initial endpoint delegates to a fresh callback, which may be per-request. */
export function checkedZapRefresh(previous:ZapInfo,current:ZapInfo):ZapInfo {
 const changed=(['endpoint','nostrPubkey'] as const).filter(key=>previous[key]!==current[key]);
 if(changed.length)throw Error(`LNURL受取先情報が変更されています（${changed.join('・')}）。再確認してください。`);
 if(!safeZapUrl(current.endpoint))throw Error('LNURL受取先URLが不正です。');
 const validated=zapResponse({tag:'payRequest',allowsNostr:true,...current},current.endpoint);
 if(!validated)throw Error('再取得したLNURL-pay応答を検証できません。');
 return validated;
}
