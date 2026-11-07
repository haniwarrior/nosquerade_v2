import {sha256} from '@noble/hashes/sha2.js';
import {bytesToHex} from '@noble/hashes/utils.js';
import type {Note} from '../timeline/store';
export const zapJsonHash=(json:string)=>bytesToHex(sha256(new TextEncoder().encode(json)));
/** Hashes/lengths only: no request JSON, signatures, public keys, callback URLs or invoice bodies. */
export interface ZapHashDiagnostic {
 code:'description-hash-mismatch';
 hashRule:'sha256-utf8-decoded-nostr-parameter';
 expectedHash:string;
 invoiceDescriptionHash:string;
 requestBytes:number;
 eventKeyOrder:string[];
 matchesUriEncodedJson:boolean;
 matchesLnurlMetadata?:boolean;
 matchesMetadataPlusJson?:boolean;
}
export class ZapHashMismatch extends Error {
 readonly diagnostic:ZapHashDiagnostic;
 constructor(event:Note,requestJson:string,invoiceHash:string,metadata?:string){
  super('請求書が今回のZapリクエストと一致しません。');
  const known=['id','pubkey','created_at','kind','tags','content','sig'];
  this.diagnostic={code:'description-hash-mismatch',hashRule:'sha256-utf8-decoded-nostr-parameter',expectedHash:zapJsonHash(requestJson),invoiceDescriptionHash:invoiceHash,requestBytes:new TextEncoder().encode(requestJson).length,eventKeyOrder:Object.keys(event).slice(0,32).map(key=>known.includes(key)?key:'<other>'),matchesUriEncodedJson:zapJsonHash(encodeURIComponent(requestJson))===invoiceHash,...(metadata===undefined?{}:{matchesLnurlMetadata:zapJsonHash(metadata)===invoiceHash,matchesMetadataPlusJson:zapJsonHash(metadata+requestJson)===invoiceHash})};
 }
}
