import {sha256} from '@noble/hashes/sha2.js';
import {bytesToHex} from '@noble/hashes/utils.js';
import {isExpired} from 'rx-nostr';
import {verifiedEvent} from '../nostr/validation';
import {validPublicKey} from '../profile/nip05';
import {validKey} from '../account/preferences';
import type {Note} from '../timeline/store';
export const MUTE_LIMITS={bytes:64*1024,tags:4096,accounts:3} as const;
export type MuteKind=10000|30000;
export class MuteDataError extends Error {constructor(public code:'invalid'|'limit'){super('Mute data: '+code);}}
export function privateTags(plaintext:string):string[][]{
 if(new TextEncoder().encode(plaintext).length>MUTE_LIMITS.bytes)throw new MuteDataError('limit');
 let value:unknown;try{value=JSON.parse(plaintext);}catch{throw new MuteDataError('invalid');}
 if(!Array.isArray(value))throw new MuteDataError('invalid');
 if(value.length>MUTE_LIMITS.tags)throw new MuteDataError('limit');
 if(!value.every(t=>Array.isArray(t)&&t.every(v=>typeof v==='string')))throw new MuteDataError('invalid');
 return value;
}
export function publicKeys(tags:readonly (readonly string[])[]):string[]{return [...new Set(tags.filter(t=>t[0]==='p'&&validKey(t[1])).map(t=>t[1]))].filter(validPublicKey);}
export async function validMute(value:unknown,owner:string,kind?:MuteKind):Promise<Note|undefined>{
 const e=value as Note;
 if(!validKey(owner)||!e||e.pubkey!==owner||![10000,30000].includes(e.kind)||kind!==undefined&&e.kind!==kind||!Array.isArray(e.tags)||isExpired(e))return;
 if(e.tags.length>MUTE_LIMITS.tags||new TextEncoder().encode(JSON.stringify(e)).length>MUTE_LIMITS.bytes)throw new MuteDataError('limit');
 if(e.kind===30000&&(e.tags.filter(t=>t?.[0]==='d').length!==1||e.tags.find(t=>t?.[0]==='d')?.length!==2||e.tags.find(t=>t?.[0]==='d')?.[1]!=='mute'))return;
 return await verifiedEvent(e)?structuredClone(e):undefined;
}
export class UnsupportedMuteCipher extends Error {constructor(){super('Unsupported mute cipher');}}
export function cipherScheme(content:string):'nip04'|'nip44'{
 if(content.includes('?iv=')){if(!/^[A-Za-z0-9+/]+={0,2}\?iv=[A-Za-z0-9+/]+={0,2}$/.test(content))throw new MuteDataError('invalid');return 'nip04';}
 // NIP-44 v2 authenticated payload. Unknown versions never fall back to NIP-04.
 if(content.startsWith('#'))throw new UnsupportedMuteCipher();
 if(content.length<132||content.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(content))throw new MuteDataError('invalid');
 let decoded:string;try{decoded=atob(content);}catch{throw new MuteDataError('invalid');}
 if(decoded.charCodeAt(0)!==2)throw new UnsupportedMuteCipher();if(decoded.length<99)throw new MuteDataError('invalid');return 'nip44';
}
export function freezeEvent(event:Note):Note{event.tags.forEach(Object.freeze);Object.freeze(event.tags);return Object.freeze(event);}

/** Plaintext is explicitly permitted locally; bind it to one verified signed original. */
export interface DecryptedMuteCache {version:1;eventId:string;createdAt:number;cipherHash:string;tags:readonly (readonly string[])[]}
export const muteCipherHash=(content:string)=>bytesToHex(sha256(new TextEncoder().encode(content)));
export function decryptedMuteCache(event:Note,tags:readonly (readonly string[])[]):DecryptedMuteCache{
 return {version:1,eventId:event.id,createdAt:event.created_at,cipherHash:muteCipherHash(event.content),tags:privateTags(JSON.stringify(tags))};
}
export function readDecryptedMuteCache(value:unknown,event:Note,kind=10000):string[][]{
 if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw new MuteDataError('invalid');
 const c=value as DecryptedMuteCache;
 if(Object.keys(c).sort().join(',')!=='cipherHash,createdAt,eventId,tags,version'||c.version!==1||event.kind!==kind||!event.content||c.eventId!==event.id||c.createdAt!==event.created_at||c.cipherHash!==muteCipherHash(event.content))throw new MuteDataError('invalid');
 cipherScheme(event.content);return privateTags(JSON.stringify(c.tags));
}
