import test from 'node:test';import assert from 'node:assert/strict';
import {SongSynth,songNotes,peakCurve,AUDIO_LIMITS} from '../src/song/audio';import {SongPlayer} from '../src/song/player';import {normalizeSong,type SongScore} from '../src/song/data';import {mobileAudioDevice,watchSongLifecycle} from '../src/song/lifecycle';
const score=(tracks:unknown[],extra:Record<string,unknown>={}):SongScore=>{const data=normalizeSong({tracks,...extra});assert.equal(data.status,'playable');return data.status==='playable'?data.score:assert.fail();};
class Param {calls:any[][]=[];setValueAtTime(...v:any[]){this.calls.push(['set',...v]);}linearRampToValueAtTime(...v:any[]){this.calls.push(['linear',...v]);}exponentialRampToValueAtTime(...v:any[]){this.calls.push(['exponential',...v]);}}
class Node {type='';frequency=new Param();gain=new Param();curve?:Float32Array;buffer:any;loop=false;onended:(()=>void)|null=null;starts:number[][]=[];stops:number[]=[];disconnected=false;connected:any[]=[];connect(n:any){this.connected.push(n);return n;}disconnect(){this.disconnected=true;}start(...v:number[]){this.starts.push(v);}stop(time=0){this.stops.push(time);}}
class Context {currentTime=0;sampleRate=100;state='suspended';destination=new Node();onstatechange:(()=>void)|null=null;nodes:Node[]=[];buffers=0;closed=0;failResume=false;failSuspend=false;resumeGate?:Promise<void>;
 node(){const node=new Node();this.nodes.push(node);return node;}createWaveShaper=()=>this.node();createOscillator=()=>this.node();createGain=()=>this.node();createBufferSource=()=>this.node();createBiquadFilter=()=>this.node();createBuffer=(_channels:number,size:number)=>{this.buffers++;return {getChannelData:()=>new Float32Array(size)};};
 resume=async()=>{if(this.failResume)throw Error('resume rejected');if(this.resumeGate)await this.resumeGate;this.state='running';this.onstatechange?.();};suspend=async()=>{if(this.failSuspend)throw Error('suspend rejected');this.state='suspended';this.onstatechange?.();};close=async()=>{this.closed++;this.state='closed';};asAudio(){return this as unknown as AudioContext;}}
function harness(){const contexts:Context[]=[],pending=new Map<number,()=>void>();let next=0;const player=new SongPlayer({context:()=>{const c=new Context();contexts.push(c);return c.asAudio();},setTimer:fn=>{pending.set(++next,fn);return next as unknown as ReturnType<typeof setTimeout>;},clearTimer:id=>{pending.delete(id as unknown as number);}});return {player,contexts,pending,advance(time:number){contexts.at(-1)!.currentTime=time;const jobs=[...pending.values()];pending.clear();jobs.forEach(fn=>fn());}};}
const settle=async()=>{await Promise.resolve();await Promise.resolve();await Promise.resolve();};
test('all five voices preserve exact envelopes, pitch, gain, filter, noise buffer reuse and explicit graph cleanup',()=>{
 const c=new Context(),synth=new SongSynth(c.asAudio(),()=>0.75);
 for(const wave of ['square','triangle','sine','sawtooth','noise'] as const)synth.schedule({at:0,duration:0.01,frequency:440,volume:0.15,wave},1);
 const sources=c.nodes.filter(n=>n.starts.length);assert.equal(sources.length,5);for(let i=0;i<4;i++){assert.deepEqual(sources[i].starts,[[1]]);assert.deepEqual(sources[i].stops,[1.01]);assert.deepEqual(sources[i].frequency.calls,[['set',440,1]]);const gain=sources[i].connected[0] as Node;assert.deepEqual(gain.gain.calls,[['set',0.15,1],['linear',0.0001,1.01]]);}
 const noise=sources[4],filter=noise.connected[0] as Node;assert.equal(noise.loop,true);assert.equal(filter.type,'lowpass');assert.deepEqual(filter.frequency.calls,[['set',4000,1]]);assert.deepEqual(noise.starts,[[1,1.125]]);assert.equal(noise.stops[0],1.05);assert.deepEqual((filter.connected[0] as Node).gain.calls,[['set',0.15,1],['exponential',0.0001,1.03]]);
 synth.schedule({at:0,duration:3,frequency:1,volume:0.3,wave:'noise'},2);assert.equal(c.buffers,1);assert.equal(synth.active,6);sources[0].onended?.();assert.equal(synth.active,5);synth.dispose();assert.equal(synth.active,0);assert.ok(c.nodes.every(n=>n.disconnected));assert.equal(Math.max(...peakCurve())<1,true);assert.equal(peakCurve()[49152],0.5);
});
test('absolute note times include rests, decimals and different track lengths; dense loops are rejected before node allocation',()=>{
 const s=score([{steps:[[0,0.167],['A4',0.333],[880,1]]},{wave:'noise',steps:[[1,0.5],[0,2]]}],{bpm:155,loop:true});const notes=songNotes(s);assert.equal(notes[0].at,0);assert.equal(notes[1].frequency,440);assert.equal(notes[1].at,0.167*60/155);assert.equal(s.durationSec,2.5*60/155);assert.throws(()=>songNotes(score(Array.from({length:4},()=>({wave:'noise',steps:Array.from({length:100},()=>[1,0.01])})),{bpm:300,loop:true})),/過密/);assert.deepEqual(songNotes(score([{steps:[[0,32]]}],{loop:true})),[]);
});
test('start/pause/resume preserves the same context, sources and fractional position; stop frees scheduled voices and restarts at zero',async()=>{
 const h=harness(),s=score([{steps:[[440,2],[880,2]]}]);await h.player.play('one','author',s);const c=h.contexts[0];assert.equal(h.player.getSnapshot().status,'playing');h.advance(0.3);const progress=h.player.getSnapshot().progress;assert.ok(progress>0);const sources=c.nodes.filter(n=>n.starts.length);await h.player.pause();assert.equal(h.player.getSnapshot().status,'paused');assert.equal(h.pending.size,0);assert.equal(h.player.getSnapshot().progress,progress);await h.player.resume();assert.equal(h.contexts.length,1);assert.equal(c.nodes.filter(n=>n.starts.length).length,sources.length);assert.equal(h.player.getSnapshot().progress,progress);assert.equal(h.player.stopEvent('other'),false);assert.equal(h.player.stopEvent('one'),true);assert.equal(h.player.getSnapshot().progress,0);assert.ok(c.nodes.every(n=>n.disconnected));assert.equal(h.pending.size,0);await h.player.play('one','author',s);assert.equal(h.contexts.length,2);assert.equal(h.player.getSnapshot().progress,0);h.player.stop();
});
test('natural end, short-track loops and silent long scores stay bounded; late timer never bursts old notes',async()=>{
 const h=harness(),one=score([{steps:[[440,0.1]]}],{bpm:120});await h.player.play('a','p',one);h.advance(0.2);assert.equal(h.player.getSnapshot().status,'stopped');assert.equal(h.pending.size,0);
 const loop=score([{steps:[[440,0.5]]},{steps:[[0,1]]}],{bpm:120,loop:true});await h.player.play('loop','p',loop);for(let i=1;i<100;i++){const c=h.contexts.at(-1)!;for(const n of c.nodes.filter(n=>n.starts.length&&n.stops[0]<=i*.025))n.onended?.();h.advance(i*.025);}const c=h.contexts.at(-1)!;assert.equal(h.player.getSnapshot().status,'playing');const starts=c.nodes.flatMap(n=>n.starts.map(v=>v[0]));for(let i=1;i<starts.length;i++)assert.ok(Math.abs(starts[i]-starts[i-1]-.5)<1e-9);h.player.stop();
 await h.player.play('long','p',score([{steps:Array.from({length:150},()=>[0,32])}],{bpm:40}));h.advance(7000);assert.equal(h.player.getSnapshot().status,'playing');assert.equal(h.contexts.at(-1)!.nodes.length,1);h.player.stop();await h.player.play('late','p',score([{steps:[[440,1],[880,1]]}]));h.advance(0.7);assert.equal(h.player.getSnapshot().status,'error');assert.match(h.player.getSnapshot().error!,/遅延/);assert.equal(h.pending.size,0);
});
test('non-async activation, stale resume resolution, switching IDs/versions, errors and external interruptions cannot resurrect a session',async()=>{
 const s=score([{steps:[[440,1]]}]),contexts:Context[]=[];let release!:()=>void;const player=new SongPlayer({context:()=>{const c=new Context();if(!contexts.length)c.resumeGate=new Promise(r=>release=r);contexts.push(c);return c.asAudio();}});const first=player.play('old','p',s);assert.equal(contexts.length,1);assert.equal(player.getSnapshot().status,'starting');await player.play('new','p',s);release();await first;assert.equal(player.getSnapshot().id,'new');assert.equal(contexts[0].closed,1);await player.pause();contexts[1].state='running';contexts[1].onstatechange?.();await settle();assert.equal(contexts[1].state,'suspended');assert.equal(player.getSnapshot().status,'paused');contexts[1].failResume=true;await player.resume();assert.equal(player.getSnapshot().status,'error');assert.equal(contexts[1].closed,1);player.stop();
 const h=harness();await h.player.play('a','p',s);h.contexts[0].failSuspend=true;await h.player.pause();assert.equal(h.player.getSnapshot().status,'error');assert.equal(h.pending.size,0);assert.equal(h.contexts[0].closed,1);const bad=new SongPlayer({context:()=>{throw Error('context denied');}});await bad.play('a','p',s);assert.equal(bad.getSnapshot().status,'error');assert.equal(bad.getSnapshot().id,'a');
});
test('preflight density and retained source/work limits fail explicitly rather than dropping notes',async()=>{
 const h=harness();await h.player.play('dense','p',score(Array.from({length:4},()=>({steps:Array.from({length:100},()=>[440,0.01])})),{bpm:300}));assert.equal(h.contexts.length,0);assert.equal(h.player.getSnapshot().status,'error');assert.equal(h.pending.size,0);
 const c=new Context(),synth=new SongSynth(c.asAudio());for(let i=0;i<AUDIO_LIMITS.maxSources;i++)synth.schedule({at:0,duration:1,frequency:440,volume:0.1,wave:'sine'},1);assert.throws(()=>synth.schedule({at:0,duration:1,frequency:440,volume:0.1,wave:'sine'},1),/上限/);synth.dispose();assert.equal(synth.active,0);
});
test('device detection does not confuse touch PCs with mobile; lifecycle preserves SPA/card state but stops owner/mute/pagehide',async()=>{
 assert.equal(mobileAudioDevice({userAgent:'Windows',platform:'Win32',maxTouchPoints:10}),false);assert.equal(mobileAudioDevice({userAgent:'Macintosh',platform:'MacIntel',maxTouchPoints:5}),true);assert.equal(mobileAudioDevice({userAgent:'Android',platform:'Linux',maxTouchPoints:0}),true);
 const descriptors=['window','document','navigator'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)] as const),win=new EventTarget(),doc=Object.assign(new EventTarget(),{hidden:false}),nav={userAgent:'iPhone',platform:'iPhone',maxTouchPoints:1};Object.defineProperty(globalThis,'window',{configurable:true,value:win});Object.defineProperty(globalThis,'document',{configurable:true,value:doc});Object.defineProperty(globalThis,'navigator',{configurable:true,value:nav});
 const h=harness(),s=score([{steps:[[440,2]]}]);let owner='owner',muted=false;const accounts=new Set<()=>void>(),mutes=new Set<()=>void>();const off=watchSongLifecycle({account:{getSnapshot:()=>({pubkey:owner}),subscribe:fn=>{accounts.add(fn);return ()=>accounts.delete(fn);}},mutes:{display:()=>muted?'muted':'show',subscribe:fn=>{mutes.add(fn);return ()=>mutes.delete(fn);}}},h.player);
 try{await h.player.play('a','author',s);doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));await settle();assert.equal(h.player.getSnapshot().status,'paused');doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'));assert.equal(h.player.getSnapshot().status,'paused');await h.player.resume();owner='other';accounts.forEach(fn=>fn());assert.equal(h.player.getSnapshot().status,'stopped');await h.player.play('a','author',s);muted=true;mutes.forEach(fn=>fn());assert.equal(h.player.getSnapshot().status,'stopped');muted=false;await h.player.play('a','author',s);win.dispatchEvent(new Event('pagehide'));assert.equal(h.player.getSnapshot().status,'stopped');assert.equal(h.pending.size,0);}finally{off();assert.equal(accounts.size,0);assert.equal(mutes.size,0);for(const [key,value]of descriptors){if(value)Object.defineProperty(globalThis,key,value);else Reflect.deleteProperty(globalThis,key);}}
});
test('starting in a hidden mobile document pauses after activation; PC hiding and SPA events do not stop playback',async()=>{
 const descriptors=['window','document','navigator'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)] as const),win=new EventTarget(),doc=Object.assign(new EventTarget(),{hidden:true}),nav={userAgent:'iPhone',platform:'iPhone',maxTouchPoints:1};for(const [key,value]of [['window',win],['document',doc],['navigator',nav]] as const)Object.defineProperty(globalThis,key,{configurable:true,value});
 const h=harness(),off=watchSongLifecycle({},h.player),s=score([{steps:[[440,2]]}]);try{await h.player.play('a','p',s);await settle();assert.equal(h.player.getSnapshot().status,'paused');assert.equal(h.pending.size,0);nav.userAgent='Windows';nav.platform='Win32';nav.maxTouchPoints=5;await h.player.resume();doc.dispatchEvent(new Event('visibilitychange'));win.dispatchEvent(new Event('popstate'));win.dispatchEvent(new Event('scroll'));assert.equal(h.player.getSnapshot().status,'playing');}finally{off();for(const [key,value]of descriptors){if(value)Object.defineProperty(globalThis,key,value);else Reflect.deleteProperty(globalThis,key);}}
});
test('rejected initial resume and late suspend/resume completions release all ownership without restarting old audio',async()=>{
 const s=score([{steps:[[440,1]]}]),c=new Context();c.failResume=true;const p=new SongPlayer({context:()=>c.asAudio()});await p.play('a','p',s);assert.equal(p.getSnapshot().status,'error');assert.equal(c.closed,1);assert.ok(c.nodes.every(n=>n.disconnected));
 const h=harness();await h.player.play('a','p',s);let release!:()=>void;h.contexts[0].suspend=()=>new Promise<void>(r=>release=r);const pause=h.player.pause();h.player.stop();await h.player.play('b','p',s);release();await pause;assert.equal(h.player.getSnapshot().id,'b');assert.equal(h.player.getSnapshot().status,'playing');h.player.stop();assert.equal(h.pending.size,0);
});
test('repeated session switches and a thirty-minute mock loop retain one timer and bounded live graph, then release everything',async()=>{
 const h=harness(),s=score([{wave:'sine',steps:[[440,.5],[660,.5]]},{wave:'noise',steps:[[1,.1],[0,.9]]}],{loop:true});
 for(let n=0;n<60;n++){await h.player.play('version-'+n,'p',s);await h.player.pause();await h.player.resume();assert.equal(h.pending.size,1);if(n)assert.equal(h.contexts[n-1].closed,1);}
 const c=h.contexts.at(-1)!;let peak=0;
 for(let tick=1;tick<=72000;tick++){const now=tick*.025;for(const node of c.nodes)if(node.starts.length&&node.stops[0]<=now)node.onended?.();h.advance(now);c.nodes=c.nodes.filter(n=>!n.disconnected);peak=Math.max(peak,c.nodes.length);assert.ok(h.pending.size<=1);}
 assert.equal(h.player.getSnapshot().status,'playing');assert.ok(peak<30,'live nodes must not grow with elapsed time');assert.equal(c.buffers,1);h.player.stop();assert.equal(h.pending.size,0);assert.equal(c.closed,1);assert.equal(c.onstatechange,null);assert.ok(c.nodes.every(n=>n.disconnected));assert.ok(h.contexts.every(context=>context.closed===1));
});

test('JP04 eight voices start together with one shared noise buffer and bounded cleanup',async()=>{
 const h=harness(),base=score(Array.from({length:4},()=>({wave:'noise',steps:[[1,2]]})));
 const layered={...base,tracks:[...base.tracks,...base.tracks]};
 await h.player.play('fork','leaf',async()=>({score:layered,fallback:false}));
 const c=h.contexts[0],sources=c.nodes.filter(n=>n.starts.length);
 assert.equal(sources.length,8);assert.ok(sources.every(n=>n.starts[0][0]===.05));assert.equal(c.buffers,1);
 await h.player.pause();assert.equal(h.player.getSnapshot().fork?.score,layered);
 await h.player.resume();assert.equal(h.contexts.length,1);h.player.stop();
 assert.equal(h.pending.size,0);assert.equal(c.closed,1);assert.ok(c.nodes.every(n=>n.disconnected));
 assert.throws(()=>songNotes({...base,tracks:[...layered.tracks,base.tracks[0]]}));
});
test('JP04 late preparation after explicit stop or another song cannot create voices',async()=>{
 const h=harness(),s=score([{steps:[[330,4]]}]);
 for(const change of [false,true]){
  let finish!:()=>void,signal!:AbortSignal;
  const pending=h.player.play('fork','leaf',async job=>{signal=job;await new Promise<void>(r=>finish=r);return {score:s,fallback:false};});
  const c=h.contexts.at(-1)!;
  assert.equal(h.player.getSnapshot().status,'starting');
  if(change)await h.player.play('new','user',s);else assert.equal(h.player.stopEvent('fork'),true);
  assert.ok(signal.aborted);finish();await pending;
  assert.equal(c.closed,1);assert.equal(c.nodes.length,0);assert.equal(h.player.getSnapshot().id,change?'new':undefined);
  h.player.stop();
 }
});

test('JP04 lifecycle aborts preparation on logout, account change, parent mute or pagehide, including paused parents',async()=>{
 const descriptors=['window','document'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)] as const);
 const win=new EventTarget(),doc=Object.assign(new EventTarget(),{hidden:false});
 Object.defineProperty(globalThis,'window',{configurable:true,value:win});
 Object.defineProperty(globalThis,'document',{configurable:true,value:doc});
 const h=harness(),s=score([{steps:[[440,4]]}]);
 let owner:string|undefined='initial',muted=false,change!:()=>void,refresh!:()=>void;
 const off=watchSongLifecycle({
  account:{getSnapshot:()=>({pubkey:owner}),subscribe:fn=>{change=fn;return ()=>{};}},
  mutes:{display:key=>key==='parent'&&muted?'muted':'show',subscribe:fn=>{refresh=fn;return ()=>{};}}
 },h.player);
 try{
  for(const cancel of [()=>{owner=undefined;change();},()=>{owner='different';change();},()=>win.dispatchEvent(new Event('pagehide')),()=>{muted=true;refresh();}]){
   let signal!:AbortSignal;
   const pending=h.player.play('fork','leaf',async(job,watch)=>{
    watch('parent');signal=job;
    await new Promise<void>(resolve=>job.addEventListener('abort',()=>resolve(),{once:true}));
    return {score:s,fallback:false};
   });
   cancel();assert.equal(signal.aborted,true);await pending;assert.equal(h.player.getSnapshot().status,'stopped');
  }
  muted=false;
  await h.player.play('fork','leaf',async(_,watch)=>{watch('parent');return {score:s,fallback:false};});
  await h.player.pause();muted=true;refresh();
  assert.equal(h.player.getSnapshot().status,'stopped');assert.ok(h.contexts.every(c=>c.closed===1));
 }finally{
  off();for(const [key,value]of descriptors){if(value)Object.defineProperty(globalThis,key,value);else Reflect.deleteProperty(globalThis,key);}
 }
});
