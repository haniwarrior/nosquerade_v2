import {validZapCoordinate} from './data';
import {isExpired} from 'rx-nostr';
import {sha256} from '@noble/hashes/sha2.js';
import {bytesToHex,hexToBytes} from '@noble/hashes/utils.js';
import {verifiedEvent} from '../nostr/validation';
import {validKey} from '../account/preferences';
import {safeRelayHint} from '../nostr/relayHint';
import {profileDocument} from '../profile/editing';
import type {Note} from '../timeline/store';
import {safeZapUrl,zapPublicKey} from './data';
import {verifyDescriptionInvoice,lnurlEncode,type Invoice} from './payment';
import {zapJsonHash} from './diagnostics';
import {ZAP_HISTORY,type ZapRecord} from './history';
const fields=['id','pubkey','created_at','kind','content','tags','sig'] as const;
export function sameZapEvent(a:Note,b:Note){return fields.every(key=>JSON.stringify(a[key])===JSON.stringify(b[key]));}
function tag(event:Note,name:string,required=true):string[]|undefined{
 const tags=event.tags.filter(t=>t[0]===name);if(!tags.length&&!required)return;
 if(tags.length!==1||tags[0].length<2)throw Error('ambiguous '+name);return tags[0];
}
function value(event:Note,name:string,required=true):string|undefined{const t=tag(event,name,required);if(t&&t.length!==2)throw Error('invalid '+name);return t?.[1];}
function parsedRequest(raw:string):Note {if(typeof raw!=='string'||new TextEncoder().encode(raw).length>65536)throw Error('description size');profileDocument(raw);return JSON.parse(raw) as Note;}
export interface CheckedZap {record:ZapRecord;invoice?:Invoice}
/** Revalidate local evidence. Historical expiration never authorizes paying an old invoice. */
export async function verifySavedZap(record:ZapRecord,owner:string,now=Date.now()):Promise<CheckedZap>{
 if(record.owner!==owner||!validKey(owner)||!validKey(record.target)||!validKey(record.recipient)||![1,7,8,1068,1111,30023,30030,30078].includes(record.kind)||!zapPublicKey(record.nostrPubkey)||!safeZapUrl(record.endpoint))throw Error('record identity');
 if(!Number.isSafeInteger(record.createdAt)||record.createdAt>now||record.createdAt<=now-ZAP_HISTORY.ttl)throw Error('record retention');
 if(!['request-signed','invoice-issued','wallet-requested','copied'].includes(record.state))throw Error('record state');
 const request=record.request;if(!request||request.kind!==9734||request.pubkey!==owner||request.content!==''||!await verifiedEvent(request)||isExpired(request)||Math.abs(record.createdAt-request.created_at*1000)>600000)throw Error('request signature');
 if(!Number.isSafeInteger(record.amount)||record.amount<1000||record.amount>100_000_000_000||record.amount%1000!==0||value(request,'p')!==record.recipient||value(request,'e')!==record.target||value(request,'k')!==String(record.kind)||value(request,'amount')!==String(record.amount)||value(request,'lnurl')!==lnurlEncode(record.endpoint)||tag(request,'P',false))throw Error('request target');
 if([30023,30030,30078].includes(record.kind)?(!validZapCoordinate(record.coordinate,record.kind)||value(request,'a',false)!==record.coordinate):record.coordinate!==undefined||!!tag(request,'a',false))throw Error('request coordinate');
 if(!Array.isArray(record.relays)||!record.relays.length||record.relays.length>8||record.relays.some(url=>safeRelayHint(url)!==url)||new Set(record.relays).size!==record.relays.length||record.relays.join('').length>2048||JSON.stringify(tag(request,'relays'))!==JSON.stringify(['relays',...record.relays]))throw Error('request relays');
 const raw=record.requestJson??JSON.stringify(request),original=parsedRequest(raw);if(!sameZapEvent(request,original))throw Error('request JSON');
 if(!record.invoice)return {record:{...record,deadline:record.createdAt+ZAP_HISTORY.ttl,requestJson:raw}};
 const invoice=await verifyDescriptionInvoice(record.invoice.pr,record.amount,Math.floor(now/1000),true);
 if(invoice.descriptionHash!==zapJsonHash(raw)||!(['pr','paymentHash','descriptionHash','expiresAt','payee'] as const).every(key=>record.invoice![key]===invoice[key]))throw Error('stored invoice');
 return {record:{...record,deadline:record.createdAt+ZAP_HISTORY.ttl,requestJson:raw},invoice};
}
/** Only a recorded provider's signed assertion, bound to this exact local request and invoice. */
export async function verifyZapReceipt(receipt:Note,record:ZapRecord,owner:string,now=Date.now()):Promise<boolean>{
 try{
  const checked=await verifySavedZap(record,owner,now);if(!checked.invoice||receipt.kind!==9735||receipt.pubkey!==record.nostrPubkey||!await verifiedEvent(receipt)||isExpired(receipt)||receipt.created_at<record.request.created_at-600)return false;
  const expires=value(receipt,'expiration',false);if(expires!==undefined&&(!/^\d+$/.test(expires)||!Number.isSafeInteger(Number(expires))))return false;
  const p=tag(receipt,'p')!,e=tag(receipt,'e')!;if(p.length>4||e.length>4||p[1]!==record.recipient||e[1]!==record.target)return false;
  const sender=value(receipt,'P',false),kind=value(receipt,'k',false),amount=value(receipt,'amount',false),lnurl=value(receipt,'lnurl',false);
  if(sender!==undefined&&sender!==owner||kind!==undefined&&kind!==String(record.kind)||amount!==undefined&&amount!==String(record.amount)||lnurl!==undefined&&lnurl!==lnurlEncode(record.endpoint)||value(receipt,'a',false)!==record.coordinate)return false;
  const relays=tag(receipt,'relays',false);if(relays&&JSON.stringify(relays)!==JSON.stringify(['relays',...record.relays]))return false;
  const description=value(receipt,'description')!,request=parsedRequest(description);
  if(request.kind!==9734||request.pubkey!==owner||!sameZapEvent(request,record.request)||!await verifiedEvent(request)||isExpired(request))return false;
  const pr=value(receipt,'bolt11')!;if(pr.toLowerCase()!==checked.invoice.pr)return false;
  const invoice=await verifyDescriptionInvoice(pr,record.amount,Math.floor(now/1000),true);
  // Hash the exact received string: never JSON.stringify(JSON.parse(description)).
  if(invoice.descriptionHash!==zapJsonHash(description)||invoice.paymentHash!==checked.invoice.paymentHash)return false;
  const preimage=value(receipt,'preimage',false);if(preimage!==undefined&&(!/^[0-9a-f]{64}$/.test(preimage)||bytesToHex(sha256(hexToBytes(preimage)))!==invoice.paymentHash))return false;
  return true;
 }catch{return false;}
}
