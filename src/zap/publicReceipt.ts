import {targetKind} from '../post/addressTarget';
import {validZapCoordinate} from './data';
import {bech32} from '@scure/base';
import {isExpired} from 'rx-nostr';
import {sha256} from '@noble/hashes/sha2.js';
import {bytesToHex,hexToBytes} from '@noble/hashes/utils.js';
import {verifiedEvent} from '../nostr/validation';
import {profileDocument} from '../profile/editing';
import {profileInfo} from '../profile/data';
import {validKey} from '../account/preferences';
import type {Note} from '../timeline/store';
import type {Lookup} from '../nostr/repository';
import type {ProfileReference} from '../post/body';
import {zapRecipient,zapTarget,zapCoordinate,zapEndpoint,safeZapUrl,zapPublicKey,type ZapInfo} from './data';
import {verifyDescriptionInvoice} from './payment';
import {zapJsonHash} from './diagnostics';
export interface PublicZapProof {version:1;source:'current-public';owner:string;receipt:Note;target:Note;profile:Note;endpoint:string;nostrPubkey:string;observedAt:number}
export interface PublicZapPorts {target:Lookup;recipient:(ref:ProfileReference,signal:AbortSignal)=>Promise<{profile:Note;info:ZapInfo}|undefined>}
export interface PublicZapClaim {request:Note;target:string;recipient:string;kind?:1|7|8|1068|1111|30023|30030|30078;coordinate?:string;endpoint:string;amount:number;requestId:string}
function tag(e:Note,name:string,required=true){const ts=e.tags.filter(t=>t[0]===name);if(!ts.length&&!required)return;if(ts.length!==1||ts[0].length<2)throw Error('ambiguous '+name);return ts[0];}
function scalar(e:Note,name:string,required=true){const t=tag(e,name,required);if(t&&t.length!==2)throw Error('invalid '+name);return t?.[1];}
function expiry(e:Note){const t=scalar(e,'expiration',false);if(t!==undefined&&(!/^\d+$/.test(t)||!Number.isSafeInteger(Number(t))))throw Error('expiration');if(isExpired(e))throw Error('expired');}
/** No local-record assumptions: comments and missing k are valid; no payment path uses this. */
export async function publicZapClaim(receipt:Note,owner:string):Promise<PublicZapClaim>{
 if(!validKey(owner)||receipt?.kind!==9735||!await verifiedEvent(receipt))throw Error('receipt signature');expiry(receipt);
 const raw=scalar(receipt,'description')!;if(new TextEncoder().encode(raw).length>65536)throw Error('description size');profileDocument(raw);const request=JSON.parse(raw) as Note;
 if(request?.kind!==9734||request.pubkey!==owner||!await verifiedEvent(request))throw Error('request signature');expiry(request);
 if(receipt.created_at<request.created_at-600||tag(request,'anon',false))throw Error('unsupported request');
 const e=tag(request,'e')!,p=tag(request,'p')!,re=tag(receipt,'e')!,rp=tag(receipt,'p')!;
 if(e.length>4||p.length>4||re.length>4||rp.length>4||!validKey(e[1])||!validKey(p[1])||e[1]!==re[1]||p[1]!==rp[1])throw Error('target/recipient');
 const relays=tag(request,'relays')!,rr=tag(receipt,'relays',false);if(rr&&JSON.stringify(rr)!==JSON.stringify(relays))throw Error('relays');
 const sender=scalar(receipt,'P',false);if(sender!==undefined&&sender!==owner)throw Error('sender');
 // Private/person zaps remain outside this restoration path.
 if(tag(request,'P',false))throw Error('unsupported sender tag');
 const k=scalar(request,'k',false),rk=scalar(receipt,'k',false);if(k!==undefined&&!['1','7','8','1068','1111','30023','30030','30078'].includes(k)||rk!==undefined&&!['1','7','8','1068','1111','30023','30030','30078'].includes(rk)||k!==undefined&&rk!==undefined&&k!==rk)throw Error('kind');
 const coordinate=scalar(request,'a',false),receiptCoordinate=scalar(receipt,'a',false);if(coordinate!==receiptCoordinate||coordinate!==undefined&&(!validZapCoordinate(coordinate,k===undefined?undefined:Number(k))||rk!==undefined&&!validZapCoordinate(coordinate,Number(rk)))||coordinate===undefined&&(['30023','30030','30078'].includes(k??'')||['30023','30030','30078'].includes(rk??'')))throw Error('coordinate');
 const lnurl=scalar(request,'lnurl')!,decoded=bech32.decode(lnurl as `lnurl1${string}`,8192);if(decoded.prefix!=='lnurl')throw Error('lnurl');const endpoint=safeZapUrl(new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(bech32.fromWords(decoded.words))));if(!endpoint)throw Error('endpoint');
 const rl=scalar(receipt,'lnurl',false);if(rl!==undefined&&rl!==lnurl)throw Error('receipt lnurl');
 const amountTag=scalar(request,'amount',false),receiptAmount=scalar(receipt,'amount',false);
 // NIP-57 permits absent amount; derive it using the established decoder, then run full verification.
 const {invoiceCodec}=await import('./payment');const pr=scalar(receipt,'bolt11')!,codec=await invoiceCodec();if(pr.length>16384)throw Error('invoice size');const amount=Number(codec.decode(pr).millisatoshis);
 if(!Number.isSafeInteger(amount)||amount<1||amount>100_000_000_000||amountTag!==undefined&&(!/^[1-9]\d*$/.test(amountTag)||String(amount)!==amountTag)||receiptAmount!==undefined&&String(amount)!==receiptAmount)throw Error('amount');
 const invoice=await verifyDescriptionInvoice(pr,amount,undefined,true);if(invoice.descriptionHash!==zapJsonHash(raw))throw Error('description hash');
 const preimage=scalar(receipt,'preimage',false);if(preimage!==undefined&&(!/^[0-9a-f]{64}$/.test(preimage)||bytesToHex(sha256(hexToBytes(preimage)))!==invoice.paymentHash))throw Error('preimage');
 return {request,target:e[1],recipient:p[1],coordinate,kind:(coordinate?Number(coordinate.slice(0,coordinate.indexOf(':'))):k===undefined?(rk===undefined?undefined:Number(rk)):Number(k)) as 1|7|8|1068|1111|30023|30030|30078|undefined,endpoint,amount,requestId:request.id};
}
/** Recheck persisted material, never a stored verified flag. HTTPS identity is an observation, not historical proof. */
export async function checkPublicProof(proof:PublicZapProof,owner:string):Promise<PublicZapClaim>{
 if(proof?.version!==1||proof.source!=='current-public'||proof.owner!==owner||!Number.isSafeInteger(proof.observedAt)||proof.observedAt<0||proof.observedAt>Date.now()||!zapPublicKey(proof.nostrPubkey))throw Error('proof');
 const claim=await publicZapClaim(proof.receipt,owner),target=proof.target,profile=proof.profile;
 if(target?.id!==claim.target||zapCoordinate(target)!==claim.coordinate||!await verifiedEvent(target)||!zapTarget(target)||claim.kind!==undefined&&claim.kind!==target.kind||zapRecipient(target)?.pubkey!==claim.recipient)throw Error('target proof');
 if(profile?.kind!==0||profile.pubkey!==claim.recipient||!await verifiedEvent(profile)||isExpired(profile))throw Error('profile proof');
 const info=profileInfo(profile);if(!info||zapEndpoint(info)!==claim.endpoint||proof.endpoint!==claim.endpoint||proof.nostrPubkey!==proof.receipt.pubkey)throw Error('provider proof');
 return {...claim,kind:target.kind as 1|7|8|1068|1111|30023|30030|30078};
}
export async function inspectPublicReceipt(receipt:Note,owner:string,ports:PublicZapPorts,signal:AbortSignal):Promise<PublicZapProof>{
 const claim=await publicZapClaim(receipt,owner);signal.throwIfAborted();
 const target=await ports.target({id:claim.target,expectedKind:claim.kind,...(claim.kind===30023?{purpose:'article' as const}:targetKind(claim.kind)?{purpose:'reference' as const}:{purpose:'display' as const})},signal);signal.throwIfAborted();
 if(!await verifiedEvent(target)||target.id!==claim.target||zapCoordinate(target)!==claim.coordinate||!zapTarget(target)||claim.kind!==undefined&&target.kind!==claim.kind)throw Error('target');
 const recipient=zapRecipient(target);if(recipient?.pubkey!==claim.recipient)throw Error('recipient');
 const current=await ports.recipient(recipient,signal);signal.throwIfAborted();if(!current||current.info.endpoint!==claim.endpoint||current.info.nostrPubkey!==receipt.pubkey)throw Error('current provider');
 const proof:PublicZapProof={version:1,source:'current-public',owner,receipt:structuredClone(receipt),target:structuredClone(target),profile:structuredClone(current.profile),endpoint:current.info.endpoint,nostrPubkey:current.info.nostrPubkey,observedAt:Date.now()};
 await checkPublicProof(proof,owner);signal.throwIfAborted();return proof;
}
