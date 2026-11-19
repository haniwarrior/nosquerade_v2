import {test} from 'node:test';
import assert from 'node:assert/strict';
import {restoreTimelinePosition,captureTimelinePosition} from '../src/persistence/scroll';
const id='a'.repeat(64);
function environment(){
 const names=['window','document','requestAnimationFrame','cancelAnimationFrame','scrollY','innerHeight'] as const,original=new Map(names.map(n=>[n,Object.getOwnPropertyDescriptor(globalThis,n)]));
 let y=20,top=300,measuring=false,fixed=false,hidden=false,done=0;const calls:number[]=[],events=new Map<string,()=>void>(),frames=new Map<number,FrameRequestCallback>();let frame=0;
 const card={dataset:{eventId:id},closest:()=>hidden?{}:null,getBoundingClientRect:()=>({top,bottom:top+200}),querySelector:()=>measuring?{}:null};
 const timeline={dataset:{feed:'home'},closest:()=>hidden?{}:null,querySelectorAll:()=>[card]};
 const win={addEventListener:(n:string,fn:()=>void)=>events.set(n,fn),removeEventListener:(n:string)=>events.delete(n),scrollTo:({top:value}:{top:number})=>{calls.push(value);top+=y-value;y=value;}};
 const doc={body:{get style(){return {position:fixed?'fixed':'',top:fixed?'-400px':''};}},querySelector:(s:string)=>s==='.topbar'?{getBoundingClientRect:()=>({bottom:60})}:timeline,querySelectorAll:()=>[card]};
 const values={window:win,document:doc,requestAnimationFrame:(fn:FrameRequestCallback)=>{frames.set(++frame,fn);return frame;},cancelAnimationFrame:(id:number)=>frames.delete(id),get scrollY(){return y;},innerHeight:600};
 for(const n of names)Object.defineProperty(globalThis,n,n==='scrollY'?{configurable:true,get:()=>y}:{configurable:true,writable:true,value:values[n]});
 return {calls,events,frame:()=>{const all=[...frames.values()];frames.clear();for(const f of all)f(0);},change:(v:{y?:number;top?:number;measuring?:boolean;fixed?:boolean;hidden?:boolean;feed?:string})=>{if(v.y!==undefined)y=v.y;if(v.top!==undefined)top=v.top;if(v.measuring!==undefined)measuring=v.measuring;if(v.fixed!==undefined)fixed=v.fixed;if(v.hidden!==undefined)hidden=v.hidden;if(v.feed!==undefined)timeline.dataset.feed=v.feed;},done:()=>{done++;},ended:()=>done,close:()=>{for(const n of names){const d=original.get(n);if(d)Object.defineProperty(globalThis,n,d);else Reflect.deleteProperty(globalThis,n);}}};
}
test('one anchor scroll after measurement, no repeated correction after viewport/layout changes',()=>{
 const f=environment();try{f.change({measuring:true});const stop=restoreTimelinePosition({id,top:70,y:999},f.done);f.frame();f.frame();assert.equal(f.calls.length,0);f.change({measuring:false});f.frame();assert.deepEqual(f.calls,[250]);assert.equal(f.ended(),1);f.change({top:100});f.frame();assert.equal(f.calls.length,1);stop();assert.equal(f.ended(),1);}finally{f.close();}
});
test('missing anchor, hidden timeline, user input or a modal never force a page scroll',()=>{
 for(const mode of ['missing','hidden','user','modal']){const f=environment();try{if(mode==='hidden')f.change({hidden:true});if(mode==='modal')f.change({fixed:true});const stop=restoreTimelinePosition({id:mode==='missing'?'b'.repeat(64):id,top:60,y:400},f.done);if(mode==='user')f.events.get('pointerdown')!();f.frame();f.frame();assert.equal(f.calls.length,0);assert.equal(f.ended(),1);stop();}finally{f.close();}}
});
test('capture uses visible event/top, locked-body original Y, and keeps previous timeline position in settings',()=>{
 const f=environment();try{assert.deepEqual(captureTimelinePosition(),{id,top:300,y:20});f.change({fixed:true});assert.deepEqual(captureTimelinePosition(),{id,top:300,y:400});f.change({hidden:true});const prior={id,top:80,y:1000};assert.deepEqual(captureTimelinePosition(prior),prior);}finally{f.close();}
});

test('shorter folded cards or smaller viewports keep the anchor card visible instead of applying an impossible old offset',()=>{
 for(const mode of ['folded','viewport']){const f=environment();try{if(mode==='viewport')Object.defineProperty(globalThis,'innerHeight',{configurable:true,writable:true,value:320});restoreTimelinePosition({id,top:mode==='folded'?-3000:500,y:400},f.done);f.frame();f.frame();assert.deepEqual(f.calls,mode==='folded'?[420]:[40]);assert.equal(f.ended(),1);}finally{f.close();}}
});

test('inbox scroll never overwrites the persisted home anchor',()=>{
 const f=environment();try{const prior={id,top:80,y:1000};f.change({feed:'inbox',y:700});assert.deepEqual(captureTimelinePosition(prior),prior);assert.equal(captureTimelinePosition(),undefined);f.change({feed:'home'});assert.deepEqual(captureTimelinePosition(prior),{id,top:300,y:700});}finally{f.close();}
});
