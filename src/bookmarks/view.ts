import {setTitle} from '../post/addressTarget';
import {reactionContent} from '../post/reaction';
import {isExpired} from 'rx-nostr';
import type {Lookup} from '../nostr/repository';
import type {Note} from '../timeline/store';
import {referenceLookup,referenceFailure,unsupportedFromError} from '../reference/lookup';
import {articleMarkdown} from '../article/markdown';
import {songCache} from '../song/cache';
import {isSfxSongEvent} from '../song/data';
import {contentWarning} from '../post/contentWarning';
import {eventDisplaySupported} from '../event/data';
import {repostEvidence} from '../post/repostEvidence';
import {repostTarget} from '../post/repost';
import {mediaPostContent} from '../post/mediaPost';
import {coordinateOf} from '../post/coordinate';
import type {Bookmark} from './data';
export interface BookmarkResult {event?:Note;inner?:Note;error?:string;summary?:{text:string;author:string;innerAuthor?:string;masked?:boolean;createdAt:number}}
export function bookmarkText(result:BookmarkResult,muted:(key:string)=>boolean,depth=0):string{
 const e=result.event;if(!e){const s=result.summary;return s?(muted(s.author)||s.innerAuthor&&muted(s.innerAuthor)?'ミュート中のユーザーの投稿です':s.text):result.error??'読み込み中…';}
 if(muted(e.pubkey))return 'ミュート中のユーザーの投稿です';if(contentWarning(e)!==undefined)return '閲覧注意';
 if(!eventDisplaySupported(e))return '未対応のイベントです';
 if(e.kind===6||e.kind===16){if(depth>=1)return 'リポスト';const inner=result.inner??repostEvidence(e);return inner?bookmarkText({event:inner},muted,depth+1):'リポスト（参照先を取得できませんでした）';}
 if(e.kind===7)return reactionContent(e.content);
 if(e.kind===30030)return setTitle(e);
 if(isSfxSongEvent(e))return songCache.get(e)?.title??'sfx-song';
 if(e.kind===30023){const a=articleMarkdown(e);return [a.title,a.plain].filter(Boolean).join('\n');}
 const text=[20,21,22].includes(e.kind)?mediaPostContent(e):e.content;
 return text;
}
/** Per-screen/account cache: at most 100 originals and 2MiB, never persisted or logged. */
export class BookmarkView{
 private mutedCheck:(key:string)=>boolean=()=>false;
 private index=new Map<string,{value:BookmarkResult;bytes:number;until:number}>();private indexBytes=0;capacityReached=false;
 private cache=new Map<string,{value:BookmarkResult;bytes:number;until:number}>();private bytes=0;private lookup:Lookup;private job?:AbortController;private epoch=0;
 constructor(lookup:Lookup){this.lookup=referenceLookup(lookup);}
 get=(row:Bookmark)=>{const entry=this.cache.get(row.key)??this.index.get(row.key);if(!entry)return;if(entry.until<=Date.now()||entry.value.event&&isExpired(entry.value.event)||entry.value.summary?.masked&&!this.mutedCheck(entry.value.summary.author)&&(!entry.value.summary.innerAuthor||!this.mutedCheck(entry.value.summary.innerAuthor))){const c=this.cache.get(row.key),i=this.index.get(row.key);this.bytes-=c?.bytes??0;this.indexBytes-=i?.bytes??0;this.cache.delete(row.key);this.index.delete(row.key);return;}return entry.value;};
 stop=()=>{this.epoch++;this.job?.abort();};
 private async one(row:Bookmark,signal:AbortSignal,muted:(key:string)=>boolean){
  const cached=this.get(row);if(cached)return cached;let value:BookmarkResult;
  try{let event:Note;try{event=this.lookup.peekReference?.(row.reference)??await this.lookup({...row.reference,lowPriority:true},signal);}catch(error){const unsupported=await unsupportedFromError(error,row.reference,signal);if(!unsupported)throw error;event=unsupported;}
   value={event};if(event.kind===6&&!contentWarning(event)&&!muted(event.pubkey)){const r=repostTarget(event);if(r)try{value.inner=await this.lookup({...r,lowPriority:true},signal);}catch{signal.throwIfAborted();}}
  }catch(error){signal.throwIfAborted();value={error:referenceFailure(error,'登録先')};}
  signal.throwIfAborted();const e=value.event,expiry=e?.tags.find(t=>t[0]==='expiration')?.[1],until=Math.min(!e?Date.now()+30000:coordinateOf(row.reference)?Date.now()+60000:Infinity,expiry?Number(expiry)*1000:Infinity);const summary=e?{summary:{text:bookmarkText(value,muted),author:e.pubkey,innerAuthor:(value.inner??repostEvidence(e))?.pubkey,masked:muted(e.pubkey)||!!((value.inner??repostEvidence(e))&&muted((value.inner??repostEvidence(e))!.pubkey)),createdAt:e.created_at}}:{error:value.error};const indexBytes=new TextEncoder().encode(JSON.stringify(summary)).length;if(this.index.size<4096&&this.indexBytes+indexBytes<=2*1024*1024){this.index.set(row.key,{value:summary,bytes:indexBytes,until});this.indexBytes+=indexBytes;}else this.capacityReached=true;
  const bytes=new TextEncoder().encode(JSON.stringify(value)).length;if(bytes<=2*1024*1024){this.cache.set(row.key,{value,bytes,until});this.bytes+=bytes;while(this.cache.size>100||this.bytes>2*1024*1024){const k=this.cache.keys().next().value!;this.bytes-=this.cache.get(k)!.bytes;this.cache.delete(k);}}return value;
 }
 async scan(rows:readonly Bookmark[],limit:number,muted:(key:string)=>boolean,notify:()=>void,search=false){this.mutedCheck=muted;this.stop();const epoch=this.epoch,job=new AbortController();this.job=job;let fetched=0;try{for(const row of rows){if(this.get(row))continue;if(fetched>=limit||search&&this.capacityReached)break;await this.one(row,job.signal,muted);if(epoch!==this.epoch)return;fetched++;notify();}}catch{job.signal.throwIfAborted();}finally{if(this.job===job)this.job=undefined;}}
 clear=()=>{this.stop();this.cache.clear();this.bytes=0;this.index.clear();this.indexBytes=0;this.capacityReached=false;};
}
