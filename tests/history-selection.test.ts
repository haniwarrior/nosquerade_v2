import {test} from 'node:test';import assert from 'node:assert/strict';
import {TimelineStore,type Note} from '../src/timeline/store';import {HISTORY_LIMIT,LIST_BYTES} from '../src/nostr/config';
const owner='a'.repeat(64),other='b'.repeat(64),target='c'.repeat(64);
const event=(n:number,time:number,kind=1):Note=>({id:n.toString(16).padStart(64,'0'),pubkey:other,kind,created_at:time,content:kind===7?'+':'post '+n,tags:kind===7?[['e',target],['p',owner],['k','1']]:[],sig:'d'.repeat(128)});
const compare=(a:Note,b:Note)=>b.created_at-a.created_at||a.id.localeCompare(b.id);
const fixture=()=>{const store=new TimelineStore(10000,[]);store.setReactionOwner(owner);return store;};
test('100 history slots are shared, never reserved by kind; all feed or all reactions can fill them',()=>{
 assert.equal(HISTORY_LIMIT,100);
 for(const kind of [1,6,7]){const store=fixture();for(let n=1;n<=180;n++)store.receive(event(n,n,kind));assert.equal(store.getSnapshot().notes.length,100);assert.ok(store.getSnapshot().notes.every(e=>e.kind===kind));assert.equal(store.getSnapshot().notes.at(-1)?.created_at,81);}
});
test('newest 100 across kind1/6/7 from all candidates, independent of arrival/EOSE timing; old reactions drop out',()=>{
 const follows=Array.from({length:100},(_,i)=>event(i+1,8000+i,i%2?1:6)),reactions=Array.from({length:100},(_,i)=>event(i+101,i<90?100+i:8900+i,7));
 const expected=[...follows,...reactions].sort(compare).slice(0,100).map(e=>e.id);
 for(const events of [[...follows,...reactions],[...reactions,...follows],[...follows,...reactions].reverse(),[...follows,...reactions].sort((a,b)=>(parseInt(a.id,16)%13)-(parseInt(b.id,16)%13))]){
  const store=fixture();for(const e of events){store.receive(e);store.receive(e);assert.ok(store.getSnapshot().notes.length<=100);}
  assert.deepEqual(store.getSnapshot().notes.map(e=>e.id),expected);assert.equal(store.getSnapshot().notes.filter(e=>e.kind===7).length,10);assert.ok(store.getSnapshot().notes.every(e=>e.created_at>=8010));
 }
});
test('frozen visible history is reconciled with delayed candidates when pending is revealed; no history bypass',()=>{
 const store=fixture();for(let i=1;i<=100;i++)store.receive(event(i,i));const visible=store.getSnapshot().notes;store.setAtTop(false);
 for(let i=101;i<=350;i++)store.receive(event(i,i,i%3===0?7:1));
 for(let i=1;i<=3;i++)store.receive(event(400+i,10000+i));
 assert.equal(store.getSnapshot().notes,visible);assert.equal(store.getSnapshot().pendingCount,103);assert.equal(store.getSnapshot().pendingOverflow,false);
 store.receive(event(1000,1,7));assert.equal(store.getSnapshot().pendingCount,103);store.revealPending();assert.equal(store.getSnapshot().notes.length,103);assert.equal(store.getSnapshot().notes.filter(e=>e.created_at<10000).length,100);assert.equal(store.getSnapshot().notes.at(-1)?.created_at,251);
 for(let i=1;i<=300;i++)store.receive(event(2000+i,i,7));assert.equal(store.getSnapshot().notes.length,103);
});
test('paused initial load remains 100 history, while live visible/pending count and byte bounds remain unchanged',()=>{
 const store=fixture();store.pause(true);for(let i=1;i<=250;i++)store.receive(event(i,i));assert.equal(store.getSnapshot().pendingCount,100);store.pause(false);store.setAtTop(true);assert.equal(store.getSnapshot().notes.length,100);
 for(let i=1;i<=250;i++)store.receive(event(1000+i,10000+i));assert.equal(store.getSnapshot().notes.length,200);store.setAtTop(false);
 for(let i=1;i<=250;i++)store.receive(event(2000+i,11000+i,7));assert.equal(store.getSnapshot().pendingCount,200);assert.equal(store.getSnapshot().pendingOverflow,true);store.revealPending();assert.equal(store.getSnapshot().notes.length,200);
 const large=fixture();for(let i=1;i<=300;i++)large.receive({...event(i,11000+i),content:'x'.repeat(60000)});assert.ok(new TextEncoder().encode(JSON.stringify(large.getSnapshot().notes)).length<=LIST_BYTES+201);
});
test('reset does not move boot-time boundary or reclassify genuine live events as initial history',()=>{
 const store=fixture();store.reset();for(let i=1;i<=150;i++)store.receive(event(i,10000+i));assert.equal(store.getSnapshot().notes.length,150);
});

test('events timestamped at the boot boundary remain history; only later seconds are live',()=>{const store=fixture();for(let i=1;i<=150;i++)store.receive(event(i,10000));assert.equal(store.getSnapshot().notes.length,100);store.receive(event(151,10001));assert.equal(store.getSnapshot().notes.length,101);});
