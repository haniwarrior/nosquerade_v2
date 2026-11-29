import {mentionTargets} from '../post/mention';
import {isExpired} from 'rx-nostr';
import type {Note} from '../timeline/store';
import {replyTarget,type EventReference,isEventId} from '../post/reply';
import {referenceMatches,supportedComment} from '../post/comment';
export type ReplyScope='all'|'following'|'own'|'none';
export interface ReplyFilterSettings {scope:ReplyScope;includeOwn:boolean}
export const DEFAULT_REPLY_FILTER:Readonly<ReplyFilterSettings>=Object.freeze({scope:'all',includeOwn:true});
export function replyFilterSettings(value:unknown):ReplyFilterSettings{
 const v=value as ReplyFilterSettings;return {scope:['all','following','own','none'].includes(v?.scope)?v.scope:'all',includeOwn:typeof v?.includeOwn==='boolean'?v.includeOwn:true};
}
export const inboxEnabled=(s:ReplyFilterSettings)=>s.includeOwn;
export type Known=(id:string)=>Note|undefined;
export interface ReplyRelation {reply:boolean;reference?:EventReference;status:'unknown'|'verified'|'invalid';author?:string}
/** Only the actual direct parent establishes an author, never a participant p tag. */
export function replyRelation(note:Note,known:Known):ReplyRelation{
 const ref=replyTarget(note);if(!ref)return {reply:note.kind===1111,status:note.kind===1111?'invalid':'unknown'};
 if(note.kind===1111&&!supportedComment(note,known))return {reply:true,status:'invalid'};
 let reference=ref;
 if(note.kind===1){const values=note.tags.filter(t=>t[0]==='e'&&t[1]===ref.id).map(t=>t[4]).filter(v=>v!==undefined);if(values.some(v=>!isEventId(v))||new Set(values).size>1)return {reply:true,status:'invalid'};reference={...ref,expectedKind:1,...(values.length?{expectedAuthor:values[0]}:{})};}
 const parent=known(ref.id);
 if(!parent)return {reply:true,reference,status:'unknown'};
 if(isExpired(parent)||!referenceMatches(reference,parent))return {reply:true,status:'invalid',reference};
 return {reply:true,reference,status:'verified',author:parent.pubkey};
}
export function directOwn(note:Note,owner:string|undefined,known:Known){const r=replyRelation(note,known);return !!owner&&r.reply&&r.status==='verified'&&r.author===owner;}
export function showReply(note:Note,owner:string|undefined,authors:ReadonlySet<string>,settings:ReplyFilterSettings,known:Known):boolean{
 const r=replyRelation(note,known);if(!r.reply)return true;
 if(settings.scope==='none'||r.status==='invalid')return false;
 const followed=authors.has(note.pubkey)||note.pubkey===owner;
 if(!followed)return settings.includeOwn&&r.status==='verified'&&r.author===owner;
 if(settings.scope==='all')return true;
 if(r.status!=='verified')return false;
 return settings.scope==='own'?r.author===owner:authors.has(r.author!)||r.author===owner;
}
export const INBOX_HISTORY=100,INBOX_RETAINED=20,INBOX_BYTES=512*1024,PARENT_COUNT=50,PARENT_BYTES=512*1024;
/** Foreign replies never replace more than 20 of the common count/byte budget. */
export function limitForeign(notes:readonly Note[],foreign:(n:Note)=>boolean){let count=0,bytes=0;return notes.filter(n=>{if(!foreign(n))return true;const size=new TextEncoder().encode(JSON.stringify(n)).length;if(count>=INBOX_RETAINED||bytes+size>INBOX_BYTES)return false;count++;bytes+=size;return true;});}

/** Explicit body mentions share the badge parser; p tags alone are never mentions. */
export function ownMention(note:Note,owner?:string){return !!owner&&mentionTargets(note).has(owner);}
export function showMention(note:Note,owner:string|undefined,authors:ReadonlySet<string>,settings:ReplyFilterSettings){
 const targets=mentionTargets(note);if(!targets.size||settings.scope==='none')return false;
 const followed=authors.has(note.pubkey)||note.pubkey===owner;
 if(!followed)return settings.includeOwn&&ownMention(note,owner);
 if(settings.scope==='all')return true;
 return settings.scope==='own'?ownMention(note,owner):[...targets].some(key=>key===owner||authors.has(key));
}
export function showHome(note:Note,owner:string|undefined,authors:ReadonlySet<string>,reply:ReplyFilterSettings,mention:ReplyFilterSettings,known:Known){
 const r=replyRelation(note,known),m=mentionTargets(note).size>0;
 return !r.reply&&!m||r.reply&&showReply(note,owner,authors,reply,known)||m&&showMention(note,owner,authors,mention);
}
export function showInbox(note:Note,owner:string|undefined,authors:ReadonlySet<string>,reply:ReplyFilterSettings,mention:ReplyFilterSettings,known:Known){
 const followed=note.pubkey===owner||authors.has(note.pubkey);
 return directOwn(note,owner,known)&&(reply.includeOwn||followed)||ownMention(note,owner)&&(mention.includeOwn||followed);
}

/** Inbox evidence is independent of the home cache proof budget. */
export const INBOX_COUNT=100,INBOX_CACHE_BYTES=2*1024*1024,INBOX_PARENT_COUNT=100,INBOX_PARENT_BYTES=2*1024*1024;
