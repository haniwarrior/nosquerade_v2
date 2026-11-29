import test from 'node:test';
import assert from 'node:assert/strict';
import {seckeySigner} from '@rx-nostr/crypto';
import {TimelineStore,type Note} from '../src/timeline/store';
import {ReplyResolver} from '../src/replyFilter/resolver';
const self=seckeySigner('1'.repeat(64)),other=seckeySigner('3'.repeat(64));
const owner=await self.getPublicKey(),settings={scope:'all' as const,includeOwn:true};
const wait=async(fn:()=>boolean)=>{for(let i=0;i<600;i++){if(fn())return;await new Promise(r=>setTimeout(r,5));}throw Error('timeout');};
async function burst(count=100){const parents:Note[]=[],replies:Note[]=[];for(let i=0;i<count;i++){const p=await self.signEvent({kind:1,created_at:1,content:'parent '+i,tags:[]});parents.push(p);replies.push(await other.signEvent({kind:1,created_at:2,content:'reply '+i,tags:[['e',p.id,'','reply'],['p',owner]]}));}return {parents,replies};}
test('100 distinct-parent candidates survive a burst; background parent reads remain serial and evidence remains usable',async()=>{
 const {parents,replies}=await burst(),store=new TimelineStore(10,[]);store.reset(false,owner);store.setReplyFilter(owner,[],settings);let active=0,peak=0,calls=0;
 const resolver=new ReplyResolver(store,async ref=>{active++;peak=Math.max(peak,active);calls++;await new Promise(r=>setImmediate(r));active--;return parents.find(p=>p.id===ref.id)!;},store.knownEvent,()=>({owner,authors:[],settings}));
 store.setFeedTab('inbox');store.setAtTop(true);const start=performance.now();try{for(const reply of replies)resolver.offer(reply);await wait(()=>store.getSnapshot().inboxNotes?.length===100);assert.equal(peak,1);assert.equal(calls,100);console.log('100-parent burst measured ms:',Math.round(performance.now()-start));}finally{resolver.dispose();}
});

import {LookupError} from '../src/nostr/repository';
import {PARENT_LIMITS} from '../src/replyFilter/resolver';
test('transient failure retries finitely, shared parent deduplicates; missing proof never displays',async()=>{
 const {parents,replies}=await burst(3),store=new TimelineStore(10,[]);store.reset(false,owner);store.setReplyFilter(owner,[],settings);store.setFeedTab('inbox');store.setAtTop(true);let calls=0;
 const phases:string[]=[];const resolver=new ReplyResolver(store,async ref=>{calls++;if(calls===1)throw new LookupError('network',undefined,'closed');if(ref.id===parents[1].id)throw new LookupError('not-found');return parents[0];},store.knownEvent,()=>({owner,authors:[],settings}),(_p,d)=>phases.push(String(d?.reason)),{...PARENT_LIMITS,retryMs:10});
 try{resolver.offer(replies[0]);resolver.offer(replies[0]);resolver.offer(replies[1]);await wait(()=>store.getSnapshot().inboxNotes?.length===1);assert.ok(phases.includes('closed'));assert.ok(phases.includes('not-found'));assert.equal(calls,3);assert.equal(store.getSnapshot().inboxNotes?.[0].id,replies[0].id);}finally{resolver.dispose();}
});
test('start budget yields with candidates retained; timeout and reset abort reads without accepting late parents',async()=>{
 const {parents,replies}=await burst(3),store=new TimelineStore(10,[]);store.reset(false,owner);store.setReplyFilter(owner,[],settings);store.setFeedTab('inbox');store.setAtTop(true);let calls=0;const phases:string[]=[];
 const resolver=new ReplyResolver(store,async ref=>{calls++;return parents.find(p=>p.id===ref.id)!;},store.knownEvent,()=>({owner,authors:[],settings}),p=>phases.push(p),{...PARENT_LIMITS,starts:1,windowMs:40});
 try{for(const n of replies)resolver.offer(n);await wait(()=>store.getSnapshot().inboxNotes?.length===3);assert.equal(calls,3);assert.ok(phases.includes('reply-parent.budget'));}finally{resolver.dispose();}
 const reasons:string[]=[];let aborted=0;const slow=new ReplyResolver(store,async(_ref,signal)=>new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>{aborted++;reject(new DOMException('abort','AbortError'));},{once:true})),()=>undefined,()=>({owner,authors:[],settings}),(_p,d)=>reasons.push(String(d?.reason)),{...PARENT_LIMITS,timeoutMs:10,retryMs:10});
 try{slow.offer(replies[0]);await wait(()=>reasons.filter(r=>r==='timeout').length===2);assert.equal(aborted,2);slow.offer(replies[1]);await new Promise(r=>setImmediate(r));slow.reset(true);assert.equal(aborted,3);}finally{slow.dispose();}
});
