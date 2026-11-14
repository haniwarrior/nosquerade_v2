import type {Note} from '../timeline/store';
import type {Invoice} from './payment';
import {validKey,type Preferences} from '../account/preferences';
export const ZAP_HISTORY={count:50,bytes:262144,ttl:7*86400000};
export interface ZapRecord {owner:string;target:string;kind:number;coordinate?:string;recipient:string;request:Note;requestJson?:string;amount:number;endpoint:string;nostrPubkey:string;relays:string[];createdAt:number;deadline:number;invoice?:Invoice;receipt?:Note;verifiedAt?:number;state:'request-signed'|'invoice-issued'|'wallet-requested'|'copied'}
export type ZapHistoryPreferences=Pick<Preferences,'zapHistory'|'saveZapHistory'>;
/** Shallow bounds only; no persisted claim is trusted until cryptographic restoration. */
export function loadZapHistory(preferences:ZapHistoryPreferences,owner:string,now=Date.now()):ZapRecord[]{
 const raw=preferences.zapHistory(owner);if(!Array.isArray(raw))return [];
 const rows:ZapRecord[]=[];let bytes=2;
 for(const row of raw.slice(0,50)){
  if(!row||row.owner!==owner||!validKey(row.target)||!validKey(row.request?.id)||!Number.isSafeInteger(row.createdAt)||row.createdAt>now||row.createdAt<=now-ZAP_HISTORY.ttl)continue;
  const copy={...structuredClone(row),deadline:row.createdAt+ZAP_HISTORY.ttl} as ZapRecord;
  const size=new TextEncoder().encode(JSON.stringify(copy)).length+1;if(bytes+size>ZAP_HISTORY.bytes)continue;bytes+=size;rows.push(copy);
 }
 return rows;
}
/** Confirmed proof material wins capacity over new unconfirmed attempts. */
export function writeZapHistory(preferences:ZapHistoryPreferences,owner:string,rows:ZapRecord[]):ZapRecord[]{
 const ordered=[...rows].sort((a,b)=>Number(!!b.receipt)-Number(!!a.receipt)||b.createdAt-a.createdAt),kept:ZapRecord[]=[];let bytes=2;const ids=new Set<string>();
 for(const row of ordered){if(ids.has(row.request.id)||kept.length>=ZAP_HISTORY.count)continue;const size=new TextEncoder().encode(JSON.stringify(row)).length+1;if(bytes+size>ZAP_HISTORY.bytes)continue;bytes+=size;ids.add(row.request.id);kept.push(row);}
 preferences.saveZapHistory(owner,kept);return kept;
}
export function upsertZapRecord(preferences:ZapHistoryPreferences,record:ZapRecord){
 const rows=loadZapHistory(preferences,record.owner),old=rows.find(r=>r.request.id===record.request.id);
 const value={...record,deadline:record.createdAt+ZAP_HISTORY.ttl,receipt:record.receipt??old?.receipt,verifiedAt:record.verifiedAt??old?.verifiedAt};
 const candidates=[value,...rows.filter(r=>r.request.id!==record.request.id)];
 // Do not discard an earlier proof merely to issue another invoice.
 const proofBytes=candidates.filter(r=>r.receipt).reduce((n,r)=>n+new TextEncoder().encode(JSON.stringify(r)).length+1,2);
 if(!value.receipt&&(candidates.filter(r=>r.receipt).length>=50||proofBytes+new TextEncoder().encode(JSON.stringify(value)).length+1>ZAP_HISTORY.bytes))throw Error('Zap照合履歴の容量上限です。既存の確認済み記録を保持するため停止しました。');
 const kept=writeZapHistory(preferences,record.owner,candidates);if(!kept.some(r=>r.request.id===record.request.id))throw Error('Zap記録の容量上限を超えています。');
 return kept;
}
