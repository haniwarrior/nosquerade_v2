import {safeRelayHint} from '../nostr/relayHint';
import {bech32} from '@scure/base';
import type {EventReference} from './reply';
import type {Note} from '../timeline/store';
export interface Coordinate {kind:number;pubkey:string;identifier:string}
export type DisplayReference=EventReference| (Omit<EventReference,'id'|'address'>&{id?:never;address?:never;coordinate:Coordinate});
export const replaceableKind=(kind:number)=>kind===0||kind===3||kind>=10000&&kind<20000;
export const addressableKind=(kind:number)=>kind>=30000&&kind<40000;
export const validCoordinate=(a:Coordinate)=>Number.isInteger(a.kind)&&(replaceableKind(a.kind)||addressableKind(a.kind))&&/^[0-9a-f]{64}$/.test(a.pubkey)&&typeof a.identifier==='string'&&new TextEncoder().encode(a.identifier).length<=1024&&(!replaceableKind(a.kind)||a.identifier==='')&&new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(new TextEncoder().encode(a.identifier))===a.identifier;
export function parseCoordinate(value:unknown):Coordinate|undefined{if(typeof value!=='string')return;const m=/^(0|[1-9][0-9]*):([0-9a-f]{64}):([\s\S]*)$/.exec(value);if(!m)return;const a={kind:Number(m[1]),pubkey:m[2],identifier:m[3]};return validCoordinate(a)?a:undefined;}
export const coordinateKey=(a:Coordinate)=>`${a.kind}:${a.pubkey}:${a.identifier}`;
export const coordinateOf=(r:DisplayReference):Coordinate|undefined=>'coordinate'in r?r.coordinate:r.address?{kind:30023,...r.address}:undefined;
export const referenceKey=(r:DisplayReference)=>{const a=coordinateOf(r);return a?'a:'+coordinateKey(a):r.id!;};
export function coordinateMatches(a:Coordinate,e:Note){if(!validCoordinate(a)||e.kind!==a.kind||e.pubkey!==a.pubkey)return false;if(replaceableKind(a.kind))return true;const d=e.tags.find(t=>t[0]==='d');return (d?.[1]??'')===a.identifier;}
export function encodeCoordinate(a:Coordinate,relays:readonly string[]=[]){const d=new TextEncoder().encode(a.identifier);if(d.length>255)return;const key=Uint8Array.from(a.pubkey.match(/../g)!,x=>parseInt(x,16));return bech32.encode('naddr',bech32.toWords(Uint8Array.from([0,d.length,...d,2,32,...key,3,4,(a.kind>>>24)&255,(a.kind>>>16)&255,(a.kind>>>8)&255,a.kind&255,...relays.slice(0,3).flatMap(value=>{const url=safeRelayHint(value),b=url?new TextEncoder().encode(url):[];return b.length&&b.length<=255?[1,b.length,...b]:[];})])),5000);}

export const validDisplayReference=(r:DisplayReference)=>{const a=coordinateOf(r);return a?validCoordinate(a):typeof r.id==='string'&&/^[0-9a-f]{64}$/.test(r.id);};

export function selfReference(r:DisplayReference,e:{id?:string;kind?:number;pubkey?:string;tags:unknown}){const a=coordinateOf(r);return a?e.kind===a.kind&&e.pubkey===a.pubkey&&(!addressableKind(a.kind)||(Array.isArray(e.tags)?e.tags.find(t=>Array.isArray(t)&&t[0]==='d')?.[1]??'':'')===a.identifier):r.id===e.id;}
