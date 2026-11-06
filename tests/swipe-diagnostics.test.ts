import test from 'node:test';import assert from 'node:assert/strict';
import {swipeDiagnosticsFlag,SwipeDiagnosticBuffer,SWIPE_DIAGNOSTIC_LIMIT,swipeElementLabel} from '../src/modal/swipeDiagnosticData';
import {readFileSync} from 'node:fs';
test('diagnostics need exact opt-in and never persist an enable flag',()=>{
 for(const value of ['','?diagnostics=1','?swipeDiagnostics=0','?swipeDiagnostics=true'])assert.equal(swipeDiagnosticsFlag(value),false);
 assert.equal(swipeDiagnosticsFlag('?other=1&swipeDiagnostics=1'),true);
});
test('bounded ring keeps latest traces and returns independent snapshots',()=>{
 const b=new SwipeDiagnosticBuffer();for(let i=0;i<400;i++)b.add('detail-1','move.received',{distance:i},i);
 assert.equal(b.snapshot().length,SWIPE_DIAGNOSTIC_LIMIT);assert.equal(b.snapshot()[0].facts.distance,160);assert.equal(b.snapshot().at(-1)!.facts.distance,399);
 const copy=b.snapshot();copy[0].facts.distance=-1;assert.equal(b.snapshot()[0].facts.distance,160);b.clear();assert.equal(b.snapshot().length,0);
});
test('diagnostic data drops identity, event body, tags, arbitrary fields, URLs and raw objects',()=>{
 const b=new SwipeDiagnosticBuffer(),key='a'.repeat(64),content='PRIVATE_POST_CONTENT';
 b.add('users-1','start.received',{pubkey:key,content,tags:[['p',key]],href:'https://private.example',target:'img.media-modal__photo',handle:key,reason:'https://secret.example',distance:123.456,opacity:NaN,raw:{content}});
 const json=JSON.stringify(b.snapshot());assert.doesNotMatch(json,/PRIVATE_POST_CONTENT|private.example|secret.example|pubkey|raw|tags/);assert.ok(!json.includes(key));assert.equal(b.snapshot()[0].facts.distance,123.5);assert.equal(b.snapshot()[0].facts.opacity,undefined);
});
test('DOM labels use only a static class allowlist and never IDs, attributes or text',()=>{
 const fake={nodeType:1,localName:'div',classList:['user-info','key-'+'a'.repeat(64),'PRIVATE_POST_CONTENT'],id:'npub1secret',textContent:'PRIVATE_POST_CONTENT'} as unknown as Element;
 assert.equal(swipeElementLabel(fake),'div.user-info');assert.equal(swipeElementLabel({nodeType:3,textContent:'secret'} as unknown as EventTarget),'#text');assert.equal(swipeElementLabel(null),'null');
});
test('diagnostic observer listeners are passive, no protocol/storage calls and no behavior/CSS policy changes',()=>{
 const runtime=readFileSync(new URL('../src/modal/swipeDiagnostics.ts',import.meta.url),'utf8');
 assert.doesNotMatch(runtime,/preventDefault\(|stopPropagation\(|localStorage|sessionStorage|fetch\(|postMessage\(|showModal\(|showPopover\(/);
 assert.match(runtime,/capture:true,passive:true/);assert.match(runtime,/activeTouches\)\{renderDeferred=true;return;/);
 const policy=readFileSync(new URL('../src/modal/swipe.ts',import.meta.url),'utf8');assert.match(policy,/SWIPE_THRESHOLD=120,SWIPE_CLOSE_MS=250,SWIPE_RETURN_MS=200,SWIPE_SLOP=10/);
});
