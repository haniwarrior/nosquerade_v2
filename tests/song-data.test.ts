import test from 'node:test';import assert from 'node:assert/strict';import {seckeySigner} from '@rx-nostr/crypto';
import {isSfxSongEvent,songIdentifier,songTitle,songNoteFrequency,normalizeSong,parseSong,songDuration,type SongScore} from '../src/song/data';import {SongCache} from '../src/song/cache';
const valid={tracks:[{steps:[[440,1]]}]},score=(value:unknown):SongScore=>{const result=normalizeSong(value);assert.equal(result.status,'playable');return result.status==='playable'?result.score:assert.fail();};
test('song namespace follows the first d exactly, without parsing, normalization or admitting other 30078 events',()=>{
 for(const d of ['sfx-song/title','sfx-song/日本語 : title','sfx-song/ title ']){const event={kind:30078,tags:[['d',d]],get content(){throw Error('must not parse');}};assert.equal(isSfxSongEvent(event),true);assert.equal(songIdentifier(event),d);}
 for(const event of [{kind:1,tags:[['d','sfx-song/x']]},{kind:30078,tags:[]},{kind:30078,tags:[['d','sfx-song/']]},{kind:30078,tags:[['d','sfx-song/ \n ']]},{kind:30078,tags:[['d','sfx-pack/x']]},{kind:30078,tags:[['d','other'],['d','sfx-song/x']]},{kind:30078,tags:[['d'],['d','sfx-song/x']]}])assert.equal(isSfxSongEvent(event),false);
});
test('version states and withdrawn priority preserve a safe title without interpreting original JSON',()=>{
 for(const version of [undefined,1])assert.equal(normalizeSong({...valid,version}).status,'playable');
 for(const version of [2,'1',null,false]){assert.equal(normalizeSong({...valid,version}).status,'unsupported-version');assert.equal(normalizeSong({tracks:[],version}).status,'withdrawn');}
 for(const value of [null,[],{},true,{tracks:[{}]},{tracks:[{steps:[]}]},{tracks:[{steps:[['bad',1]]}]}])assert.equal(normalizeSong(value).status,'invalid');
 assert.equal(parseSong('{broken','fallback').status,'invalid');assert.equal(parseSong('1e309').status,'invalid');assert.equal(parseSong('{"tracks":[{"steps":[[440,1e309]]}]}').status,'invalid');
 assert.equal(songTitle(' \u0000<script>🎵</script>\u007f '),'<script>🎵</script>');assert.equal(songTitle('🎵'.repeat(65)),'🎵'.repeat(64));assert.equal(songTitle(1),'');
 assert.equal(normalizeSong({tracks:[],title:' \u0000 '},'fallback').title,'fallback');assert.equal(normalizeSong(null,'').title,'無題の曲');assert.equal(parseSong('x'.repeat(65537)).status,'invalid');
});
test('tempo, volume, wave defaults use finite numbers, strict boolean loop and no numeric coercion',()=>{
 const original=JSON.stringify(valid),s=score(valid);assert.equal(s.bpm,120);assert.equal(s.loop,false);assert.equal(s.tracks[0].volume,.15);assert.equal(s.tracks[0].wave,'square');assert.equal(JSON.stringify(valid),original);
 for(const bpm of [NaN,Infinity,-Infinity,'155',null])assert.equal(score({...valid,bpm}).bpm,120);
 for(const [bpm,expected]of [[1,40],[500,300],[155.16,155.2]])assert.equal(score({...valid,bpm}).bpm,expected);
 for(const loop of [undefined,false,0,1,'true','false',null])assert.equal(score({...valid,loop}).loop,false);assert.equal(score({...valid,loop:true}).loop,true);
 for(const volume of [NaN,Infinity,'0.2',null])assert.equal(score({tracks:[{volume,steps:[[440,1]]}]}).tracks[0].volume,.15);
 for(const [volume,expected]of [[0,.01],[-5,.01],[1,.3],[.12345,.12345]])assert.equal(score({tracks:[{volume,steps:[[440,1]]}]}).tracks[0].volume,expected);
 for(const wave of ['square','triangle','sine','sawtooth','noise'])assert.equal(score({tracks:[{wave,steps:[[440,1]]}]}).tracks[0].wave,wave);
 assert.equal(score({tracks:[{wave:'unknown',steps:[[440,1]]}]}).tracks[0].wave,'square');
});
test('note names, rests, frequencies and noise match card compatibility boundaries',()=>{
 assert.equal(songNoteFrequency('A4'),440);assert.equal(songNoteFrequency(' C#4 '),277.18);assert.equal(songNoteFrequency('Db4'),277.18);assert.equal(songNoteFrequency('B#3'),261.63);
 for(const name of ['a4','A10','R','440','Cb-1','G#9','A##4','A♯4'])assert.equal(songNoteFrequency(name),undefined);
 const s=score({tracks:[{steps:[[0,1],[20,1],[8000,1],[19.999,2],[8000.01,2],[440.125,1],['A4',1],['C-1',1],['440',1],[Infinity,1],[NaN,1],[null,1],['C9',1]]}]});assert.deepEqual(s.tracks[0].steps,[[0,1],[20,1],[8000,1],[440.13,1],[440,1]]);assert.equal(s.beats,5);
 assert.deepEqual(score({tracks:[{wave:'noise',steps:[[1,1],[0,1],[-3,1],[99999,1],['A4',1],['Cb-1',1],['1',1]]}]}).tracks[0].steps,[[1,1],[0,1],[0,1],[1,1],[1,1]]);
});
test('steps skip rather than insert rests; lengths clamp/round, max track inputs do not backfill',()=>{
 const s=score({tracks:[{steps:[null,{},'x',[],[440],[440,'1'],['bad',4],[440,0],[440,-1],[440,40],[440,.12349,'ignored'],[440,.12351]]}]});assert.deepEqual(s.tracks[0].steps,[[440,.01],[440,.01],[440,32],[440,.123],[440,.124]]);
 assert.equal(score({tracks:[...Array.from({length:4},()=>({steps:[[440,1]]})),{steps:[[440,10]]}]}).tracks.length,4);
 assert.equal(normalizeSong({tracks:[{},{},{},{},{steps:[[440,1]]}]}).status,'invalid');
 const silence=score({tracks:[{steps:[[0,4]]}]});assert.equal(silence.beats,4);
});
test('step/beat budgets precede rounding; track timing is not stretched or rationalized',()=>{
 const max=score({bpm:300,tracks:[{steps:Array.from({length:9000},()=>[440,.01])}]});assert.equal(max.tracks[0].steps.length,8192);
 const budget=score({tracks:[{steps:[...Array.from({length:150},()=>[440,32]),[440,.1],[440,1]]}]});assert.equal(budget.beats,4800);assert.equal(budget.tracks[0].steps.length,150);
 const rounded=score({tracks:[{steps:Array.from({length:8006},()=>[440,.5995])}]});assert.ok(rounded.beats>4800);assert.ok(rounded.beats<=4800+8006*.0005+1e-7);
 const t=score({bpm:155,tracks:[{steps:[[440,.167],[440,.167],[440,.167]]},{steps:[[220,.5]]}]});assert.equal(t.beats,.501);assert.equal(t.tracks[1].beats,.5);assert.equal(t.durationSec,.501*60/155);assert.equal(songDuration(15.484645),'0:15');assert.equal(songDuration(7200),'120:00');
});
test('normalized score is immutable and bounded cache keys use actual event IDs, not coordinates',async()=>{
 const signer=seckeySigner('6'.repeat(64)),make=(at:number)=>signer.signEvent({kind:30078,created_at:at,tags:[['d','sfx-song/test']],content:JSON.stringify(valid)}),[a,b,c]=await Promise.all([make(1),make(2),make(3)]);let reads=0;const cache=new SongCache(2,2*1024*1024,(...args)=>{reads++;return parseSong(...args);});const before=JSON.stringify(a),one=cache.get(a)!;assert.equal(cache.get(a),one);assert.equal(reads,1);assert.equal(one.status,'playable');assert.ok(Object.isFrozen(one));if(one.status==='playable'){assert.ok(Object.isFrozen(one.score.tracks));assert.ok(Object.isFrozen(one.score.tracks[0].steps[0]));}
 assert.notEqual(cache.get(b),one);cache.get(a);cache.get(c);cache.get(b);assert.equal(reads,4);assert.equal(JSON.stringify(a),before);cache.clear();cache.get(a);assert.equal(reads,5);
 const tiny=new SongCache(32,1,(...args)=>{reads++;return parseSong(...args);});tiny.get(a);tiny.get(a);assert.equal(reads,7);assert.equal(cache.get({...a,kind:1}),undefined);
});
