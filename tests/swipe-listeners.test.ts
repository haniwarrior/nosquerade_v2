import test from 'node:test';import assert from 'node:assert/strict';
import {bindSwipeTouches,type SwipeTouchHandlers} from '../src/modal/swipeListeners';
class Target extends EventTarget {
 records:Array<{type:string;listener:EventListenerOrEventListenerObject;capture:boolean;passive:boolean}>=[];
 adds=0;removes=0;
 override addEventListener(type:string,listener:EventListenerOrEventListenerObject|null,options?:AddEventListenerOptions|boolean){if(listener){const capture=typeof options==='boolean'?options:options?.capture??false,passive=typeof options==='object'?options.passive??false:false;this.records.push({type,listener,capture,passive});this.adds++;}super.addEventListener(type,listener,options);}
 override removeEventListener(type:string,listener:EventListenerOrEventListenerObject|null,options?:EventListenerOptions|boolean){const capture=typeof options==='boolean'?options:options?.capture??false;this.records=this.records.filter(row=>!(row.type===type&&row.listener===listener&&row.capture===capture));this.removes++;super.removeEventListener(type,listener,options);}
}
const idle=():SwipeTouchHandlers=>({start:()=>{},move:()=>{},end:()=>{},cancel:()=>{},moreTouches:()=>{}});
test('move/end are prebound non-passive on one dialog before any touchstart',()=>{
 const target=new Target();let calls=0;const handlers=idle();handlers.move=e=>{calls++;e.preventDefault();};
 const off=bindSwipeTouches(target,handlers);assert.equal(target.adds,5);assert.equal(calls,0);const row=target.records.find(r=>r.type==='touchmove')!;assert.equal(row.capture,true);assert.equal(row.passive,false);
 assert.equal(target.records.find(r=>r.type==='touchend')!.passive,false);assert.ok(target.records.filter(r=>r.type==='touchstart'||r.type==='touchcancel').every(r=>r.passive));
 const first=new Event('touchmove',{cancelable:true});target.dispatchEvent(first);assert.equal(calls,1);assert.equal(first.defaultPrevented,true);off();assert.equal(target.records.length,0);
});
test('gesture callbacks can gate unrelated events without changing native default behavior',()=>{
 const target=new Target();let adopted=false;const h=idle();h.move=e=>{if(adopted)e.preventDefault();};const off=bindSwipeTouches(target,h);
 const body=new Event('touchmove',{cancelable:true});target.dispatchEvent(body);assert.equal(body.defaultPrevented,false);
 adopted=true;const move=new Event('touchmove',{cancelable:true});target.dispatchEvent(move);assert.equal(move.defaultPrevented,true);
 adopted=false;const video=new Event('touchmove',{cancelable:true});target.dispatchEvent(video);assert.equal(video.defaultPrevented,false);assert.equal(target.adds,5);off();
});
test('repeated gestures do not register more listeners; teardown is complete and idempotent',()=>{
 const target=new Target();let starts=0,moves=0;const h=idle();h.start=()=>{starts++;};h.move=()=>{moves++;};
 for(let cycle=0;cycle<20;cycle++){const before=target.adds,off=bindSwipeTouches(target,h);for(let i=0;i<10;i++){target.dispatchEvent(new Event('touchstart'));target.dispatchEvent(new Event('touchmove'));target.dispatchEvent(new Event('touchend'));}assert.equal(target.adds-before,5);off();const removes=target.removes;off();assert.equal(target.removes,removes);assert.equal(target.records.length,0);}
 assert.equal(starts,200);assert.equal(moves,200);target.dispatchEvent(new Event('touchmove'));assert.equal(moves,200);
});
test('nested modal bindings have independent lifetime; closing foreground does not unbind background',()=>{
 const back=new Target(),front=new Target();let bm=0,fm=0;const a=idle(),b=idle();a.move=()=>{bm++;};b.move=()=>{fm++;};const oa=bindSwipeTouches(back,a),ob=bindSwipeTouches(front,b);
 front.dispatchEvent(new Event('touchmove'));assert.equal(fm,1);assert.equal(bm,0);ob();back.dispatchEvent(new Event('touchmove'));assert.equal(bm,1);assert.equal(front.records.length,0);assert.equal(back.records.length,5);oa();
});
