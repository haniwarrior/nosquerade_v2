import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DetailController} from '../src/detail/controller';
import {LookupError} from '../src/nostr/repository';
import type {Note} from '../src/timeline/store';
const note=(n:number):Note=>({id:n.toString(16).padStart(64,'0'),kind:1,pubkey:'a'.repeat(64),sig:'b'.repeat(128),content:`本文${n}`,tags:[],created_at:n});
const ref=(n:number)=>({id:note(n).id});
const tick=()=>new Promise<void>(r=>setImmediate(r));
test('single target navigation, back, cycles and maximum depth',async()=>{
  const controller=new DetailController(async r=>note(parseInt(r.id!,16)));
  controller.open(ref(2),note(1).id);await tick();controller.follow(ref(3));await tick();
  assert.equal(controller.getSnapshot().note?.id,note(3).id);controller.back();await tick();assert.equal(controller.getSnapshot().note?.id,note(2).id);
  controller.follow(ref(1));assert.match(controller.getSnapshot().message!,/循環/);
  for(let n=3;n<=34;n++){controller.follow(ref(n));await tick();}
  assert.match(controller.getSnapshot().message!,/32件/);controller.close();assert.equal(controller.getSnapshot().open,false);
});
test('late responses after target replacement/back/close cannot replace current state',async()=>{
  const pending=new Map<string,{resolve:(note:Note)=>void;signal:AbortSignal}>();
  const controller=new DetailController((r,s)=>new Promise(resolve=>pending.set(r.id!,{resolve,signal:s})));
  controller.open(ref(1),note(9).id);await tick();controller.open(ref(2),note(9).id);await tick();
  assert.equal(pending.get(note(1).id)!.signal.aborted,true);
  pending.get(note(1).id)!.resolve(note(1));await tick();assert.equal(controller.getSnapshot().status,'loading');
  pending.get(note(2).id)!.resolve(note(2));await tick();controller.follow(ref(3));await tick();controller.back();await tick();
  pending.get(note(3).id)!.resolve(note(3));await tick();assert.equal(controller.getSnapshot().status,'loading');
  controller.close();pending.get(note(2).id)!.resolve(note(2));await tick();assert.equal(controller.getSnapshot().open,false);
});
test('not-found and communication failure are distinct UI states',async()=>{
  for(const [code,text] of [['not-found','見つかりません'],['timeout','タイムアウト'],['network','失敗']] as const){
    const controller=new DetailController(async()=>{throw new LookupError(code);});controller.open(ref(1),note(2).id);await tick();assert.match(controller.getSnapshot().message!,new RegExp(text));controller.close();
  }
});
