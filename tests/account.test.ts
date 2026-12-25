import {test} from 'node:test';
import assert from 'node:assert/strict';
import {toHex} from 'rx-nostr';
import {npub,extensionCall,type Extension} from '../src/account/nip07';
import {Preferences,SESSION_KEY} from '../src/account/preferences';
import {defaultSettings,extensionSettings,validateSettings} from '../src/account/relays';
import {followKeys,serverRelays,latestEvent} from '../src/account/events';
import {AccountController} from '../src/account/controller';
import type {Note} from '../src/timeline/store';
import type {AccountQuery} from '../src/nostr/replaceable';
const a='a'.repeat(64),b='b'.repeat(64);
const relay=[{url:'wss://one.example',read:true,write:false}];
const event=(kind=3,key=a,time=10,tags:string[][]=[]):Note=>({id:time.toString(16).padStart(64,'0'),pubkey:key,created_at:time,kind,tags,content:'',sig:'c'.repeat(128)});
class Memory {map=new Map<string,string>();fail=false;getItem=(k:string)=>this.map.get(k)??null;setItem=(k:string,v:string)=>{if(this.fail)throw Error('保存失敗');this.map.set(k,v);};removeItem=(k:string)=>{if(this.fail)throw Error('削除失敗');this.map.delete(k);};}
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
function fixture(query:AccountQuery=async()=>({event:event(3,a,10,[['p',b]]),complete:true,responded:1,total:1})){
  const storage=new Memory(),preferences=new Preferences(storage);let current=a,relayCalls=0;
  let extension:Extension|undefined={getPublicKey:async()=>current,getRelays:async()=>{relayCalls++;return {'wss://extension.example':{read:true,write:true}};}};
  const applied:unknown[]=[];
  const controller=new AccountController({provider:()=>extension,preferences,setRelays:r=>applied.push(r),query});
  return {storage,preferences,controller,applied,key:(key:string)=>{current=key;},extension:(value:Extension|undefined)=>{extension=value;},calls:()=>relayCalls};
}
test('npub encodes 32 bytes and settings reject malformed/duplicate URLs',()=>{
  assert.ok(npub(a).startsWith('npub1'));assert.equal(toHex(npub(a)),a);
  assert.throws(()=>npub('bad'));assert.throws(()=>validateSettings([{url:'ws://bad.example',read:true,write:true}]));
  assert.throws(()=>validateSettings([...relay,{...relay[0],url:'wss://one.example/'}]));
  assert.deepEqual(extensionSettings({'wss://good.example/':{read:true,write:false},'no':{read:true,write:true}}),[{url:'wss://good.example',read:true,write:false}]);
});
test('replaceable tie-break and follow/relay parsers never union old event bodies',()=>{
  const old=event(3,a,1,[['p',a]]),next=event(3,a,2,[['p',b],['p',b],['p','bad'],['q',a]]);
  assert.equal(latestEvent(old,next,a,3),next);assert.deepEqual(followKeys(next),[b]);
  assert.equal(latestEvent(next,{...next,id:'0'.repeat(64)},a,3)?.id,'0'.repeat(64));
  assert.equal(latestEvent(next,event(3,b,50),a,3),next);
  const parsed=serverRelays(event(10002,a,1,[['r','wss://one.example','read'],['r','wss://one.example/','write'],['r','wss://two.example'],['r','https://bad.example'],['r','wss://bad.example','unknown']]));
  assert.equal(parsed.excluded,2);assert.ok(parsed.relays.every(r=>r.read&&r.write));
});
test('manual > extension > defaults; empty manual is an intentional override',async()=>{
  const f=fixture();f.preferences.save(a,relay);await f.controller.login();await tick();
  assert.equal(f.calls(),0);assert.equal(f.controller.getSnapshot().source,'manual');assert.deepEqual(f.controller.getSnapshot().follow.keys,[b]);
  f.controller.logout();f.preferences.save(a,[]);await f.controller.login();assert.deepEqual(f.controller.getSnapshot().relays,[]);
  f.controller.logout();f.preferences.clear(a);await f.controller.login();assert.equal(f.controller.getSnapshot().source,'extension');
  f.controller.logout();f.extension({getPublicKey:async()=>a,getRelays:async()=>{throw Error('denied');}});await f.controller.login();
  assert.equal(f.controller.getSnapshot().source,'default');assert.deepEqual(f.controller.getSnapshot().relays,defaultSettings());f.controller.dispose();
});
test('resume re-checks extension key; mismatch and missing extension stay logged out',async()=>{
  const f=fixture();f.preferences.saveSession(a);f.key(b);await f.controller.restore();assert.equal(f.controller.getSnapshot().pubkey,undefined);assert.match(f.controller.getSnapshot().error!,/異なり/);assert.equal(f.storage.getItem(SESSION_KEY),null);
  f.preferences.saveSession(a);f.extension(undefined);await f.controller.restore();assert.equal(f.controller.getSnapshot().pubkey,undefined);
  f.extension({getPublicKey:async()=>a});f.preferences.saveSession(a);await f.controller.restore();assert.equal(f.controller.getSnapshot().pubkey,a);f.controller.dispose();
});
test('denial, invalid key and extension timeout have safe outcomes',async()=>{
  const f=fixture();f.extension({getPublicKey:async()=>{throw Error('denied');}});await f.controller.login();assert.equal(f.controller.getSnapshot().pubkey,undefined);
  f.extension({getPublicKey:async()=> 'nsec-not-a-key'});await f.controller.login();assert.equal(f.controller.getSnapshot().pubkey,undefined);
  await assert.rejects(extensionCall(()=>new Promise(()=>{}),new AbortController().signal,5),/タイムアウト/);f.controller.dispose();
});
test('logout cancels late login and account queries; settings stay isolated',async()=>{
  let resolve!:(value:string)=>void;const f=fixture();f.extension({getPublicKey:()=>new Promise(r=>resolve=r)});
  const login=f.controller.login();await tick();f.controller.logout();resolve(a);await login;assert.equal(f.controller.getSnapshot().pubkey,undefined);
  f.extension({getPublicKey:async()=>a});await f.controller.login();await tick();await f.controller.saveRelays(relay);f.controller.logout();
  f.extension({getPublicKey:async()=>b});await f.controller.login();assert.equal(f.controller.getSnapshot().source,'default');assert.equal(f.preferences.manual(b).relays,null);
  assert.deepEqual(f.preferences.manual(a).relays,relay);f.controller.dispose();
});
test('server preview never switches settings until apply; storage failure preserves active relays',async()=>{
  const f=fixture(async(key,kind)=>({event:event(kind,key,20,kind===10002?[['r','wss://server.example','read']]:[]),complete:true,responded:1,total:1}));
  await f.controller.login();await tick();const before=f.controller.getSnapshot().relays;
  await f.controller.readServer();assert.equal(f.controller.getSnapshot().relays,before);assert.equal(f.controller.getSnapshot().server.relays?.[0].write,false);
  f.storage.fail=true;await f.controller.saveRelays(relay);assert.equal(f.controller.getSnapshot().relays,before);
  f.storage.fail=false;const candidate=f.controller.getSnapshot().server;await f.controller.applyServer(candidate.relays!,candidate.event!.id);
  assert.equal(f.controller.getSnapshot().source,'manual');assert.equal(f.controller.getSnapshot().relays[0].url,'wss://server.example');f.controller.dispose();
});
test('missing, empty, partial failure and stale account responses are distinct',async()=>{
  let result:any={complete:true,responded:1,total:1};
  const f=fixture(async()=>result);await f.controller.login();await tick();assert.equal(f.controller.getSnapshot().follow.status,'missing');
  result={...result,event:event()};await f.controller.reloadFollows();assert.equal(f.controller.getSnapshot().follow.status,'ready');assert.equal(f.controller.getSnapshot().follow.keys.length,0);
  result={complete:false,responded:0,total:1};await f.controller.reloadFollows();assert.equal(f.controller.getSnapshot().follow.status,'error');assert.ok(f.controller.getSnapshot().follow.event);
  f.key(b);await f.controller.reloadFollows();assert.equal(f.controller.getSnapshot().pubkey,undefined);assert.deepEqual(f.controller.getSnapshot().follow.keys,[]);f.controller.dispose();
});
test('responses from old account cannot repopulate state after logout',async()=>{
  let resolve!:(value:any)=>void;let signal!:AbortSignal;
  const f=fixture((_key,_kind,s)=>{signal=s;return new Promise(r=>resolve=r);});await f.controller.login();await tick();
  f.controller.logout();assert.equal(signal.aborted,true);resolve({event:event(3,a,10,[['p',b]]),complete:true,responded:1,total:1});await tick();
  assert.equal(f.controller.getSnapshot().pubkey,undefined);assert.deepEqual(f.controller.getSnapshot().follow.keys,[]);f.controller.dispose();
});

test('app defaults include the nosquerade relay once for both read and write',()=>{
 const url='wss://mrelay.nosquerade.app';
 assert.deepEqual(defaultSettings().filter(r=>r.url===url),[{url,read:true,write:true}]);
});
