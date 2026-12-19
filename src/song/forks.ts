import {validNext} from './forkTags';
import {isExpired} from 'rx-nostr';
import type {Lookup} from '../nostr/repository';
import {verifiedEvent} from '../nostr/validation';
import {MAX_EVENT_BYTES} from '../nostr/config';
import {contentWarning} from '../post/contentWarning';
import type {Note} from '../timeline/store';
import {songCache} from './cache';
import type {SongData,SongScore,SongTrack} from './data';
import {AUDIO_LIMITS} from './audio';

export const FORK_LIMITS={levels:16,tracks:32,bytes:16*MAX_EVENT_BYTES,timeoutMs:8000} as const;
export interface PreparedSong {score:SongScore;fallback:boolean}
export type PrepareSong=(signal:AbortSignal,watch:(author:string)=>void)=>Promise<PreparedSong>;
const invalid=():never=>{throw Error('フォーク曲を検証できないため再生できません。');};

function combine(chain:SongData[]):SongScore{
 const root=chain.at(-1);
 if(root?.status!=='playable')return invalid();
 const tracks:SongTrack[]=[];
 let beats=0;
 for(const layer of chain.reverse()){
  // An old score already includes the entire prefix. Never append it twice.
  if(layer.legacy){tracks.length=0;beats=0;}
  if(layer.status==='lyrics'){
   if(layer.lyricBeat===undefined||layer.lyricBeat>beats)return invalid();
   continue;
  }
  if(layer.status!=='playable')return invalid();
  for(const track of layer.score.tracks){
   if(tracks.length===AUDIO_LIMITS.tracks)break;
   tracks.push(track);beats=Math.max(beats,track.beats);
  }
 }
 const {bpm,loop}=root.score;
 return Object.freeze({version:1,bpm,loop,beats,durationSec:beats*60/bpm,tracks:Object.freeze(tracks)});
}

async function walk(leaf:Note,lookup:Lookup|undefined,signal:AbortSignal,admit:(author:string)=>void,deadline:number){
 const seen=new Set<string>(),chain:SongData[]=[];
 let remaining=FORK_LIMITS.tracks,embeddedPrefix=false;
 let event=leaf,expected=leaf.id,rootId:string|undefined,bpm:number|undefined,bytes=0;
 for(;;){
  signal.throwIfAborted();
  if(Date.now()>deadline||event?.id!==expected||seen.has(expected))return invalid();
  // The leaf was authenticated before allowing any standalone fallback.
  if(event!==leaf&&!await verifiedEvent(event))return invalid();
  if(isExpired(event))return invalid();
  signal.throwIfAborted();
  bytes+=new TextEncoder().encode(JSON.stringify(event)).length;
  if(bytes>FORK_LIMITS.bytes)return invalid();
  if(event!==leaf){
   if(contentWarning(event)!==undefined)return invalid();
   admit(event.pubkey);
  }
  seen.add(expected);
  const data=songCache.get(event);
  if(!data||data.status!=='playable'&&data.status!=='lyrics'||data.fork===null)return invalid();
  const raw=JSON.parse(event.content);
  if(!Number.isFinite(raw.bpm)||raw.bpm<40||raw.bpm>300||raw.tracks.length>4)return invalid();
  // Count the legacy copy once, but still authenticate all of its ancestors.
  if(!embeddedPrefix){
   remaining-=raw.tracks.length;
   if(remaining<0)return invalid();
   embeddedPrefix=!!data.legacy;
  }
  bpm??=raw.bpm;
  if(bpm!==raw.bpm)return invalid();
  chain.push(data);
  if(!data.fork&&!data.legacy){
   if(raw.collab!==true||(rootId!==undefined&&rootId!==event.id)||Date.now()>deadline)return invalid();
   return combine(chain);
  }
  if(chain.length>=FORK_LIMITS.levels)return invalid();
  const link=data.fork;
  if(link){
   rootId??=link.root;
   if(!validNext(link,rootId,seen))return invalid();
  }
  if(data.legacy){
   if(typeof raw.parent!=='string')return invalid();
   event=JSON.parse(raw.parent);
   expected=link?.parent??event?.id;
  }else{
   if(!link||!lookup)return invalid();
   expected=link.parent;
   event=await lookup({id:expected,expectedKind:30078,purpose:'reference',relayHint:link.hint},signal);
  }
 }
}

/** Only called by a playback gesture. The deadline covers the whole walk, including queue time. */
export function prepareFork(leaf:Note,lookup?:Lookup,muted:(author:string)=>boolean=()=>false,timeoutMs:number=FORK_LIMITS.timeoutMs):PrepareSong{
 return async (signal,watch)=>{
  signal.throwIfAborted();
  if(!await verifiedEvent(leaf)||isExpired(leaf)||muted(leaf.pubkey))return invalid();
  signal.throwIfAborted();
  const own=songCache.get(leaf);
  if(!own)return invalid();
  const job=new AbortController(),abort=()=>job.abort(),deadline=Date.now()+timeoutMs;
  signal.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(abort,timeoutMs);
  const cancelled=new Promise<never>((_,reject)=>job.signal.addEventListener('abort',()=>reject(job.signal.reason),{once:true}));
  try{
   const score=await Promise.race([cancelled,walk(leaf,lookup,job.signal,key=>{
    if(muted(key))return invalid();
    watch(key);
   },deadline)]);
   signal.throwIfAborted();
   return {score,fallback:false};
  }catch{
   signal.throwIfAborted();
   if(own.legacy||own.status!=='playable')return invalid();
   return {score:own.score,fallback:true};
  }finally{
   clearTimeout(timer);signal.removeEventListener('abort',abort);job.abort();
  }
 };
}
