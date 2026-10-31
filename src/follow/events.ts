import {followKeys} from '../account/events';import {validKey} from '../account/preferences';import {verifiedEvent} from '../nostr/validation';import {isExpired} from 'rx-nostr';import type {Note} from '../timeline/store';
export async function validFollow(event:Note|undefined,owner:string){return event&&event.kind===3&&event.pubkey===owner&&await verifiedEvent(event)&&!isExpired(event)?event:undefined;}
export const sameFollows=(a:readonly string[],b:readonly string[])=>JSON.stringify([...new Set(a)].sort())===JSON.stringify([...new Set(b)].sort());
export interface FollowDifference{key:string;follow:boolean;requested?:boolean}
export function followDifferences(a:readonly string[],b:readonly string[],target:string,wanted:boolean):FollowDifference[]{
 const before=new Set(a),after=new Set(b),rows:FollowDifference[]=[];
 for(const key of after)if(!before.has(key))rows.push({key,follow:true});for(const key of before)if(!after.has(key))rows.push({key,follow:false});
 if(after.has(target)!==wanted)rows.push({key:target,follow:wanted,requested:true});else{const existing=rows.find(r=>r.key===target&&r.follow===wanted);if(existing)existing.requested=true;}
 return rows;
}
export function followTemplate(base:Note|undefined,target:string,wanted:boolean,now=Math.floor(Date.now()/1000)){
 if(!validKey(target))throw Error('公開鍵が不正です。');const tags=structuredClone(base?.tags??[]);
 const result=wanted?(tags.some(t=>t[0]==='p'&&t[1]===target)?tags:[...tags,['p',target,'','']]):tags.filter(t=>!(t[0]==='p'&&t[1]===target));
 const created_at=Math.max(now,(base?.created_at??0)+1);if(created_at>now+600)throw Error('フォローリストの時刻を確認してから再試行してください。');
 const value={kind:3 as const,created_at,content:base?.content??'',tags:result};if(new TextEncoder().encode(JSON.stringify(value)).length>512*1024-1024)throw Error('フォローリストのサイズ上限を超えています。');return value;
}
export const wants=(event:Note|undefined,target:string)=>!!event&&followKeys(event).includes(target);
