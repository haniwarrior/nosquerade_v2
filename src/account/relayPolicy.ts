import {isExpired} from 'rx-nostr';
import {verifiedEvent} from '../nostr/validation';
import {serverRelays} from './events';
import {validateSettings,type RelaySetting} from './relays';
import {DEFAULT_RELAYS,MAX_EVENT_BYTES} from '../nostr/config';
import type {Note} from '../timeline/store';
export type RelayMode='app'|'nip65';
export interface RelayPolicy {version:1;mode:RelayMode;app?:RelaySetting[];event?:Note}
export function editableRelays(value:unknown):RelaySetting[]{const rows=validateSettings(value);if(rows.some(r=>!r.read&&!r.write))throw Error('ReadとWriteの両方がOFFのリレーは削除するか、どちらかをONにしてください。');return rows;}
export const readRelayFingerprint=(value:readonly RelaySetting[])=>JSON.stringify(value.filter(r=>r.read).map(r=>r.url).sort());
export const relayFingerprint=(value:readonly RelaySetting[])=>JSON.stringify([...value].sort((a,b)=>a.url.localeCompare(b.url)));
export function relayTags(value:unknown):string[][]{return [...editableRelays(value)].sort((a,b)=>a.url.localeCompare(b.url)).map(r=>['r',r.url,...(r.read&&r.write?[]:[r.read?'read':'write'])]);}
export async function validRelayEvent(event:unknown,owner:string):Promise<Note|undefined>{const e=event as Note;if(e?.kind!==10002||e.pubkey!==owner||!await verifiedEvent(e)||isExpired(e))return;const parsed=serverRelays(e);if(parsed.excluded&&!parsed.relays.length)return;return e;}
export function relayTemplate(value:unknown,previous?:Note){const tags=relayTags(value),created_at=Math.max(Math.floor(Date.now()/1000),(previous?.created_at??0)+1);if(created_at>Math.floor(Date.now()/1000)+600)throw Error('既存リレーリストの日時が未来にあるため、時刻を確認してから保存してください。');const base={kind:10002,content:'',created_at,tags};if(new TextEncoder().encode(JSON.stringify(base)).length>MAX_EVENT_BYTES-1024)throw Error('リレーリストがイベントのサイズ上限を超えています。');return base;}
/** Three discovery defaults + fair old/new/read candidates; at most twelve targets. */
export function relayPublishTargets(current:readonly RelaySetting[],next:readonly RelaySetting[]):string[]{
 const result=new Set<string>(DEFAULT_RELAYS);const lists=[current.filter(r=>r.write),next.filter(r=>r.write),current.filter(r=>r.read)];let index=0;
 while(result.size<12&&lists.some(v=>v.length>index)){for(const list of lists){if(result.size>=12)break;if(list[index])result.add(list[index].url);}index++;}return [...result];
}
