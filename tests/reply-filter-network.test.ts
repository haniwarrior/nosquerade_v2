import test from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'node:http';import {WebSocket,WebSocketServer} from 'ws';import {seckeySigner} from '@rx-nostr/crypto';
import {createTimelineClient} from '../src/nostr/client';import {TimelineStore,type Note} from '../src/timeline/store';
const self=seckeySigner('1'.repeat(64)),follow=seckeySigner('2'.repeat(64)),stranger=seckeySigner('3'.repeat(64)),owner=await self.getPublicKey(),author=await follow.getPublicKey(),outside=await stranger.getPublicKey();
const root=await self.signEvent({kind:1,tags:[],content:'own parent',created_at:1}),otherRoot=await follow.signEvent({kind:1,tags:[],content:'other parent',created_at:1});
async function comment(kind:number,who= stranger,parent=root){return who.signEvent({kind,tags:kind===1?[['e',parent.id,'','reply'],['p',owner],['p',author]]:[['E',parent.id,'',parent.pubkey],['K','1'],['P',parent.pubkey],['e',parent.id,'',parent.pubkey],['k','1'],['p',parent.pubkey]],content:'reply',created_at:2});}
const wait=async(f:()=>unknown)=>{for(let i=0;i<300;i++){if(f())return;await new Promise(r=>setTimeout(r,10));}throw Error('timeout');};
async function relay(limits:object={},mode:'eose'|'closed'|'silent'='eose'){
 const server=createServer((_q,r)=>r.end(JSON.stringify({limitation:limits}))),wss=new WebSocketServer({server}),requests:any[][]=[],closes:string[]=[],all=new Map<WebSocket,Map<string,any>>();let connections=0,peak=0;
 const one=await comment(1),two=await comment(1111),participant=await comment(1,stranger,otherRoot),mention=await stranger.signEvent({kind:1,created_at:2,content:'mention only',tags:[['p',owner]]}),regular=await follow.signEvent({kind:1,created_at:3,content:'follow',tags:[]});
 wss.on('connection',ws=>{connections++;all.set(ws,new Map());ws.on('message',raw=>{const m=JSON.parse(raw.toString());if(m[0]==='CLOSE'){closes.push(m[1]);all.get(ws)!.delete(m[1]);return;}if(m[0]!=='REQ')return;requests.push(m);all.get(ws)!.set(m[1],m[2]);peak=Math.max(peak,all.get(ws)!.size);const f=m[2];
 if(f.ids){for(const n of [root,otherRoot])if(f.ids.includes(n.id))ws.send(JSON.stringify(['EVENT',m[1],n]));}
 else if(f['#p']&&f.kinds[0]===1){if(mode==='silent')return;if(mode==='closed'){all.get(ws)!.delete(m[1]);ws.send(JSON.stringify(['CLOSED',m[1],'blocked']));return;}for(const n of [one,two,participant,mention,{...one,sig:'0'.repeat(128)}])ws.send(JSON.stringify(['EVENT',m[1],n]));}
 else if(f.authors?.includes(author))ws.send(JSON.stringify(['EVENT',m[1],regular]));ws.send(JSON.stringify(['EOSE',m[1]]));});});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));return {url:`ws://127.0.0.1:${(server.address() as any).port}`,requests,closes,one,two,regular,stats:()=>({connections,peak}),push:(n:Note)=>{for(const [ws,subs]of all)for(const [id,f]of subs)if(!f.ids&&ws.readyState===1)ws.send(JSON.stringify(['EVENT',id,n]));},close:async()=>{for(const ws of wss.clients)ws.terminate();await new Promise<void>(r=>wss.close(()=>server.close(()=>r())));}};
}
test('default optional #p stream shares pool, verifies real parent before acceptance; scope/checkbox changes never reissue follow or reaction REQ',async()=>{
 const r=await relay(),store=new TimelineStore(100,[r.url]),client=createTimelineClient(store,{relays:[r.url],websocketCtor:WebSocket});
 const feed=()=>r.requests.filter(m=>m[2].authors?.includes(author)),inbox=()=>r.requests.filter(m=>m[2]['#p']&&m[2].kinds[0]===1),reaction=()=>r.requests.filter(m=>m[2].kinds[0]===7);
 try{client.setTimeline(owner,[author]);client.setReactionAccount(owner);client.setReplyFilter(owner,{scope:'all',includeOwn:true});await wait(()=>store.getSnapshot().visibleNotes?.length===3);await wait(()=>r.requests.filter(m=>m[2].ids).length===2);assert.equal(store.getSnapshot().notes.filter(n=>n.pubkey===outside).length,2);assert.equal(feed().length,1);assert.equal(inbox().length,1);assert.equal(reaction().length,1);assert.deepEqual(inbox()[0][2],{kinds:[1,1111],'#p':[owner],limit:100});assert.ok(feed()[0][2].authors);assert.equal(feed()[0][2]['#p'],undefined);assert.equal(r.stats().connections,1);assert.ok(r.stats().peak<=4);assert.equal(r.requests.filter(m=>m[2].ids).length,2,'two distinct parent IDs (one notification-only participant rejected)');
 for(let i=0;i<4;i++){store.setFeedTab('inbox');store.setFeedTab('home');}assert.equal(inbox().length,1,'tab switching reuses stream');
 for(const scope of ['following','own','all'] as const)client.setReplyFilter(owner,{scope,includeOwn:true});await new Promise(r=>setTimeout(r,20));assert.equal(feed().length,1);assert.equal(inbox().length,1);assert.equal(reaction().length,1);
 client.setReplyFilter(owner,{scope:'all',includeOwn:false},{scope:'all',includeOwn:false});await wait(()=>r.closes.includes(inbox()[0][1]));assert.equal(store.getSnapshot().visibleNotes?.length,1);assert.equal(store.getSnapshot().notes.length,3);client.setReplyFilter(owner,{scope:'all',includeOwn:true});await wait(()=>inbox().length===2);assert.equal(store.getSnapshot().visibleNotes?.length,3);assert.equal(r.requests.filter(m=>m[2].ids).length,2);
 client.setReplyFilter(owner,{scope:'none',includeOwn:true});await new Promise(r=>setTimeout(r,20));assert.equal(inbox().length,2,'home scope does not stop recipient stream needed by inbox tab');assert.equal(store.getSnapshot().visibleNotes?.length,1);assert.equal(store.getSnapshot().notes.length,3);client.setReplyFilter(owner,{scope:'own',includeOwn:true});assert.equal(inbox().length,2);assert.equal(store.getSnapshot().visibleNotes?.length,3);
 r.push(r.one);await new Promise(r=>setTimeout(r,20));assert.equal(store.getSnapshot().notes.length,3);assert.equal(feed().length,1);client.setTimeline(undefined,[]);client.setReplyFilter(undefined,{scope:'all',includeOwn:true});await wait(()=>r.closes.includes(inbox()[1][1]));assert.equal(store.getSnapshot().notes.length,0);
 }finally{client();await r.close();}
});
test('NIP11 capacity/message/max_limit constraints skip optional stream without sacrificing follow/Reaction; CLOSED never retries',async()=>{
 for(const limits of [{max_subscriptions:6},{max_message_length:120},{max_limit:0}]){const r=await relay(limits),store=new TimelineStore(0,[r.url]),client=createTimelineClient(store,{relays:[r.url],websocketCtor:WebSocket});try{client.setTimeline(owner,[author]);client.setReactionAccount(owner);client.setReplyFilter(owner,{scope:'all',includeOwn:true});await wait(()=>r.requests.length>0||store.getSnapshot().timelineReports.length>0);await new Promise(r=>setTimeout(r,80));assert.equal(r.requests.some(m=>m[2]['#p']&&m[2].kinds[0]===1),false);if('max_subscriptions'in limits){assert.equal(r.requests.filter(m=>m[2].authors).length,1);assert.equal(r.requests.filter(m=>m[2].kinds[0]===7).length,1);}}finally{client();await r.close();}}
 const r=await relay({},'closed'),store=new TimelineStore(0,[r.url]),client=createTimelineClient(store,{relays:[r.url],websocketCtor:WebSocket});try{client.setTimeline(owner,[author]);client.setReplyFilter(owner,{scope:'all',includeOwn:true});await wait(()=>r.requests.some(m=>m[2]['#p']));await new Promise(r=>setTimeout(r,80));assert.equal(r.requests.filter(m=>m[2]['#p']).length,1);}finally{client();await r.close();}
});
test('read relay and account switching stop old recipient streams and ignore late events; partial setting changes preserve read sockets',async()=>{
 const first=await relay(),second=await relay(),store=new TimelineStore(0,[first.url]),client=createTimelineClient(store,{relays:[first.url],websocketCtor:WebSocket});try{
 client.setTimeline(owner,[author]);client.setReplyFilter(owner,{scope:'all',includeOwn:true});await wait(()=>store.getSnapshot().notes.length===3);const inbox=first.requests.find(m=>m[2]['#p'])!;client.setRelays([{url:first.url,read:true,write:false}]);assert.equal(first.requests.filter(m=>m[2]['#p']).length,1);client.setRelays([{url:second.url,read:true,write:false}]);await wait(()=>second.requests.some(m=>m[2]['#p']));await wait(()=>first.closes.includes(inbox[1]));assert.equal(first.stats().connections,1);
 client.setTimeline(author,[]);client.setReplyFilter(author,{scope:'all',includeOwn:true});await wait(()=>second.requests.some(m=>m[2]['#p']?.[0]===author));first.push(first.one);await new Promise(r=>setTimeout(r,20));assert.equal(store.getSnapshot().notes.some(n=>n.id===first.one.id),false);
 }finally{client();await Promise.all([first.close(),second.close()]);}
});

import {createRxNostr} from 'rx-nostr';import {verifiedEvent} from '../src/nostr/validation';import {subscribeReplyInbox} from '../src/nostr/replyInbox';
test('EOSE deadline and cancellation CLOSE only optional recipient stream, without retry',async()=>{
 const r=await relay({},'silent'),rx=createRxNostr({websocketCtor:WebSocket,verifier:verifiedEvent,skipFetchNip11:true,connectionStrategy:'lazy',retry:{strategy:'off'}});rx.setDefaultRelays([r.url]);let timeout=false;try{
 const stop=subscribeReplyInbox(rx,owner,[author],[r.url],()=>assert.fail('no event'),(_o,code)=>{if(code==='fetch-timeout')timeout=true;},undefined,40);await wait(()=>r.closes.length===1);assert.equal(timeout,true);assert.equal(r.requests.length,1);stop();
 const cancel=subscribeReplyInbox(rx,owner,[author],[r.url],()=>{},undefined,undefined,1000);await wait(()=>r.requests.length===2);cancel();await wait(()=>r.closes.length===2);assert.equal(r.requests.length,2);
 }finally{rx.dispose();await r.close();}
});

import {npub} from '../src/account/nip07';
test('shared recipient stream accepts only explicit mentions, independently of home scopes and without parent requests',async()=>{
 const r=await relay(),store=new TimelineStore(0,[r.url]),client=createTimelineClient(store,{relays:[r.url],websocketCtor:WebSocket});try{
 client.setTimeline(owner,[author]);client.setReplyFilter(owner,{scope:'none',includeOwn:true},{scope:'none',includeOwn:true});await wait(()=>store.getSnapshot().notes.length===3);
 // The two initial parent reads are independent of the later mention/tab action.
 await wait(()=>r.requests.filter(m=>m[2].ids).length===2);const before=r.requests.length,mention=await stranger.signEvent({kind:1,created_at:10,content:npub(owner),tags:[['p',owner]]});r.push(mention);await wait(()=>store.getSnapshot().notes.some(n=>n.id===mention.id));assert.equal(store.getSnapshot().visibleNotes?.some(n=>n.id===mention.id),false);store.setFeedTab('inbox');assert.equal(store.getSnapshot().inboxNotes?.some(n=>n.id===mention.id),true);store.setFeedTab('home');assert.equal(r.requests.length,before,'no extra reference or tab REQ');assert.equal(r.stats().connections,1);
 }finally{client();await r.close();}
});

test('recipient history respects a positive NIP11 max_limit below100 without an extra stream',async()=>{
 const r=await relay({max_limit:5}),store=new TimelineStore(0,[r.url]),client=createTimelineClient(store,{relays:[r.url],websocketCtor:WebSocket});try{client.setTimeline(owner,[author]);client.setReactionAccount(owner);client.setReplyFilter(owner,{scope:'all',includeOwn:true});await wait(()=>store.getSnapshot().notes.length===3);const requests=r.requests.filter(m=>m[2]['#p']&&m[2].kinds.includes(1111));assert.equal(requests.length,1);assert.equal(requests[0][2].limit,5);}finally{client();await r.close();}
});
