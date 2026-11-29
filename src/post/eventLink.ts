import type {EventReference} from './reply';
import {bech32} from '@scure/base';
import {safeRelayHint} from '../nostr/relayHint';
export interface EventLink {id:string;relayHints:string[];expectedAuthor?:string;kindHint?:number}
const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
/** NIP-19 TLV decoder shared by page URLs and existing Quote/Reference parsing. */
export function decodeEventLink(token:string):EventLink|undefined{
 try{const value=token.replace(/^nostr:/i,'');if(value.length>5000)return;const decoded=bech32.decode(value as `${string}1${string}`,5000),bytes=bech32.fromWords(decoded.words);
  if(decoded.prefix==='note')return bytes.length===32?{id:hex(bytes),relayHints:[]}:undefined;if(decoded.prefix!=='nevent')return;
  const fields=new Map<number,Uint8Array[]>();for(let pos=0;pos<bytes.length;){if(pos+2>bytes.length)return;const type=bytes[pos++],length=bytes[pos++];if(pos+length>bytes.length)return;fields.set(type,[...(fields.get(type)??[]),Uint8Array.from(bytes.slice(pos,pos+length))]);pos+=length;}
  const ids=fields.get(0),authors=fields.get(2),kinds=fields.get(3);if(ids?.length!==1||ids[0].length!==32||authors&&(authors.length!==1||authors[0].length!==32)||kinds&&(kinds.length!==1||kinds[0].length!==4))return;
  const relayHints=[...new Set((fields.get(1)??[]).map(v=>{try{return safeRelayHint(new TextDecoder('utf-8',{fatal:true}).decode(v));}catch{return undefined;}}).filter((v):v is string=>!!v))];
  return {id:hex(ids[0]),relayHints,...(authors?{expectedAuthor:hex(authors[0])}:{}),...(kinds?{kindHint:new DataView(kinds[0].buffer,kinds[0].byteOffset,4).getUint32(0)}:{})};
 }catch{return;}
}

/** Decode identity and untrusted hints without deciding rendering or publishing capability. */
export function decodeEventReference(token:string):EventReference|undefined{
 const link=decodeEventLink(token);if(!link)return;
 return {id:link.id,...(link.relayHints[0]?{relayHint:link.relayHints[0]}:{}),...(link.relayHints.length>1?{relayHints:link.relayHints.slice(0,3)}:{}),...(link.expectedAuthor?{expectedAuthor:link.expectedAuthor}:{}),...(link.kindHint!==undefined?{expectedKind:link.kindHint}:{})};
}
