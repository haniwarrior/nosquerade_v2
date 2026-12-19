import test from 'node:test';
import assert from 'node:assert/strict';
import {seckeySigner} from '@rx-nostr/crypto';
import type {Note} from '../src/timeline/store';
import {prepareFork} from '../src/song/forks';
import {forkTags,validNext} from '../src/song/forkTags';
import {songCache} from '../src/song/cache';
import {songNotes} from '../src/song/audio';

const author=seckeySigner('3'.repeat(64)),parent=seckeySigner('2'.repeat(64));
let sequence=1;
const track=(hz:number,beats=2)=>({steps:[[hz,beats]]});
const song=(tracks:unknown[],fields:Record<string,unknown>={},tags:string[][]=[],signer=author)=>{
 const n=sequence++;
 return signer.signEvent({kind:30078,created_at:n,tags:[['d','sfx-song/'+n],...tags],content:JSON.stringify({version:1,bpm:120,tracks,...fields})});
};
const links=(root:Note,p=root)=>[['e',root.id,'wss://root.example.org','root'],['e',p.id,'ws://localhost','parent']];
const play=(leaf:Note,events:Note[]=[],muted?:string)=>prepareFork(leaf,async ref=>events.find(e=>e.id===ref.id)!,k=>k===muted)(new AbortController().signal,()=>{});
const rootSong=()=>song([track(100,4),track(200)],{collab:true,loop:true},[],parent);
test('JP04 direct and nested fixed ids, hints, raw tempo, root loop and aligned order',async()=>{
 const a=await rootSong(),b=await song([track(300)],{collab:false},links(a)),c=await song([track(400,6)],{loop:false},[...links(a,b),['a','30078:'+a.pubkey+':sfx-song/other']]);
 const before=JSON.stringify([a,b,c]),calls:unknown[]=[];
 const direct=await play(b,[a]);assert.equal(direct.score.tracks.length,3);
 const result=await prepareFork(c,async ref=>{calls.push([ref.id,ref.expectedKind,ref.relayHint,ref.coordinate]);return ref.id===b.id?b:a;})(new AbortController().signal,()=>{});
 assert.deepEqual(calls,[[b.id,30078,undefined,undefined],[a.id,30078,'wss://root.example.org',undefined]]);
 assert.equal(result.fallback,false);assert.equal(result.score.loop,true);assert.equal(result.score.durationSec,3);
 assert.deepEqual(songNotes(result.score).map(n=>[n.frequency,n.at]),[[100,0],[200,0],[300,0],[400,0]]);
 assert.equal(JSON.stringify([a,b,c]),before);
});
test('JP04 malformed, missing, duplicate or cyclic links never trigger guessed lookups',async()=>{
 const a=await rootSong(),[r,p]=links(a);
 for(const tags of [[r],[p],[r,r,p],[r,p,p],[r,['e','bad','','parent']],[r,['e',a.id,'parent']],[r,[...p,'extra']]]){
  assert.equal(forkTags(tags),null);
  let count=0;const f=await song([track(330)],{},tags);
  const result=await prepareFork(f,async()=>{count++;return a;})(new AbortController().signal,()=>{});
  assert.ok(result.fallback);assert.equal(count,0);
 }
 // A real self-referential signature is impossible. Exercise the same seen-ID guard directly.
 assert.equal(validNext({root:'root',parent:'previous'},'root',new Set(['previous','leaf'])),false);
 assert.equal(validNext({root:'leaf',parent:'other'},'leaf',new Set(['leaf'])),false);
 assert.equal(forkTags([['e',a.id,'','reply']]),undefined);
 const b=await song([track(200)],{},links(a)),c=await song([track(300)],{},links(b));
 assert.ok((await play(c,[a,b])).fallback);
});
test('JP04 rejects unverifiable or protected ancestors without partial layers',async()=>{
 const a=await rootSong(),b=await song([track(300)],{},links(a)),c=await song([track(400)],{loop:false},links(a,b));
 for(const parents of [[b],[b,{...a,sig:'0'.repeat(128)}],[b,{...a,content:'{}'}],[]]){
  const result=await play(c,parents);assert.ok(result.fallback);assert.equal(result.score.loop,false);assert.deepEqual(songNotes(result.score).map(n=>n.frequency),[400]);
 }
 assert.ok((await play(c,[a,b],a.pubkey)).fallback);
 const wrong=await prepareFork(c,async()=>a)(new AbortController().signal,()=>{});assert.ok(wrong.fallback);
 await assert.rejects(play({...c,sig:'0'.repeat(128)},[a,b]));
 for(const bad of [await song([track(440)]),await song([track(440)],{collab:false}),await song([track(440)],{collab:true,bpm:120.01}),await song([],{collab:true}),await song([track(440)],{collab:true},[['content-warning','']]),await song([track(440)],{collab:true},[['expiration','1']])]){
  assert.ok((await play(await song([track(330)],{},links(bad)),[bad])).fallback);
 }
 const other=await rootSong();
 assert.ok((await play(await song([track(222)],{},links(other,b)),[a,b,other])).fallback);
});
test('JP04 total deadline releases a stalled request and external abort never falls back',async()=>{
 const a=await rootSong(),b=await song([track(300)],{},links(a));
 let released=false;
 const wait=prepareFork(b,(_,signal)=>new Promise(()=>signal.addEventListener('abort',()=>released=true)),undefined,25);
 assert.ok((await wait(new AbortController().signal,()=>{})).fallback);assert.ok(released);
 const job=new AbortController();
 const playing=wait(job.signal,()=>{});job.abort();await assert.rejects(playing,{name:'AbortError'});
});
test('JP04 verifies the complete 16-event / 32-track boundary, plays first eight only',async()=>{
 const a=await rootSong(),events=[a];
 for(let i=1;i<16;i++)events.push(await song([track(300+i,i<4?2:30),track(400+i)],{},links(a,events.at(-1))));
 const result=await play(events[15],events);
 assert.ok(!result.fallback);assert.equal(result.score.tracks.length,8);assert.equal(result.score.beats,4);
 assert.deepEqual(songNotes(result.score).map(n=>n.frequency),[100,200,301,401,302,402,303,403]);
 const deep=await song([track(222)],{},links(a,events[15])),many=await song([track(111),track(222),track(333)],{},links(a,events[14]));
 assert.ok((await play(deep,events)).fallback);assert.ok((await play(many,events)).fallback);
});
test('legacy embedded parent, verified mixed chain and no duplicate tracks',async()=>{
 const a=await rootSong(),copied=[track(100,4),track(200),track(300)];
 const b=await song(copied,{parent:JSON.stringify(a)}),c=await song([track(400)],{},links(a,b));
 assert.deepEqual(songNotes((await play(b)).score).map(n=>n.frequency),[100,200,300]);
 const mixed=await play(c,[b]);assert.equal(mixed.fallback,false);assert.equal(mixed.score.loop,true);
 assert.deepEqual(songNotes(mixed.score).map(n=>n.frequency),[100,200,300,400]);
 await assert.rejects(play(b,[],a.pubkey));
 for(const value of ['bad',JSON.stringify({...a,sig:'0'.repeat(128)}),JSON.stringify(await song([track(100)],{collab:true},[['content-warning']]))]){
  const bad=await song(copied,{parent:value});await assert.rejects(play(bad));
  assert.ok((await play(await song([track(330)],{},links(a,bad)),[bad])).fallback);
 }
 await assert.rejects(play(await song(copied,{parent:JSON.stringify(a)},links(c))));
});
test('lyric-only forks need a usable in-range cue and verified audio; withdrawals remain silent',async()=>{
 const a=await rootSong(),only=await song([],{lyrics:[[1,'line']]},links(a));
 assert.equal(songCache.get(only)?.status,'lyrics');assert.equal((await play(only,[a])).score.tracks.length,2);
 await assert.rejects(play(only));
 await assert.rejects(play(await song([],{lyrics:[[5,'late']]},links(a)),[a]));
 for(const rows of [[],[[0,'']],[[0,'ok'],[0,'']],[[0,4],[-1,'x']]]){
  assert.equal(songCache.get(await song([],{lyrics:rows},links(a)))?.status,'withdrawn');
 }
 assert.equal(songCache.get(await song([],{lyrics:[[1,'a']]}))?.status,'withdrawn');
});

test('JP04 stops requesting ancestors as soon as the track budget is exhausted',async()=>{
 const root=await rootSong(),chain=[root];
 for(let i=0;i<10;i++)chain.push(await song([track(220),track(330),track(440),track(550)],{},links(root,chain.at(-1))));
 const requests:string[]=[];
 const result=await prepareFork(chain[10],async ref=>{
  requests.push(ref.id!);return chain.find(e=>e.id===ref.id)!;
 })(new AbortController().signal,()=>{});
 assert.equal(requests.length,8);assert.equal(result.fallback,true);
 assert.equal(result.score.tracks.length,4);
});
test('JP04 rejects unrelated 30078 namespaces and an oversized legacy score',async()=>{
 const root=await parent.signEvent({kind:30078,created_at:1,tags:[['d','sfx-pack/other']],content:JSON.stringify({collab:true,bpm:120,tracks:[track(440)]})});
 assert.ok((await play(await song([track(220)],{},links(root)),[root])).fallback);
 const legacy=await song(Array.from({length:5},()=>track(110)),{parent:JSON.stringify(await rootSong())});
 await assert.rejects(play(legacy));
});
