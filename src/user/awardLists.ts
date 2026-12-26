import {isExpired} from 'rx-nostr';
import {verifiedEvent} from '../nostr/validation';
import {awardPair,PENDING} from './award';
import {badgeMatches,type BadgeFilter,type BadgePair} from './badges';
import type {Note} from '../timeline/store';
import {muteCipherHash,cipherScheme} from '../mute/data';

export type Query=(filters:BadgeFilter[],signal:AbortSignal)=>Promise<{events:Note[];complete:boolean;emptyReason?:"invalid"|"partial"|"offline"}>;
export type Changes=Record<string,{held:boolean;at:number}>;
export function mergeChanges(...sources:Changes[]){
 const result:Changes={};
 for(const source of sources){
  if(!source||typeof source!=='object'||Array.isArray(source))throw Error();
  for(const [id,v] of Object.entries(source)){
   if(!/^[a-f0-9]{64}$/.test(id)||typeof v?.held!=='boolean'||!Number.isSafeInteger(v.at)||v.at<0||v.at>Date.now()+600000)throw Error();
   const old=result[id];
   if(!old||old.at<v.at||old.at===v.at&&!v.held)result[id]={held:v.held,at:v.at};
  }
 }
 if(Object.keys(result).length>384)throw Error();
 return result;
}
export const newest=(a:Note,b:Note)=>b.created_at-a.created_at||a.id.localeCompare(b.id);
export function pendingEvent(e:Note){
 return e.kind===30078&&e.tags.length===1&&e.tags[0].length===2&&e.tags[0][0]==='d'&&e.tags[0][1]===PENDING&&cipherScheme(e.content)==='nip44';
}
export type Cache={owner:string;event?:Note;hash?:string;changes:Changes;dirty:boolean};
export function saveCache(cache:Cache){
 const raw=JSON.stringify(cache);
 localStorage.setItem(PENDING+cache.owner,JSON.stringify([raw,muteCipherHash(raw)]));
}
export async function loadCache(owner:string):Promise<Cache>{
 const raw=localStorage.getItem(PENDING+owner);
 if(raw&&raw.length>300000)throw Error();
 if(!raw)return {owner,changes:{},dirty:false};
 const [json,sum]=JSON.parse(raw);
 if(muteCipherHash(json)!==sum)throw Error();
 const c:Cache=JSON.parse(json),e=c.event;
 if(c.owner!==owner||typeof c.dirty!=='boolean'||e&&(!await verifiedEvent(e)||e.pubkey!==owner||!pendingEvent(e)||isExpired(e)||muteCipherHash(e.content)!==c.hash))throw Error();
 return {...c,changes:mergeChanges(c.changes)};
}
export class PendingReadError extends Error {
 constructor(readonly reason:'partial'|'offline'|'invalid'){super(reason);}
}
export async function readList(query:Query,owner:string,privateList:boolean,signal:AbortSignal,held?:Note){
 const filters=privateList?[{authors:[owner],kinds:[30078],'#d':[PENDING],limit:3}]:
  [{authors:[owner],kinds:[10008],limit:3},{authors:[owner],kinds:[30008],'#d':['profile_badges'],limit:3}];
 const r=await query(filters,signal);
 const events:Note[]=[];
 for(const e of r.events){
  if(!await verifiedEvent(e)||e.pubkey!==owner||isExpired(e)||!(privateList?pendingEvent(e):
   e.kind===10008||e.kind===30008&&e.tags.filter(t=>t[0]==='d').length===1&&e.tags.some(t=>t[0]==='d'&&t[1]==='profile_badges')))throw privateList?new PendingReadError('invalid'):Error();
  events.push(e);
 }
 if(!events.length&&!r.complete){
  if(privateList)throw new PendingReadError(r.emptyReason??'offline');
  throw Error();
 }
 if(held&&!isExpired(held))events.push(held);
 signal.throwIfAborted();
 return events.sort(newest)[0] as Note|undefined;
}
export function appendAward(base:Note|undefined,p:BadgePair){
 const tags=base?.tags.filter(t=>base.kind!==30008||t[0]!=='d')??[];
 return {kind:10008,content:base?.content??'',tags:[...tags,['a',p.coordinate],['e',p.award]]};
}
// Inspect the complete source, never infer absence from the profile grid.
export async function membership(query:Query,owner:string,root:Note|undefined,signal:AbortSignal){
 const entries=new Map<string,string[]>(),sets=new Set<string>();
 function scan(e:Note){
  if(e.tags.length>4096)throw Error();
  for(const [i,t] of e.tags.entries()){
   if(t[0]!=='a')continue;
   if(t[1]?.startsWith('30008:')){
    const prefix='30008:'+owner+':';
    if(e!==root||!t[1].startsWith(prefix)||!t[1].slice(prefix.length))throw Error();
    sets.add(t[1].slice(prefix.length));continue;
   }
   if(!t[1]?.startsWith('30009:'))continue;
   const next=e.tags[i+1];
   if(next?.[0]!=='e'||!/^[0-9a-f]{64}$/.test(next[1]))throw Error();
   entries.set(t[1],[...(entries.get(t[1])??[]),next[1]]);
  }
 }
 if(root)scan(root);
 if(sets.size>16)throw Error();
 if(sets.size){
  const r=await query([...sets].map(d=>({authors:[owner],kinds:[30008],'#d':[d],limit:2})),signal);
  let bytes=0;
  for(const d of sets){
   const e=r.events.sort(newest).find(n=>n.kind===30008&&n.pubkey===owner&&n.tags.filter(t=>t[0]==='d').length===1&&n.tags.some(t=>t[0]==='d'&&t[1]===d));
   if(!e||isExpired(e)||!await verifiedEvent(e)||(bytes+=JSON.stringify(e).length)>524288)throw Error();
   scan(e);
  }
 }
 return entries;
}
export async function definition(query:Query,pairs:BadgePair[],signal:AbortSignal){
 const r=await query(pairs.map(p=>({authors:[p.issuer],kinds:[30009],'#d':[p.d],limit:2})),signal);
 const defs=new Map<string,Note>();
 for(const e of r.events.sort(newest)){
  const d=e.tags.filter(t=>t[0]==='d'),key='30009:'+e.pubkey+':'+d[0]?.[1];
  if(e.kind===30009&&d.length===1&&pairs.some(p=>p.coordinate===key)&&!defs.has(key)&&e.tags.length<=1024&&!isExpired(e)&&await verifiedEvent(e))defs.set(key,e);
 }
 return defs;
}
export async function resolveListed(query:Query,owner:string,ids:string[],signal:AbortSignal){
 if(ids.length>12)throw Error();
 const r=await query([{ids,kinds:[8],limit:ids.length}],signal);
 const result:Note[]=[];
 for(const e of r.events)if(ids.includes(e.id)&&!isExpired(e)&&awardPair(e,owner)&&await verifiedEvent(e))result.push(e);
 return result;
}
export function listed(e:Note,def:Note,owner:string,ids:string[],known:Map<string,Note>){
 const p=awardPair(e,owner);
 return !!p&&ids.some(id=>{
  const a=known.get(id);
  return a&&!isExpired(a)&&badgeMatches({...p,award:id},def,a,owner);
 });
}
