import type {SongScore,SongWave} from './data';
export const AUDIO_LIMITS=Object.freeze({tracks:8,ahead:0.15,tickMs:25,lead:0.05,maxSources:256,maxWork:512,maxStartsPerWindow:64,window:0.1});
export interface VoiceNote {at:number;duration:number;frequency:number;volume:number;wave:SongWave}
/** Bounded immutable session index; rests advance time without creating sources. */
export function songNotes(score:SongScore):readonly VoiceNote[]{
 const notes:VoiceNote[]=[];
 if(!Number.isFinite(score.durationSec)||score.durationSec<=0||score.tracks.length>AUDIO_LIMITS.tracks)throw Error('演奏データを再生できません。');
 for(const track of score.tracks){let at=0;if(track.steps.length>8192)throw Error('演奏データの上限を超えています。');for(const [frequency,beats] of track.steps){const duration=beats*60/score.bpm;if(frequency>0)notes.push({at,duration,frequency,volume:track.volume,wave:track.wave});at+=duration;}}
 notes.sort((a,b)=>a.at-b.at);
 // Count the loop seam too, including extremely short cycles, before allocating audio nodes.
 const times=notes.map(n=>n.at);if(score.loop&&notes.length){const copies=Math.ceil(AUDIO_LIMITS.window/score.durationSec)+1;if(copies>100||copies*notes.length>65536)throw Error('演奏が過密なため再生できません。');for(let cycle=1;cycle<=copies;cycle++)for(const note of notes)times.push(note.at+cycle*score.durationSec);}
 let left=0;for(let right=0;right<times.length;right++){while(times[right]-times[left]>=AUDIO_LIMITS.window-1e-9)left++;if(right-left+1>AUDIO_LIMITS.maxStartsPerWindow)throw Error('演奏が過密なため再生できません。');}
 return notes;
}
export interface Voice {stop:()=>void}
/** Unity at ordinary levels, capped peaks only; no track-dependent volume changes. */
export function peakCurve(){const curve=new Float32Array(65537);for(let i=0;i<curve.length;i++)curve[i]=Math.max(-0.98,Math.min(0.98,2*i/(curve.length-1)-1));return curve;}
export class SongSynth {
 private voices=new Set<Voice>();private noise?:AudioBuffer;private limiter:WaveShaperNode;
 constructor(private context:BaseAudioContext,private random= Math.random){this.limiter=context.createWaveShaper();this.limiter.curve=peakCurve();this.limiter.connect(context.destination);}
 get active(){return this.voices.size;}
 schedule(note:VoiceNote,when:number){
  if(this.voices.size>=AUDIO_LIMITS.maxSources)throw Error('同時発音数の上限を超えました。');
  const c=this.context,gain=c.createGain(),noise=note.wave==='noise';let source:OscillatorNode|AudioBufferSourceNode;let filter:BiquadFilterNode|undefined;
  if(noise){if(!this.noise){this.noise=c.createBuffer(1,Math.ceil(c.sampleRate*2),c.sampleRate);const samples=this.noise.getChannelData(0);for(let i=0;i<samples.length;i++)samples[i]=this.random()*2-1;}
   const buffer=c.createBufferSource();buffer.buffer=this.noise;buffer.loop=true;source=buffer;filter=c.createBiquadFilter();filter.type='lowpass';filter.frequency.setValueAtTime(4000,when);source.connect(filter);filter.connect(gain);
  }else{const oscillator=c.createOscillator();oscillator.type=note.wave as OscillatorType;oscillator.frequency.setValueAtTime(note.frequency,when);source=oscillator;source.connect(gain);}
  gain.connect(this.limiter);const duration=noise?Math.max(note.duration,0.03):note.duration;
  gain.gain.setValueAtTime(note.volume,when);
  if(noise)gain.gain.exponentialRampToValueAtTime(0.0001,when+duration);else gain.gain.linearRampToValueAtTime(0.0001,when+duration);
  let ended=false;const voice:Voice={stop:()=>{if(ended)return;ended=true;source.onended=null;try{source.stop();}catch{/* Already ended. */}source.disconnect();filter?.disconnect();gain.disconnect();this.voices.delete(voice);}};
  source.onended=voice.stop;this.voices.add(voice);
  try{if(noise)(source as AudioBufferSourceNode).start(when,this.random()*1.5);else source.start(when);source.stop(when+duration+(noise?0.02:0));}catch(error){voice.stop();throw error;}
 }
 dispose(){for(const voice of [...this.voices])voice.stop();this.limiter.disconnect();this.noise=undefined;}
}
