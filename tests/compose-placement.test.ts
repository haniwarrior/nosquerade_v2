import {test} from 'node:test';import assert from 'node:assert/strict';
import {usableTextarea,composePlacement} from '../src/compose/placement';
test('textarea usability: fully visible, partial editable area, header occlusion, below viewport',()=>{
 assert.equal(usableTextarea(80,150,60,500),true);
 assert.equal(usableTextarea(20,90,60,500),false);
 assert.equal(usableTextarea(40,110,60,500),true);
 assert.equal(usableTextarea(-100,-30,60,500),false);
 assert.equal(usableTextarea(510,580,60,500),false);
 assert.equal(usableTextarea(470,540,60,500),false);
});
test('capture placement before async resolution, detail and existing overlay take priority',async()=>{
 const descriptors=new Map(['document','window'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));let top=80,overlay=false;const textarea={getClientRects:()=>[{}],getBoundingClientRect:()=>({top,bottom:top+70,width:200})};
 Object.defineProperty(globalThis,'window',{configurable:true,value:{innerHeight:500}});
 Object.defineProperty(globalThis,'document',{configurable:true,value:{querySelector:(selector:string)=>selector==='.compose-modal[open]'?overlay:selector==='header.topbar'?{getBoundingClientRect:()=>({bottom:60})}:textarea}});
 try{const opener={closest:()=>null} as unknown as HTMLElement;const captured=composePlacement(opener);top=-200;await Promise.resolve();assert.equal(captured,'inline');assert.equal(composePlacement(opener),'overlay');top=80;overlay=true;assert.equal(composePlacement(opener),'overlay');overlay=false;assert.equal(composePlacement({closest:()=>({})} as unknown as HTMLElement),'overlay');}
 finally{for(const [key,descriptor]of descriptors){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else Reflect.deleteProperty(globalThis,key);}}
});
