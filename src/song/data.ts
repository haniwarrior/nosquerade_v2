/** Card-format compatibility only. No event mutation, rendering, transport or audio. */
export type SongWave='square'|'triangle'|'sine'|'sawtooth'|'noise';
export interface SongTrack {readonly wave:SongWave;readonly volume:number;readonly steps:readonly (readonly [number,number])[];readonly beats:number}
export interface SongScore {readonly version:1;readonly bpm:number;readonly loop:boolean;readonly tracks:readonly SongTrack[];readonly beats:number;readonly durationSec:number}
export type SongData={readonly title:string}&({readonly status:'playable';readonly score:SongScore}|{readonly status:'withdrawn'|'invalid'|'unsupported-version'});
export function songIdentifier(event:{kind:number;tags:readonly (readonly string[])[]}):string|undefined{
 if(event.kind!==30078)return;
 const value=event.tags.find(t=>t[0]==='d')?.[1];
 return typeof value==='string'&&value.startsWith('sfx-song/')&&value.slice(9).trim()?value:undefined;
}
export const isSfxSongEvent=(event:{kind:number;tags:readonly (readonly string[])[]})=>songIdentifier(event)!==undefined;
export function songTitle(value:unknown){return typeof value==='string'?Array.from(value.replace(/[\u0000-\u001f\u007f]/g,'').trim()).slice(0,64).join(''):'';}
const waves:readonly SongWave[]=['square','triangle','sine','sawtooth','noise'];
const clamp=(value:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,value));
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function songNoteFrequency(value:string):number|undefined{
 const match=/^([A-G])(#|b)?(-?\d)$/.exec(value.trim());if(!match)return;
 const semitones:Record<string,number>={C:0,D:2,E:4,F:5,G:7,A:9,B:11};
 const midi=12*(Number(match[3])+1)+semitones[match[1]]+(match[2]==='#'?1:match[2]==='b'?-1:0);
 return midi<0||midi>127?undefined:Math.round(440*2**((midi-69)/12)*100)/100;
}
function track(value:unknown):SongTrack|undefined{
 if(!object(value)||!Array.isArray(value.steps))return;
 const wave=waves.includes(value.wave as SongWave)?value.wave as SongWave:'square',volume=clamp(finite(value.volume)?value.volume:0.15,0.01,0.3);
 const steps:(readonly [number,number])[]=[];let rawBeats=0,beats=0;
 const count=Math.min(8192,value.steps.length);
 for(let index=0;index<count;index++){
  const pair=value.steps[index];if(!Array.isArray(pair))continue;
  const frequency=typeof pair[0]==='string'?songNoteFrequency(pair[0]):pair[0],length=pair[1];
  if(!finite(frequency)||!finite(length))continue;
  if(wave!=='noise'&&frequency!==0&&(frequency<20||frequency>8000))continue;
  const rawLength=clamp(length,0.01,32);if(rawBeats+rawLength>4800)break;
  rawBeats+=rawLength;const duration=Math.round(rawLength*1000)/1000;
  steps.push(Object.freeze([wave==='noise'?(frequency>0?1:0):Math.round(frequency*100)/100,duration] as const));beats+=duration;
 }
 // Rounding is deliberately after the compatibility budget, but remains bounded.
 if(!steps.length||beats>4800+steps.length*0.0005+1e-7)return;
 return Object.freeze({wave,volume,steps:Object.freeze(steps),beats});
}
export function normalizeSong(value:unknown,fallback=''):SongData{
 const title=songTitle(object(value)?value.title:undefined)||songTitle(fallback)||'無題の曲';
 const state=(status:'withdrawn'|'invalid'|'unsupported-version'):SongData=>Object.freeze({title,status});
 if(!object(value))return state('invalid');
 if(Array.isArray(value.tracks)&&value.tracks.length===0)return state('withdrawn');
 if(value.version!==undefined&&value.version!==1)return state('unsupported-version');
 if(!Array.isArray(value.tracks))return state('invalid');
 const tracks=value.tracks.slice(0,4).map(track).filter((t):t is SongTrack=>!!t);if(!tracks.length)return state('invalid');
 const bpm=Math.round(clamp(finite(value.bpm)?value.bpm:120,40,300)*10)/10,beats=Math.max(...tracks.map(t=>t.beats));
 return Object.freeze({title,status:'playable',score:Object.freeze({version:1,bpm,loop:value.loop===true,tracks:Object.freeze(tracks),beats,durationSec:beats*60/bpm})});
}
export function parseSong(content:string,fallback=''):SongData{
 try{if(content.length>65536||new TextEncoder().encode(content).length>65536)return normalizeSong(undefined,fallback);return normalizeSong(JSON.parse(content),fallback);}
 catch{return normalizeSong(undefined,fallback);}
}
export function songDuration(seconds:number){const total=Math.max(0,Math.round(seconds));return `${Math.floor(total/60)}:${String(total%60).padStart(2,'0')}`;}
