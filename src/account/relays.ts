import { DEFAULT_RELAYS } from '../nostr/config';
export interface RelaySetting { url:string; read:boolean; write:boolean }
export type RelaySource='default'|'extension'|'manual';
export const MAX_RELAYS=8;
export const defaultSettings=():RelaySetting[]=>DEFAULT_RELAYS.map(url=>({url,read:true,write:true}));
export function normalizeRelay(input:unknown):string|undefined {
  if(typeof input!=='string') return;
  const value=input.trim();
  if(value.length>2048 || /[\s\\\u0000-\u001f\u007f]/.test(value)) return;
  try {const url=new URL(value);
    if(url.protocol!=='wss:' || !url.hostname || url.username || url.password || url.hash) return;
    return url.pathname==='/'&&!url.search?url.href.slice(0,-1):url.href;
  }catch{return;}
}
export function validateSettings(value:unknown):RelaySetting[] {
  if(!Array.isArray(value)||value.length>MAX_RELAYS)throw Error('接続先は8件以下にしてください。');
  const urls=new Set<string>();
  return value.map(item=>{
    const url=normalizeRelay(item?.url);
    if(!url||typeof item.read!=='boolean'||typeof item.write!=='boolean')throw Error('接続先のWSS URLとread/write設定を確認してください。');
    if(urls.has(url))throw Error('接続先が重複しています。');urls.add(url);
    return {url,read:item.read,write:item.write};
  });
}
export function extensionSettings(value:unknown):RelaySetting[] {
  if(!value||typeof value!=='object'||Array.isArray(value)) return [];
  const map=new Map<string,RelaySetting>();
  for(const [key,flags] of Object.entries(value)) {
    const url=normalizeRelay(key);const f=flags as {read?:unknown;write?:unknown}|null;
    if(url&&f&&typeof f.read==='boolean'&&typeof f.write==='boolean'&&!map.has(url))map.set(url,{url,read:f.read,write:f.write});
    if(map.size>=MAX_RELAYS)break;
  }
  return [...map.values()];
}
