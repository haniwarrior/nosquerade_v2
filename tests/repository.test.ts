import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventRepository} from '../src/nostr/repository';
import type {Note} from '../src/timeline/store';
const note=(n:number):Note=>({id:n.toString(16).padStart(64,'0'),kind:1,pubkey:'a'.repeat(64),sig:'b'.repeat(128),content:`本文${n}`,tags:[],created_at:n});
const ref=(n:number)=>({id:note(n).id});
const signal=()=>new AbortController().signal;
test('held events, LRU count bound, and wrong ID rejection',async()=>{
  let calls=0;const repo=new EventRepository(id=>id===note(1).id?note(1):undefined,async r=>{calls++;return note(parseInt(r.id!,16));},2);
  await repo.get(ref(1),signal());assert.equal(calls,0);
  await repo.get(ref(2),signal());await repo.get(ref(3),signal());await repo.get(ref(2),signal());assert.equal(calls,2);
  await repo.get(ref(4),signal());await repo.get(ref(3),signal());assert.equal(calls,4);
  const invalid=new EventRepository(()=>undefined,async()=>note(5));
  await assert.rejects(invalid.get(ref(6),signal()),/invalid/);repo.dispose();
});
test('cache bounds payload bytes, not only entries',async()=>{
  let calls=0;const repo=new EventRepository(()=>undefined,async r=>{calls++;return {...note(parseInt(r.id!,16)),content:'a'.repeat(700)};},50,1200);
  await repo.get(ref(1),signal());await repo.get(ref(2),signal());await repo.get(ref(1),signal());assert.equal(calls,3);repo.dispose();
});
test('same ID joins; one consumer abort leaves other consumer; last abort cancels transport',async()=>{
  let calls=0;let resolve!:(n:Note)=>void;let transport!:AbortSignal;
  const repo=new EventRepository(()=>undefined,async(_r,s)=>{calls++;transport=s;return new Promise<Note>(r=>resolve=r);});
  const a=new AbortController(),b=new AbortController();
  const first=repo.get(ref(1),a.signal);const second=repo.get(ref(1),b.signal);
  await Promise.resolve();a.abort();await assert.rejects(first,{name:'AbortError'});assert.equal(transport.aborted,false);
  resolve(note(1));assert.equal((await second).id,note(1).id);assert.equal(calls,1);
  const c=new AbortController();const third=repo.get(ref(2),c.signal);await Promise.resolve();c.abort();await assert.rejects(third,{name:'AbortError'});assert.equal(transport.aborted,true);
  resolve(note(2));repo.dispose();
});
test('replacing an in-flight ID cancels prior transport and never caches a late result',async()=>{
  const pending=new Map<string,{resolve:(n:Note)=>void;signal:AbortSignal}>();let calls=0;
  const repo=new EventRepository(()=>undefined,(r,s)=>{calls++;return new Promise(resolve=>pending.set(r.id!,{resolve,signal:s}));});
  const first=repo.get(ref(1),signal());await Promise.resolve();
  const second=repo.get(ref(2),signal());await Promise.resolve();assert.equal(pending.get(note(1).id)!.signal.aborted,true);
  pending.get(note(1).id)!.resolve(note(1));await assert.rejects(first,{name:'AbortError'});
  pending.get(note(2).id)!.resolve(note(2));await second;
  const again=repo.get(ref(1),signal());await Promise.resolve();assert.equal(calls,3);
  pending.get(note(1).id)!.resolve(note(1));await again;repo.dispose();
});
