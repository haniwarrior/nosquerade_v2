import {bech32} from '@scure/base';
import {bodyTokens} from '../src/post/body';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ProfileRepository} from '../src/profile/repository';
import {RelayHintBudget} from '../src/nostr/relayHint';
const key=(n:number)=>n.toString(16).padStart(64,'0'),signal=()=>new AbortController().signal,tick=()=>new Promise<void>(r=>setImmediate(r));
test('profile repository serializes unique keys, shares same-key requests and bounded positive/negative LRU',async()=>{
  let calls=0,active=0,peak=0;const repo=new ProfileRepository(async(ref)=>{calls++;active++;peak=Math.max(peak,active);await tick();active--;return ref.pubkey===key(3)?undefined:'name';},2);
  const [a,b]=await Promise.all([repo.get({pubkey:key(1)},signal()),repo.get({pubkey:key(1)},signal())]);assert.equal(a,'name');assert.equal(b,'name');assert.equal(calls,1);
  await Promise.all([repo.get({pubkey:key(2)},signal()),repo.get({pubkey:key(3)},signal())]);assert.equal(peak,1);assert.equal(calls,3);
  assert.equal(await repo.get({pubkey:key(3)},signal()),undefined);assert.equal(calls,3);await repo.get({pubkey:key(1)},signal());assert.equal(calls,4);repo.dispose();
  let fetched=0;const bytes=new ProfileRepository(async()=>{fetched++;return 'x'.repeat(128);},256,256);
  await bytes.get({pubkey:key(1)},signal());await bytes.get({pubkey:key(2)},signal());await bytes.get({pubkey:key(1)},signal());assert.equal(fetched,3);bytes.dispose();
});
test('profile cancellation is per consumer; last cancel releases transport, clear blocks late cache and permits new work',async()=>{
  const waiting:{signal:AbortSignal;resolve:(s:string)=>void}[]=[];let calls=0;
  const repo=new ProfileRepository((_ref,s)=>{calls++;return new Promise(resolve=>waiting.push({signal:s,resolve}));});
  const a=new AbortController(),b=new AbortController(),one=repo.get({pubkey:key(1)},a.signal),two=repo.get({pubkey:key(1)},b.signal);await tick();assert.equal(calls,1);
  a.abort();await assert.rejects(one,{name:'AbortError'});assert.equal(waiting[0].signal.aborted,false);waiting[0].resolve('shared');assert.equal(await two,'shared');
  const old=repo.get({pubkey:key(2)},signal());await tick();repo.clear();await assert.rejects(old,{name:'AbortError'});assert.equal(waiting[1].signal.aborted,true);
  const fresh=repo.get({pubkey:key(2)},signal());await tick();assert.equal(calls,3);waiting[1].resolve('stale');waiting[2].resolve('fresh');assert.equal(await fresh,'fresh');assert.equal(await repo.get({pubkey:key(2)},signal()),'fresh');repo.dispose();
});
test('profile queue overload, negative cache and dispose do not retry or leak work',async()=>{
  let calls=0;const repo=new ProfileRepository((_r,s)=>{calls++;return new Promise((_resolve,reject)=>s.addEventListener('abort',()=>reject(new DOMException('aborted','AbortError'))));},256,128*1024,1);
  const first=repo.get({pubkey:key(1)},signal()),second=repo.get({pubkey:key(2)},signal());await tick();assert.equal(await repo.get({pubkey:key(3)},signal()),undefined);assert.equal(calls,1);repo.dispose();await assert.rejects(first,{name:'AbortError'});await assert.rejects(second,{name:'AbortError'});
  let failures=0;const failed=new ProfileRepository(async()=>{failures++;throw Error('offline');});await failed.get({pubkey:key(1)},signal());await failed.get({pubkey:key(1)},signal());assert.equal(failures,1);failed.dispose();
});
test('post/profile hint budget shares eight transient destinations and never duplicates default relays',()=>{
  const budget=new RelayHintBudget();for(let i=0;i<8;i++)assert.equal(budget.candidates(['wss://default.example'],`wss://hint${i}.example`).length,2);
  assert.deepEqual(budget.candidates(['wss://default.example'],'wss://extra.example'),['wss://default.example/']);
  assert.equal(budget.candidates(['wss://default.example'],'wss://hint0.example').length,2);
  assert.equal(budget.candidates(['wss://default.example'],'wss://default.example/').length,1);
  assert.equal(budget.candidates(['wss://default.example'],'ws://127.0.0.1').length,1);
});

test('profile TTL expires only on demand, with no polling; one cancelled key can be requested again',async()=>{
  let calls=0;const repo=new ProfileRepository(async()=>{calls++;return undefined;});
  const original=Date.now;let now=original();Date.now=()=>now;
  try{
    await repo.get({pubkey:key(1)},signal());now+=59000;await repo.get({pubkey:key(1)},signal());assert.equal(calls,1);
    now+=2000;assert.equal(calls,1);await repo.get({pubkey:key(1)},signal());assert.equal(calls,2);
  }finally{Date.now=original;repo.dispose();}
  const repo2=new ProfileRepository((_r,s)=>new Promise((resolve,reject)=>{if(s.aborted)reject(new DOMException('Aborted','AbortError'));else {s.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')));setImmediate(()=>resolve('name'));}}));
  const abort=new AbortController(),first=repo2.get({pubkey:key(1)},abort.signal);abort.abort();await assert.rejects(first,{name:'AbortError'});
  assert.equal(await repo2.get({pubkey:key(1)},signal()),'name');repo2.dispose();
});

test('npub and nprofile for the same public key share one metadata request and cache',async()=>{
  const pubkey=key(10),bytes=Uint8Array.from(pubkey.match(/../g)!.map(v=>parseInt(v,16)));
  const encoded='nostr:'+bech32.encode('npub',bech32.toWords(bytes));
  const profile='nostr:'+bech32.encode('nprofile',bech32.toWords(Uint8Array.from([0,32,...bytes])));
  const tokens=bodyTokens({content:encoded+' '+profile,tags:[]}).filter(t=>t.type==='profile');assert.equal(tokens.length,2);
  let calls=0;const repo=new ProfileRepository(async()=>{calls++;await tick();return 'alice';});
  try{assert.deepEqual(await Promise.all(tokens.map(t=>repo.get(t.reference,signal()))),['alice','alice']);assert.equal(calls,1);
    assert.equal(await repo.get(tokens[0].reference,signal()),'alice');assert.equal(calls,1);
  }finally{repo.dispose();}
});
