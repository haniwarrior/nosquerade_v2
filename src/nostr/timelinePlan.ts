import {HISTORY_LIMIT} from './config';
export interface RelayLimits {max_message_length?:number;max_subscriptions?:number;max_limit?:number;max_subid_length?:number}
export interface TimelinePart {unfiltered?:boolean;authors:string[];limit:number;genericLimit?:number}
export interface TimelinePlan {parts:TimelinePart[];maxBytes:number;capacity:number;error?:string}
// Transport budgets, not author-count limits. Leave room for Reply/account queries.
export const MAX_TIMELINE_SUBSCRIPTIONS=32;
export const FALLBACK_REQ_BYTES=64*1024;
export const MAX_REQ_BYTES=512*1024;
const nonnegative=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0?n:undefined;
export const timelineFilters=(part:TimelinePart)=>[{kinds:[1,6,1111,1068],...(part.unfiltered?{}:{authors:part.authors}),limit:part.limit},{kinds:[16],...(part.unfiltered?{}:{authors:part.authors}),limit:part.genericLimit??0}];
export const reqBytes=(subId:string,part:TimelinePart)=>new TextEncoder().encode(JSON.stringify(['REQ',subId,...timelineFilters(part)])).length;
export function planTimeline(authors:readonly string[],limits:RelayLimits={},unfiltered=false):TimelinePlan {
  const maxBytes=Math.min(nonnegative(limits.max_message_length)??FALLBACK_REQ_BYTES,MAX_REQ_BYTES);
  const subscriptions=nonnegative(limits.max_subscriptions);
  const capacity=Math.min(MAX_TIMELINE_SUBSCRIPTIONS,subscriptions===undefined?MAX_TIMELINE_SUBSCRIPTIONS:Math.max(0,subscriptions-3));
  // All keys are validated 64-character ASCII hex. Reserve more subId bytes than we use.
  const emptyBytes=reqBytes('f'.repeat(24)+':0',{authors:[],limit:90,genericLimit:10});
  const perPart=Math.floor((maxBytes-emptyBytes+1)/134);
  if(!unfiltered&&!authors.length)return {parts:[],maxBytes,capacity};
  if(!unfiltered&&perPart<1)return {parts:[],maxBytes,capacity,error:`REQサイズ上限${maxBytes}バイトに公開鍵を格納できません。全${authors.length}人がこのリレーでは未購読です。`};
  const count=unfiltered?1:Math.ceil(authors.length/perPart);
  if(unfiltered&&!capacity)return {parts:[],maxBytes,capacity,error:"闇鍋の購読枠がありません。"};
  if(count>capacity)return {parts:[],maxBytes,capacity,error:`全${authors.length}人に${count}購読が必要ですが、利用可能枠は${capacity}です（リレー上限${subscriptions??'未公表'}、アプリ上限32、個別取得・プロフィール用に3枠確保）。このリレーでは全員が未購読です。`};
  const parts:TimelinePart[]=[];
  for(let i=0;i<count;i++)parts.push({...(unfiltered?{unfiltered:true}:{}),authors:unfiltered?[]:authors.slice(i*perPart,(i+1)*perPart),limit:Math.min(Math.floor(90/count)+(i<90%count?1:0),nonnegative(limits.max_limit)??HISTORY_LIMIT),genericLimit:Math.min(Math.floor(10/count)+(i<10%count?1:0),nonnegative(limits.max_limit)??HISTORY_LIMIT)});
  return {parts,maxBytes,capacity};
}
