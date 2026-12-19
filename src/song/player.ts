import type {PrepareSong,PreparedSong} from './forks';
import type {SongScore} from './data';
import {AUDIO_LIMITS,SongSynth,songNotes,type VoiceNote} from './audio';
export type PlaybackStatus='stopped'|'starting'|'playing'|'paused'|'error';
export interface PlaybackState {readonly status:PlaybackStatus;readonly id?:string;readonly author?:string;readonly progress:number;readonly fork?:PreparedSong;readonly error?:string}
interface Session {fork?:PreparedSong;id:string;author:string;score:SongScore;notes:readonly VoiceNote[];start:number;index:number;cycle:number}
interface PlayerOptions {context?:()=>AudioContext;setTimer?:(callback:()=>void,ms:number)=>ReturnType<typeof setTimeout>;clearTimer?:(timer:ReturnType<typeof setTimeout>)=>void}
const idle:PlaybackState=Object.freeze({status:'stopped',progress:0});
/** One owner for audio, timers and immutable playback data, independent of card lifetime. */
export class SongPlayer {
 private preparing?:AbortController;
 private parents=new Set<string>();
 hasMutedParent=(muted:(key:string)=>boolean)=>{for(const author of this.parents)if(muted(author))return true;return false;};
 private state:PlaybackState=idle;private listeners=new Set<()=>void>();private context?:AudioContext;private synth?:SongSynth;private session?:Session;private timer?:ReturnType<typeof setTimeout>;private epoch=0;private transitioning=false;private progressAt=-Infinity;
 constructor(private options:PlayerOptions={}){}
 getSnapshot=()=>this.state;subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};};
 private set(value:PlaybackState){this.state=Object.freeze(value);this.listeners.forEach(listener=>listener());}
 private clearTimer(){if(this.timer!==undefined)(this.options.clearTimer??clearTimeout)(this.timer);this.timer=undefined;}
 private publish(status:PlaybackStatus,error?:string){const session=this.session,c=this.context;const position=session&&c?Math.max(0,c.currentTime-session.start):0;this.set({status,...(session?.fork?{fork:session.fork}:{}),id:session?.id,author:session?.author,progress:session?Math.min(1,(session.score.loop?position%session.score.durationSec:position)/session.score.durationSec):0,...(error?{error}:{})});}
 /** Context creation and resume invocation stay in the original user activation. */
 async play(id:string,author:string,source:SongScore|PrepareSong):Promise<void>{
  if(this.state.id===id&&this.state.status!=='error'){
   if(this.state.status==='paused')return this.resume();
   if(this.state.status==='playing')return this.pause();
   return;
  }
  this.stop();
  const token=++this.epoch;
  try{
   const notes=typeof source==='function'?undefined:songNotes(source);
   const context=(this.options.context??(()=>new AudioContext()))();
   this.context=context;
   this.transitioning=true;
   context.onstatechange=()=>this.contextChanged(context);
   const job=this.preparing=new AbortController();
   this.set({status:'starting',id,author,progress:0});
   if(token!==this.epoch)return;
   const resumed=context.resume();
   let score:SongScore,fork:PreparedSong|undefined;
   if(typeof source==='function'){
    const prepared=source(job.signal,key=>{if(!job.signal.aborted)this.parents.add(key);});
    const [,result]=await Promise.all([resumed,prepared]);
    if(token!==this.epoch)return;
    fork=result;score=result.score;
    if(result.fallback)this.parents.clear();
   }else{score=source;await resumed;}
   if(token!==this.epoch)return;
   if(context.state!=='running')throw Error('音声を開始できませんでした。');
   const index=notes??songNotes(score);
   this.synth=new SongSynth(context);
   this.session={id,author,score,fork,notes:index,start:context.currentTime+AUDIO_LIMITS.lead,index:0,cycle:0};
   this.preparing=undefined;
   this.transitioning=false;this.progressAt=-Infinity;this.publish('playing');
   if(token===this.epoch)this.tick();
  }catch(error){if(token===this.epoch)this.fail(error,id,author);}
 }
 pause=async()=>{
  const context=this.context;if(!context||this.state.status!=='playing'||this.transitioning)return;const token=++this.epoch;this.transitioning=true;this.clearTimer();
  try{await context.suspend();if(token!==this.epoch)return;if(context.state==='running')throw Error('音声を一時停止できませんでした。');this.transitioning=false;this.clearTimer();this.publish('paused');}catch(error){if(token===this.epoch)this.fail(error);}
 };
 resume=():Promise<void>=>{
  const context=this.context;if(!context||!this.session||this.state.status!=='paused'||this.transitioning)return Promise.resolve();const token=++this.epoch;this.transitioning=true;this.publish('starting');
  let operation:Promise<void>;try{operation=context.resume();}catch(error){this.fail(error);return Promise.resolve();}
  return operation.then(()=>{if(token!==this.epoch)return;if(context.state!=='running')throw Error('音声を再開できませんでした。');this.transitioning=false;this.progressAt=-Infinity;this.publish('playing');if(token===this.epoch)this.tick();}).catch(error=>{if(token===this.epoch)this.fail(error);});
 };
 private contextChanged(context:AudioContext){if(context!==this.context||this.transitioning)return;if(this.state.status==='playing'&&context.state!=='running'){this.clearTimer();this.publish('paused');}else if(this.state.status==='paused'&&context.state==='running'){
   // An OS recovery cannot restart frozen scheduled voices without a user gesture.
   this.transitioning=true;try{void context.suspend().then(()=>{if(context===this.context){this.transitioning=false;this.publish('paused');}},error=>{if(context===this.context)this.fail(error);});}catch(error){this.fail(error);}
  }}
 private tick=()=>{
  this.timer=undefined;const s=this.session,c=this.context;if(!s||!c||this.state.status!=='playing')return;
  try{
   const now=c.currentTime;if(c.state!=='running'){this.contextChanged(c);return;}
   if(!s.score.loop&&now>=s.start+s.score.durationSec+0.05){this.stop();return;}
   let work=0;
   while(s.notes.length){
    if(s.index===s.notes.length){if(!s.score.loop)break;s.index=0;s.cycle++;}
    const note=s.notes[s.index],when=s.start+s.cycle*s.score.durationSec+note.at;
    if(when>now+AUDIO_LIMITS.ahead)break;
    if(++work>AUDIO_LIMITS.maxWork)throw Error('演奏処理の上限を超えました。');
    if(when<now-0.005)throw Error('演奏処理が遅延したため停止しました。もう一度再生してください。');
    this.synth!.schedule(note,when);s.index++;
   }
   if(now-this.progressAt>=0.1){this.progressAt=now;this.publish('playing');}if(c===this.context&&this.state.status==='playing')this.timer=(this.options.setTimer??setTimeout)(this.tick,AUDIO_LIMITS.tickMs);
  }catch(error){this.fail(error);}
 };
 /** Returns true only for an actual active/paused session; callers decide whether to notify. */
 stop=():boolean=>{const active=!!this.session||!!this.preparing;this.epoch++;this.preparing?.abort();this.preparing=undefined;this.parents.clear();this.clearTimer();this.transitioning=false;const context=this.context;this.context=undefined;this.synth?.dispose();this.synth=undefined;this.session=undefined;if(context){context.onstatechange=null;try{void context.close().catch(()=>{});}catch{/* Closing an already closed context. */}}this.set(idle);return active;};
 stopEvent=(id:string)=>this.state.id===id?this.stop():false;
 private fail(error:unknown,id=this.session?.id,author=this.session?.author){this.stop();this.set({status:'error',id,author,progress:0,error:error instanceof Error?error.message:'音声を再生できませんでした。'});}
}
export const songPlayer=new SongPlayer();
if(import.meta.hot)import.meta.hot.dispose(()=>songPlayer.stop());
