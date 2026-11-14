import type {Note} from '../timeline/store';
import {safeRelayHint} from '../nostr/relayHint';
export interface ClientReference {pubkey:string;identifier:string;address:string;relayHint?:string}
export interface ClientTag {name:string;reference?:ClientReference}
/** Conflicting tags remain unattributed; never guess a URL from a name. */
export function clientTag(note:Pick<Note,'kind'|'tags'>):ClientTag|undefined{
 if(note.kind!==1&&note.kind!==6&&note.kind!==16&&note.kind!==30023&&note.kind!==1111)return;
 const tags=note.tags.filter(t=>Array.isArray(t)&&t[0]==='client');
 if(!tags.length)return;
 const unique=new Set(tags.map(t=>JSON.stringify(t)));if(unique.size!==1)return;
 const tag=tags[0],name=tag[1];
 if(typeof name!=='string'||!name.trim()||name.length>256||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(name))return;
 const match=typeof tag[2]==='string'&&/^31990:([0-9a-f]{64}):([^\u0000-\u001f\u007f]{0,512})$/.exec(tag[2]);
 return {name:name.trim(),...(match&&match[0]===tag[2]?{reference:{pubkey:match[1],identifier:match[2],address:tag[2],relayHint:safeRelayHint(tag[3])}}:{})};
}
/** Conservative public-DNS HTTPS policy, shared with relay-hint host validation. */
export function safeClientWebsite(input:unknown):string|undefined{
 if(typeof input!=='string'||input.length>2048||/[\s\\\u0000-\u001f\u007f]/.test(input))return;
 try{const u=new URL(input);if(u.protocol!=='https:'||u.username||u.password||!safeRelayHint(`wss://${u.host}`))return;return u.href;}catch{return;}
}
export function clientWebsite(content:string):string|undefined{
 try{const data=JSON.parse(content);if(data&&typeof data==='object'&&!Array.isArray(data))return safeClientWebsite(data.website);}catch{/* No trustworthy website metadata. */}
}
