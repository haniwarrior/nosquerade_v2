import {validCoordinate,type DisplayReference} from './coordinate';
import {bech32} from '@scure/base';
import {safeRelayHint} from '../nostr/relayHint';
export interface EventLink {id:string;relayHints:string[];expectedAuthor?:string;kindHint?:number}
const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
/** Share a fixed event ID and its kind, without author or relay metadata. */
export function encodeEventLink(event:{id:string;kind?:number},relays:readonly string[]=[]):string{
 if(!/^[0-9a-f]{64}$/.test(event.id)||event.kind!==undefined&&(!Number.isInteger(event.kind)||event.kind<0||event.kind>0xffffffff))throw Error('Invalid event identifier');
 const id=Uint8Array.from(event.id.match(/../g)!,part=>parseInt(part,16)),kind=new Uint8Array(4);new DataView(kind.buffer).setUint32(0,event.kind??0);
 return bech32.encode('nevent',bech32.toWords(Uint8Array.from([...(event.kind===undefined?[]:[3,4,...kind]),0,32,...id,...relays.slice(0,3).flatMap(value=>{const url=safeRelayHint(value),bytes=url?new TextEncoder().encode(url):[];return bytes.length&&bytes.length<=255?[1,bytes.length,...bytes]:[];})])),5000);
}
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
export function decodeEventReference(token:string):DisplayReference|undefined{
 const coordinate=decodeAddressReference(token);if(coordinate)return coordinate;
 const link=decodeEventLink(token);if(!link)return;
 return {id:link.id,...(link.relayHints[0]?{relayHint:link.relayHints[0]}:{}),...(link.relayHints.length>1?{relayHints:link.relayHints.slice(0,3)}:{}),...(link.expectedAuthor?{expectedAuthor:link.expectedAuthor}:{}),...(link.kindHint!==undefined?{expectedKind:link.kindHint}:{})};
}

export function decodeAddressReference(token:string):DisplayReference|undefined{try{const decoded=bech32.decode(token.replace(/^nostr:/i,'') as `${string}1${string}`,5000);if(decoded.prefix!=='naddr')return;const bytes=bech32.fromWords(decoded.words),fields=new Map<number,Uint8Array[]>();for(let pos=0;pos<bytes.length;){if(pos+2>bytes.length)return;const t=bytes[pos++],n=bytes[pos++];if(pos+n>bytes.length)return;fields.set(t,[...(fields.get(t)??[]),bytes.slice(pos,pos+n)]);pos+=n;}const d=fields.get(0),p=fields.get(2),k=fields.get(3);if(d?.length!==1||p?.length!==1||p[0].length!==32||k?.length!==1||k[0].length!==4)return;const coordinate={kind:new DataView(k[0].buffer,k[0].byteOffset,4).getUint32(0),pubkey:hex(p[0]),identifier:new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d[0])};if(!validCoordinate(coordinate))return;const hints=[...new Set((fields.get(1)??[]).map(v=>{try{return safeRelayHint(new TextDecoder('utf-8',{fatal:true}).decode(v));}catch{return;}}).filter((v):v is string=>!!v))].slice(0,3);return {coordinate,expectedAuthor:coordinate.pubkey,expectedKind:coordinate.kind,articleMode:coordinate.kind===30023?'latest':undefined,...(hints[0]?{relayHint:hints[0],relayHints:hints}:{})};}catch{return;}}
