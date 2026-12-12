import {ZapHashMismatch,zapJsonHash} from './diagnostics';
import {bech32} from '@scure/base';
import type {Note} from '../timeline/store';
import {safeRelayHint} from '../nostr/relayHint';
import {safeZapUrl,zapCoordinate,type ZapInfo} from './data';
import {sats} from './settings';
import {readZapJson} from './repository';
/** Load the established decoder only for invoice handling, with its browser runtime prerequisites. */
export async function invoiceCodec(){
 if(typeof window!=='undefined'){
  if(typeof globalThis.process==='undefined')globalThis.process=(await import('process')).default;
  if(typeof globalThis.Buffer==='undefined')globalThis.Buffer=(await import('buffer')).Buffer;
 }
 return import('bolt11');
}
export function millisats(value:unknown,info:ZapInfo):number {
 const n=sats(value);if(n===undefined)throw Error('正の整数satsを入力してください。');const ms=n*1000;
 if(!Number.isSafeInteger(ms)||ms<info.minSendable||ms>info.maxSendable)throw Error(`送金可能範囲は${Math.ceil(info.minSendable/1000)}〜${Math.floor(info.maxSendable/1000)} satsです。`);return ms;
}
export function receiptRelays(urls:readonly string[]):string[]{const selected:string[]=[];let bytes=0;for(const raw of urls){const u=safeRelayHint(raw);if(!u||selected.includes(u))continue;if(selected.length===8||bytes+u.length>2048)continue;selected.push(u);bytes+=u.length;}if(!selected.length)throw Error('レシート公開先となる安全なreadリレーがありません。');return selected;}
export const lnurlEncode=(endpoint:string)=>bech32.encode('lnurl',bech32.toWords(new TextEncoder().encode(endpoint)),8192);
export function zapRequest(target:Note,recipient:string,amount:number,info:ZapInfo,relays:string[],created_at=Math.floor(Date.now()/1000)) {
 return {kind:9734,created_at,content:'',tags:[['p',recipient],['e',target.id],['k',String(target.kind)],...(zapCoordinate(target)?[['a',zapCoordinate(target)!]]:[]),['amount',String(amount)],['lnurl',lnurlEncode(info.endpoint)],['relays',...relays],['nonce',crypto.randomUUID()]]};
}
export function callbackUrl(info:ZapInfo,event:Note):string {
 const safe=safeZapUrl(info.callback);if(!safe)throw Error('callbackが不正です。');const url=new URL(safe);
 for(const key of [...url.searchParams.keys()])if(['amount','nostr','lnurl'].includes(key.toLowerCase()))url.searchParams.delete(key);
 url.searchParams.set('amount',event.tags.find(t=>t[0]==='amount')![1]);url.searchParams.set('nostr',JSON.stringify(event));url.searchParams.set('lnurl',lnurlEncode(info.endpoint));
 if(url.href.length>32768)throw Error('Zap要求がURLサイズ上限を超えています。');return url.href;
}
export interface Invoice {pr:string;paymentHash:string;descriptionHash:string;expiresAt:number;payee:string}
/** bitcoinjs/bolt11 recovers/verifies the ECDSA signature; re-encoding also rejects malformed tag framing. */
export async function verifyInvoice(pr:unknown,event:Note,amount:number,now?:number,wire?:{requestJson:string;metadata?:string}):Promise<Invoice> {
 const invoice=await verifyDescriptionInvoice(pr,amount,now);
 const requestJson=wire?.requestJson??JSON.stringify(event);
 if(requestJson!==JSON.stringify(event))throw Error('送信したZap要求と検証対象が一致しません。');
 if(invoice.descriptionHash!==zapJsonHash(requestJson))throw new ZapHashMismatch(event,requestJson,invoice.descriptionHash,wire?.metadata);
 return invoice;
}
/** Shared BOLT11 verifier. Historical receipt checks may ignore today's payment deadline, never the hash. */
export async function verifyDescriptionInvoice(pr:unknown,amount:number,now?:number,historical=false):Promise<Invoice> {
 if(typeof pr!=='string'||pr.length>16384||!/^lnbc[0-9]/i.test(pr))throw Error('Bitcoin mainnetのBOLT11請求書ではありません。');
 const {decode,encode}=await invoiceCodec();now??=Math.floor(Date.now()/1000);
 const decoded=decode(pr),one=(name:string)=>{const tags=decoded.tags.filter(t=>t.tagName===name);if(tags.length!==1)throw Error('請求書の必須フィールドが不正です。');return tags[0].data;};
 if(!decoded.complete||decoded.network?.bech32!=='bc'||decoded.millisatoshis!==String(amount)||encode(decoded,false).paymentRequest!==pr.toLowerCase())throw Error('請求書の形式・署名・金額が一致しません。');
 const secret=one('payment_secret');if(typeof secret!=='string'||!/^[0-9a-f]{64}$/.test(secret))throw Error('請求書のpayment secretが不正です。');
 const paymentHash=one('payment_hash'),descriptionHash=one('purpose_commit_hash');if(typeof paymentHash!=='string'||!/^[0-9a-f]{64}$/.test(paymentHash)||typeof descriptionHash!=='string'||!/^[0-9a-f]{64}$/.test(descriptionHash)||decoded.tags.some(t=>t.tagName==='description'))throw Error('請求書のハッシュが不正です。');
 for(const name of ['payment_secret','payee_node_key','feature_bits','min_final_cltv_expiry'])if(decoded.tags.filter(t=>t.tagName===name).length>1)throw Error('請求書のフィールドが重複しています。');
 const features=decoded.tagsObject.feature_bits;if(features?.extra_bits?.has_required)throw Error('未対応の必須請求書機能があります。');
 const expiry=decoded.tags.filter(t=>t.tagName==='expire_time');if(expiry.length>1)throw Error('請求書の期限が不正です。');const seconds=expiry.length?expiry[0].data:3600,timestamp=decoded.timestamp;
 if(typeof seconds!=='number'||!Number.isSafeInteger(seconds)||seconds<=0||!Number.isSafeInteger(timestamp)||timestamp!<=0||timestamp!>now+600)throw Error('請求書の日時が不正です。');
 const expiresAt=timestamp!+seconds;if(!Number.isSafeInteger(expiresAt)||!historical&&expiresAt<=now)throw Error('請求書の有効期限が切れています。');
 if(decoded.tags.some(t=>t.tagName==='payee_node_key')&&BigInt('0x'+decoded.signature!.slice(64))>BigInt('0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0'))throw Error('請求書の署名がlow-S条件に適合しません。');
 if(decoded.tags.filter(t=>t.tagName==='payee_node_key').length>1||!decoded.payeeNodeKey)throw Error('請求書の署名者が不正です。');
 return {pr:pr.toLowerCase(),paymentHash,descriptionHash,expiresAt,payee:decoded.payeeNodeKey};
}
export async function invoiceRequest(info:ZapInfo,event:Note,amount:number,signal:AbortSignal,fetcher:typeof fetch=fetch):Promise<Invoice>{
 const request=structuredClone(event),url=callbackUrl(info,request),requestJson=new URL(url).searchParams.get('nostr')!;
 const combined=AbortSignal.any([signal,AbortSignal.timeout(8000)]),value=await readZapJson(url,combined,fetcher) as Record<string,unknown>;
 combined.throwIfAborted();if(value?.status==='ERROR')throw Error('LNURLサーバーが請求書発行を拒否しました。');return verifyInvoice(value?.pr,request,amount,undefined,{requestJson,metadata:info.metadata});
}
