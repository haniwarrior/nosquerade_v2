import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TimelineStore, type Note } from '../src/timeline/store';
import { LIST_BYTES } from '../src/nostr/config';
const note = (n: number, created_at = n): Note => ({id: n.toString(16).padStart(64,'0'), kind:1, pubkey:'a'.repeat(64), created_at, content:`投稿${n}`, tags:[['p','b'.repeat(64)]], sig:'c'.repeat(128)});
test('three relay histories merge into newest 100; stable descending order and full fields', () => {
  const store = new TimelineStore(1000, []);
  for (let i=150;i>=1;i--) store.receive(note(i));
  const notes = store.getSnapshot().notes;
  assert.equal(notes.length,100); assert.equal(notes[0].created_at,150); assert.equal(notes[99].created_at,51);
  assert.deepEqual(notes[0].tags,[['p','b'.repeat(64)]]);
});
test('duplicates, wrong kinds and reconnect replay do not grow the list', () => {
  const store = new TimelineStore(100, []);
  store.receive(note(1)); store.receive(note(1)); store.receive({...note(2),kind:16});
  assert.equal(store.getSnapshot().notes.length,1);
});
test('reading freezes visible array; queues deduplicate and explicit reveal sorts', () => {
  const store = new TimelineStore(100, []); store.receive(note(1));
  const before=store.getSnapshot().notes;
  store.setAtTop(false); store.receive(note(3,101)); store.receive(note(3,101)); store.receive(note(2,100));
  assert.equal(store.getSnapshot().notes,before); assert.equal(store.getSnapshot().pendingCount,2);
  store.receive(note(4,102));
  assert.equal(store.getSnapshot().notes,before);
  store.revealPending(); assert.deepEqual(store.getSnapshot().notes.map(n=>n.id),[4,3,2,1].map(n=>note(n).id));
  assert.equal(store.getSnapshot().pendingCount,0);
});
test('long sessions bound visible/pending memory and dedup still covers retained IDs', () => {
  const store = new TimelineStore(0, []);
  for(let i=1;i<=2500;i++) store.receive(note(i));
  assert.equal(store.getSnapshot().notes.length,200);
  store.setAtTop(false);
  for(let i=2501;i<=2800;i++) store.receive(note(i));
  assert.equal(store.getSnapshot().pendingCount,200); assert.equal(store.getSnapshot().pendingOverflow,true);
  const before=store.getSnapshot().notes; store.receive(note(2500)); assert.equal(store.getSnapshot().notes,before);
  store.revealPending(); assert.equal(store.getSnapshot().notes.length,200);
});
test('retained payload bytes are bounded independently of count', () => {
  const store=new TimelineStore(0,[]);
  for(let i=1;i<=200;i++) store.receive({...note(i),content:'あ'.repeat(20000)});
  const bytes=new TextEncoder().encode(JSON.stringify(store.getSnapshot().notes)).length;
  assert.ok(bytes < LIST_BYTES+1000);
});

test('returning to the top flushes pending and resumes automatic updates', () => {
  const store=new TimelineStore(100,[]);store.receive(note(1));store.setAtTop(false);
  store.receive(note(2,101));store.setAtTop(true);
  assert.equal(store.getSnapshot().pendingCount,0);assert.equal(store.getSnapshot().notes[0].id,note(2).id);
  store.receive(note(3,102));assert.equal(store.getSnapshot().notes[0].id,note(3).id);
});
