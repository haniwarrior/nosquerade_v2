import {isExpired} from 'rx-nostr';
import {validKey} from '../account/preferences';
import {safeEmojiUrl} from '../post/body';
import {verifiedEvent} from '../nostr/validation';
import type {Note} from '../timeline/store';

export const BADGE_LIMIT=96, BADGE_BATCH=12, SET_LIMIT=8;
const legacy='profile_badges';
export interface BadgeFilter {kinds:number[];authors?:string[];ids?:string[];'#d'?:string[];limit:number}
export interface BadgePair {coordinate:string;issuer:string;d:string;award:string}
export interface Badge extends BadgePair {name:string;description?:string;small?:string;large?:string;version:number;definition:string}
export interface BadgePage {
 owner:string;list:string;created:number;until:number;expires:number;
 pairs:BadgePair[];cursor:number;items:Badge[];partial:boolean;
}
type Read=(filters:BadgeFilter[],signal:AbortSignal)=>Promise<{events:Note[];complete:boolean}>;
const newer=(a:Note,b:Note)=>b.created_at-a.created_at||a.id.localeCompare(b.id);
function identifier(e:Note){
 const tags=e.tags.filter(t=>t[0]==='d');
 return tags.length===1?tags[0][1]:undefined;
}
const coordinate=(e:Note)=>e.kind+':'+e.pubkey+':'+identifier(e);
export function badgeEntries(event:Note,sets=true){
 const entries:(BadgePair|string)[]=[];
 for(let i=0;i<event.tags.length&&entries.length<BADGE_LIMIT;i++){
  const [tag,value]=event.tags[i];
  if(tag!=='a'||!value||value.length>330)continue;
  const match=/^(30008|30009):([0-9a-f]{64}):([^\x00-\x1f\x7f]{1,256})$/.exec(value);
  if(!match)continue;
  const [,kind,issuer,d]=match;
  if(kind==='30008'){
   if(sets&&issuer===event.pubkey)entries.push(d);
   continue;
  }
  const next=event.tags[i+1];
  if(next?.[0]==='e'&&validKey(next[1]))entries.push({coordinate:value,issuer,d,award:next[1]});
 }
 return entries;
}
export function badgeMatches(pair:BadgePair,definition:Note,award:Note,owner:string){
 const refs=award.tags.filter(t=>t[0]==='a');
 return definition.kind===30009&&definition.pubkey===pair.issuer&&identifier(definition)===pair.d&&
  award.kind===8&&award.id===pair.award&&award.pubkey===pair.issuer&&refs.length===1&&
  refs[0][1]===pair.coordinate&&award.tags.some(t=>t[0]==='p'&&t[1]===owner);
}
export function describe(pair:BadgePair,e:Note):Badge{
 const text=(tag:string,max:number)=>e.tags.find(t=>t[0]===tag&&t[1]?.trim())?.[1].trim().slice(0,max);
 const image=e.tags.find(t=>t[0]==='image'&&safeEmojiUrl(t[1]));
 const thumbs=e.tags.filter(t=>t[0]==='thumb').slice(0,32).flatMap(t=>{
  const url=safeEmojiUrl(t[1]),m=/^([1-9]\d{0,4})x([1-9]\d{0,4})$/.exec(t[2]);
  return url?[{url,size:m?Math.max(+m[1],+m[2]):0}]:[];
 }).sort((a,b)=>a.size-b.size);
 const full=safeEmojiUrl(image?.[1]);
 return {...pair,name:text('name',128)??pair.d,description:text('description',2048),
  small:(thumbs.find(t=>t.size>=42)??thumbs.at(-1))?.url??full,large:full??thumbs.at(-1)?.url,
  version:e.created_at,definition:e.id};
}

/** One reader per user page. Only compact display data enters the shared page LRU. */
export class BadgeReader {
 private definitions=new Map<string,Note|undefined>();
 private awards=new Map<string,Note|undefined>();
 private page?:BadgePage;
 private bytes=0;
 constructor(private owner:string,private read:Read){}
 private async fetch(filters:BadgeFilter[],signal:AbortSignal){
  const result=await this.read(filters,signal);
  const events:Note[]=[];
  for(const e of result.events){
   signal.throwIfAborted();
   if(e.tags.length>1024||isExpired(e)||!await verifiedEvent(e))continue;
   this.bytes+=new TextEncoder().encode(JSON.stringify(e)).length;
   if(this.bytes>4*1024*1024)return {events:events.sort(newer),complete:false};
   events.push(e);
  }
  signal.throwIfAborted();
  return {events:events.sort(newer),complete:result.complete&&events.length===result.events.length};
 }
 async load(count:number,signal:AbortSignal,cache?:BadgePage):Promise<BadgePage|undefined>{
  signal.throwIfAborted();
  const owner=this.owner;
  if(cache?.owner!==owner||cache.expires<=Date.now())cache=undefined;
  if(this.page&&(this.page.until<=Date.now()||this.page.expires<=Date.now())){
   this.page=undefined;this.definitions.clear();this.awards.clear();this.bytes=0;
  }
  if(!this.page&&cache&&cache.until>Date.now())this.page=cache;
  if(!this.page){
   const lists=await this.fetch([{kinds:[10008],authors:[owner],limit:3},{kinds:[30008],authors:[owner],'#d':[legacy],limit:3}],signal);
   const root=lists.events.find(e=>e.pubkey===owner&&(e.kind===10008||e.kind===30008&&identifier(e)===legacy));
   if(!root){
    if(cache||!lists.complete||lists.events.length)return cache;
    // Confirmed absence has a short TTL. A failed read never creates a negative entry.
    return this.page={owner,list:'',created:0,until:Date.now()+60000,expires:Number.MAX_SAFE_INTEGER,
      pairs:[],cursor:0,items:[],partial:false};
   }
   if(cache?.list&&(cache.created>root.created_at||cache.created===root.created_at&&cache.list<root.id))return cache;
   const entries=badgeEntries(root,root.kind===10008);
   const names=[...new Set(entries.filter((x):x is string=>typeof x==='string'))].slice(0,SET_LIMIT);
   const sets=names.length?await this.fetch(names.map(d=>({authors:[owner],kinds:[30008],'#d':[d],limit:2})),signal):{events:[],complete:true};
   const pairs:BadgePair[]=[],used=new Set<string>();
   const sources=[root];
   for(const entry of entries){
    if(typeof entry!=='string')pairs.push(entry);
    else if(names.includes(entry)&&!used.has(entry)){
     used.add(entry);
     const set=sets.events.find(e=>e.pubkey===owner&&e.kind===30008&&identifier(e)===entry);
     if(set){sources.push(set);for(const p of badgeEntries(set,false))if(typeof p!=='string')pairs.push(p);}
     else if(!sets.complete&&cache?.list===root.id)return cache;
    }
    if(pairs.length>=BADGE_LIMIT)break;
   }
   this.page={owner,list:root.id,created:root.created_at,until:Date.now()+300000,expires:expiry(sources),
    pairs:pairs.slice(0,BADGE_LIMIT),items:[],cursor:0,partial:!lists.complete||!sets.complete};
  }
  const page=this.page,items=[...page.items],seen=new Set(items.map(b=>b.coordinate));
  let cursor=page.cursor,expires=page.expires,partial=page.partial;
  while(this.bytes<=4*1024*1024&&cursor<page.pairs.length&&items.length<count){
   const batch=page.pairs.slice(cursor,cursor+Math.min(BADGE_BATCH,Math.max(6,count-items.length)));
   cursor+=batch.length;
   const wanted=batch.filter(p=>!seen.has(p.coordinate));
   const defs=new Map(wanted.filter(p=>!this.definitions.has(p.coordinate)).map(p=>[p.coordinate,p]));
   const ids=[...new Set(wanted.map(p=>p.award).filter(id=>!this.awards.has(id)))];
   const filters:BadgeFilter[]=[...defs.values()].map(p=>({authors:[p.issuer],kinds:[30009],'#d':[p.d],limit:2}));
   if(ids.length)filters.push({kinds:[8],ids,limit:ids.length});
   if(filters.length){
    const result=await this.fetch(filters,signal);
    partial ||= !result.complete;
    for(const key of defs.keys())this.definitions.set(key,result.events.find(e=>e.kind===30009&&identifier(e)!==undefined&&coordinate(e)===key));
    for(const id of ids)this.awards.set(id,result.events.find(e=>e.kind===8&&e.id===id));
   }
   for(const p of wanted){
    if(seen.has(p.coordinate))continue;
    const def=this.definitions.get(p.coordinate),award=this.awards.get(p.award);
    if(!def||!award){
     const held=cache?.items.find(b=>b.coordinate===p.coordinate&&b.award===p.award);
     if(held&&partial){items.push(held);seen.add(p.coordinate);expires=Math.min(expires,cache!.expires);}
     continue;
    }
    if(!badgeMatches(p,def,award,owner))continue;
    seen.add(p.coordinate);
    expires=Math.min(expires,expiry([def,award]));
    const held=cache?.items.find(b=>b.coordinate===p.coordinate&&b.award===p.award);
    items.push(held&&(held.version>def.created_at||held.version===def.created_at&&held.definition<def.id)?held:describe(p,def));
   }
  }
  return this.page={...page,items,cursor,expires,partial};
 }
}
function expiry(events:Note[]){
 return Math.min(Number.MAX_SAFE_INTEGER,...events.flatMap(e=>e.tags.filter(t=>t[0]==='expiration'&&/^\d+$/.test(t[1])).map(t=>Number(t[1])*1000)));
}
