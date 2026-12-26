import {retainedBytes} from '../post/repostEvidence';
import {supportedPost} from '../post/comment';
import type {ProfileInfo} from '../profile/data';
import type {Note} from '../timeline/store';
import {isExpired} from 'rx-nostr';
import {verifiedEvent} from '../nostr/validation';
import {orderPosts} from './pageQuery';
export interface UserPageState{badges?:import("./badges").BadgePage;badgesExpanded?:boolean;warning?:string;info?:ProfileInfo;notes:Note[];until:number;more:boolean;loaded:boolean;cachedAt?:number}
export const USER_CACHE_AGE=15*60_000,USER_CACHE_USERS=8,USER_CACHE_NOTES=300,USER_CACHE_BYTES=4*1024*1024;
const bytes=(state:UserPageState)=>new TextEncoder().encode(JSON.stringify(state)).length+state.notes.reduce((n,e)=>n+retainedBytes(e)-new TextEncoder().encode(JSON.stringify(e)).length,0);
export function readUserPage(cache:Map<string,UserPageState>,key:string,now=Date.now()){
 for(const [id,state] of cache)if(!state.cachedAt||now-state.cachedAt>USER_CACHE_AGE)cache.delete(id);
 const state=cache.get(key);if(!state)return;cache.delete(key);cache.set(key,state);
 return {...state,notes:key.startsWith('#')?state.notes.filter(n=>!isExpired(n)):mergeUserPosts(key,state.notes)};
}
export function saveUserPage(cache:Map<string,UserPageState>,key:string,state:UserPageState){
 cache.delete(key);if(state.notes.length>USER_CACHE_NOTES||bytes(state)>USER_CACHE_BYTES)return;
 cache.set(key,{...state,cachedAt:Date.now()});let total=[...cache.values()].reduce((sum,s)=>sum+bytes(s),0);
 while(cache.size>USER_CACHE_USERS||total>USER_CACHE_BYTES){const first=cache.keys().next().value!;total-=bytes(cache.get(first)!);cache.delete(first);}
}
export function mergeUserPosts(key:string,...groups:readonly Note[][]){return [...new Map(groups.flat().filter(n=>n.pubkey===key&&supportedPost(n,id=>groups.flat().find(e=>e.id===id))&&!isExpired(n)).map(n=>[n.id,n])).values()].sort(orderPosts);}
export async function verifiedUserPosts(key:string,notes:readonly Note[],signal:AbortSignal){const output:Note[]=[];for(const note of notes){if(signal.aborted)break;if(note.pubkey===key&&supportedPost(note,id=>notes.find(e=>e.id===id))&&!isExpired(note)&&await verifiedEvent(note))output.push(note);}return output;}
