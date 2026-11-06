import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SwipeGesture,SWIPE_THRESHOLD,swipeOpacity,exitDistance,keyboardMayBeOpen} from '../src/modal/swipe';
const gesture=(x=0,y=0)=>{const g=new SwipeGesture();g.start(x,y);return g;};
test('downward lock follows touch distance; 120px commits and short movement returns',()=>{
 for(const distance of [11,80,119,120,180]){const g=gesture(20,100);assert.equal(g.move(24,100+distance),true);assert.equal(g.distance,distance);assert.equal(g.end(),distance>=SWIPE_THRESHOLD);g.reset();assert.equal(g.phase,'idle');assert.equal(g.distance,0);}
});
test('taps, up/horizontal and ambiguous diagonal never claim; a rejected direction cannot become down',()=>{
 const tap=gesture();assert.equal(tap.move(4,8),false);assert.equal(tap.phase,'pending');assert.equal(tap.end(),false);
 for(const [x,y] of [[0,-30],[50,0],[30,20],[30,35]]){const g=gesture();assert.equal(g.move(x,y),false);assert.equal(g.phase,'rejected');assert.equal(g.move(0,200),false);assert.equal(g.end(),false);}
 const diagonal=gesture();assert.equal(diagonal.move(20,80),true);assert.equal(diagonal.distance,80);
});
test('drag may move back towards origin without a negative translate or an unintended dismissal',()=>{
 const g=gesture();g.move(0,160);g.move(2,-10);assert.equal(g.distance,0);assert.equal(g.end(),false);
});
test('cancel and repeated gestures reset state; settling cannot accept another move',()=>{
 const g=gesture();g.move(0,200);g.reset();assert.equal(g.move(0,200),false);g.start(0,0);g.move(0,20);g.end();assert.equal(g.move(0,200),false);g.reset();g.start(10,50);g.move(10,190);assert.equal(g.end(),true);
});
test('opacity is bounded and viewport-dependent exit always clears the actual modal top',()=>{
 assert.equal(swipeOpacity(0),1);assert.equal(swipeOpacity(-10),1);assert.ok(swipeOpacity(100)<1);assert.equal(swipeOpacity(5000),.2);
 for(const [top,height,bottom,current] of [[100,400,800,130],[-400,1500,900,200],[10,500,550,150],[700,100,600,120]]){const exit=exitDistance({top,height},bottom,current);assert.ok(top+exit-current>bottom);assert.ok(exit>=current);}
 assert.notEqual(exitDistance({top:100,height:400},800,130),exitDistance({top:100,height:400},500,130));
});
test('composer keyboard gate combines focused editors, viewport gap, scale and missing evidence',()=>{
 const clear={editing:false,layoutHeight:800,visualHeight:800,baselineHeight:800,scale:1};
 assert.equal(keyboardMayBeOpen(clear),false);assert.equal(keyboardMayBeOpen({...clear,editing:true}),true);
 assert.equal(keyboardMayBeOpen({...clear,visualHeight:480}),true);assert.equal(keyboardMayBeOpen({...clear,visualHeight:720}),false); // Toolbar-only change.
 assert.equal(keyboardMayBeOpen({...clear,scale:1.3}),true);assert.equal(keyboardMayBeOpen({...clear,visualHeight:undefined}),true);
 assert.equal(keyboardMayBeOpen({...clear,visualHeight:NaN}),true);assert.equal(keyboardMayBeOpen({...clear,visualHeight:0}),true);
});
test('only intended native dialogs opt in; existing close cleanup is reused and composer target is cleared through the shared close on swipe',()=>{
 const read=(file:string)=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
 for(const file of ['components/PostDetailModal.tsx','components/MediaModal.tsx','components/UserInfoModal.tsx','components/Composer.tsx'])assert.match(read(file),/useSwipeDismiss\(dialog/);
 for(const file of ['components/EmojiPickerModal.tsx','account/nosskey.ts'])assert.doesNotMatch(read(file),/useSwipeDismiss|attachSwipeDismiss/);
 assert.match(read('components/Composer.tsx'),/onDismiss:onClose/);assert.match(read('components/Composer.tsx'),/onClose=\{\(\)=>\{controller.clearTarget\(\);setOpen\(false\);\}\}/);assert.match(read('components/Composer.tsx'),/!pickerGuard.active.*!controller.getSnapshot\(\).busy.*!controller.getSnapshot\(\).uploading/);
 assert.match(read('components/MediaModal.tsx'),/player.pause\(\)/);assert.match(read('components/MediaModal.tsx'),/webkitDisplayingFullscreen/);
 const css=read('styles/modal-swipe.css');assert.doesNotMatch(css,/touch-action:\s*none/);assert.match(css,/prefers-reduced-motion/);
});
