import test from 'node:test';
import assert from 'node:assert/strict';
import {SwipeMenuController,MenuGesture,MENU_WIDTH,MENU_TOUCH_EDGE,MENU_EDGE,MENU_THRESHOLD,MENU_DURATION,MENU_OVERSHOOT,menuFrames} from '../src/swipeMenu/controller';
import {TimelineStore,type Note} from '../src/timeline/store';
import {npub} from '../src/account/nip07';
import {replyFilterSettings} from '../src/replyFilter/data';
const note=(i:number):Note=>({kind:1,id:i.toString(16).padStart(64,'0'),sig:'0'.repeat(128),pubkey:'a'.repeat(64),content:'text',created_at:i,tags:[]});
test('edge gesture rejects taps, rightward and vertical scrolling before claiming movement',()=>{
 const g=new MenuGesture();g.start(100,100);assert.equal(g.move(96,103),false);assert.equal(g.phase,'pending');g.reset();
 for(const [x,y] of [[110,100],[98,140],[80,140]]){g.start(100,100);assert.equal(g.move(x,y),false);assert.equal(g.phase,'rejected');assert.equal(g.move(0,100),false);}
 g.start(100,100);assert.equal(g.move(60,102),true);assert.ok(g.distance>=MENU_THRESHOLD);g.move(-1000,102);assert.equal(g.distance,MENU_WIDTH+MENU_OVERSHOOT);g.reset();assert.equal(g.distance,0);
});
test('opening and closing keyframes have adjustable duration and opposite 8px overshoot',()=>{
 assert.equal(MENU_DURATION,260);assert.equal(menuFrames('none',true)[1].transform,'translateX(-128px)');assert.equal(menuFrames('none',false)[1].transform,'translateX(8px)');assert.equal(menuFrames('none',true).at(-1)?.transform,'translateX(-120px)');
});
test('switching retains closing A and opening B together with one uninterrupted hold',()=>{
 let acquires=0,releases=0;const c=new SwipeMenuController(()=>{acquires++;return ()=>{releases++;};});c.open('a');const old=c.get('a')!.sequence;c.open('b');assert.equal(c.get('a')!.phase,'closing');assert.equal(c.get('b')!.phase,'opening');assert.equal(c.active,'b');assert.equal(acquires,1);assert.equal(releases,0);c.finish('a',old);assert.equal(c.get('a')!.phase,'closing');c.finish('a',c.get('a')!.sequence);assert.equal(c.get('a'),undefined);assert.equal(releases,0);c.finish('b',c.get('b')!.sequence);assert.equal(c.get('b')!.phase,'open');c.close();assert.equal(releases,0);c.finish('b',c.get('b')!.sequence);assert.equal(releases,1);assert.equal(c.busy(),false);
});
test('interrupted animation completion cannot close a reopened card; only changed rows notify',()=>{
 const c=new SwipeMenuController(()=>()=>{});let a=0,b=0;const off=c.subscribe('a',()=>a++);c.subscribe('b',()=>b++);c.drag('a',-20);c.close();const closing=c.get('a')!.sequence;c.open('a');c.finish('a',closing);assert.equal(c.active,'a');assert.equal(c.get('a')!.phase,'opening');assert.equal(b,0);assert.equal(a,3);off();c.forget('a');assert.equal(c.busy(),false);
});
test('unmount/reset releases all UI reasons, with no retained events or cross-account state',()=>{
 let releases=0;const c=new SwipeMenuController(()=>()=>releases++);c.open('a');c.open('b');c.forget('a');assert.equal(c.busy(),true);c.reset();assert.equal(releases,1);assert.equal(c.active,undefined);c.reset();assert.equal(releases,1);c.open('new account');c.forget('new account');assert.equal(releases,2);
});
test('menu hold reuses existing home pending buffer and blocks explicit reveal and pause(false)',()=>{
 const store=new TimelineStore(0,[]);store.receive(note(1));const original=store.getSnapshot().notes,release=store.holdUpdates();store.pause(false);store.receive(note(2));store.setAtTop(true);store.revealPending();assert.equal(store.getSnapshot().notes,original);assert.equal(store.getSnapshot().pendingCount,1);assert.ok(store.retainedEvents().some(n=>n.id===note(2).id));release();store.setAtTop(false);assert.equal(store.getSnapshot().pendingCount,1);store.setAtTop(true);assert.equal(store.getSnapshot().pendingCount,0);assert.equal(store.getSnapshot().notes.length,2);
});
test('nested holds do not override existing modal pause; release at top follows normal update control',()=>{
 const store=new TimelineStore(0,[]),a=store.holdUpdates(),b=store.holdUpdates();store.pause(true);store.receive(note(1));a();store.setAtTop(true);assert.equal(store.getSnapshot().notes.length,0);b();store.setAtTop(true);assert.equal(store.getSnapshot().notes.length,0);store.pause(false);store.setAtTop(true);assert.equal(store.getSnapshot().notes.length,1);
});
test('inbox receives into its existing independent pending buffer while menu is held',()=>{
 const owner='b'.repeat(64),store=new TimelineStore(0,[]);store.reset(false,owner);store.setReplyFilter(owner,[],replyFilterSettings(null));store.setFeedTab('inbox');store.setAtTop(true);const release=store.holdUpdates(),mention={...note(1),content:'nostr:'+npub(owner)};store.receive(mention);assert.equal(store.getSnapshot().inboxNotes?.length,0);assert.equal(store.getSnapshot().inboxPendingCount,1);store.revealPending();assert.equal(store.getSnapshot().inboxNotes?.length,0);release();store.setAtTop(true);assert.equal(store.getSnapshot().inboxNotes?.length,1);
});

test('touch edge is wider without changing the PC target or gesture threshold',()=>{assert.equal(MENU_TOUCH_EDGE,28);assert.equal(MENU_EDGE,12);assert.equal(MENU_THRESHOLD,32);});
test('detail controller can share menu behavior without releasing the dialog pause',()=>{const store=new TimelineStore(0,[]);store.pause(true);const c=new SwipeMenuController(()=>()=>{});c.open('detail');c.close();c.finish('detail',c.get('detail')!.sequence);store.receive(note(1));store.setAtTop(true);assert.equal(store.getSnapshot().notes.length,0);store.pause(false);store.setAtTop(true);assert.equal(store.getSnapshot().notes.length,1);});

test('selection protection preserves one menu lease across cancellation and only closing completion releases it',()=>{let acquired=0,released=0;const c=new SwipeMenuController(()=>{acquired++;return ()=>released++;});c.open('a');c.finish('a',c.get('a')!.sequence);const entry=c.get('a');const unprotect=c.protectDismiss(()=>assert.fail('ordinary cancel must not discard screen'));assert.equal(c.dismissalProtected,true);c.open('b');c.drag('a',-30);assert.equal(c.get('a'),entry);assert.equal(c.active,'a');assert.equal(acquired,1);unprotect();unprotect();assert.equal(c.dismissalProtected,false);assert.equal(c.get('a')!.phase,'open');assert.equal(released,0);c.closeAll();assert.equal(released,0);c.finish('a',c.get('a')!.sequence);assert.equal(released,1);});
test('screen reset or source unmount discards selection and releases its existing menu hold exactly once',()=>{let released=0,discarded=0;const c=new SwipeMenuController(()=>()=>released++);c.open('a');const off=c.protectDismiss(()=>discarded++);c.reset();assert.equal(discarded,1);assert.equal(released,1);assert.equal(c.dismissalProtected,false);off();c.reset();assert.equal(discarded,1);c.open('b');c.protectDismiss(()=>discarded++);c.forget('b');assert.equal(discarded,2);assert.equal(released,2);});

test('committed move runs only on closing completion, while screen destruction cancels it',()=>{const c=new SwipeMenuController(()=>()=>{});let moved=0;c.open('a');const old=c.get('a')!.sequence;c.afterClosed('a',()=>moved++);c.close();c.finish('a',old);assert.equal(moved,0);c.finish('a',c.get('a')!.sequence);assert.equal(moved,1);c.open('b');c.afterClosed('b',()=>moved++);c.close();c.reset();assert.equal(moved,1);c.open('c');c.afterClosed('c',()=>moved++);c.close();c.forget('c');assert.equal(moved,1);});
