import {test} from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'node:http';import {WebSocket,WebSocketServer} from 'ws';import {seckeySigner} from '@rx-nostr/crypto';import {createRxNostr} from 'rx-nostr';import {verifiedEvent} from '../src/nostr/validation';import {replaceableQuery} from '../src/nostr/replaceable';import {eventPublisher} from '../src/nostr/publish';import type {Note} from '../src/timeline/store';
const signer=seckeySigner('3'.repeat(64)),owner=await signer.getPublicKey();
async function relay(events:Note[],mode:'eose'|'silent'|'closed'|'alternate'='eose'){
 const server=createServer((_q,r)=>r.end('{}')),wss=new WebSocketServer({server}),requests:any[][]=[],sent:Note[]=[],closes:string[]=[];
 wss.on('connection',ws=>ws.on('message',raw=>{const message=JSON.parse(raw.toString());if(message[0]==='CLOSE'){closes.push(message[1]);return;}if(message[0]==='EVENT'){sent.push(message[1]);ws.send(JSON.stringify(['OK',message[1].id,true,'']));return;}if(message[0]!=='REQ')return;requests.push(message);if(mode==='silent'||mode==='alternate'&&requests.length===1)return;if(mode==='closed'){ws.send(JSON.stringify(['CLOSED',message[1],'blocked']));return;}for(const e of events)ws.send(JSON.stringify(['EVENT',message[1],e]));ws.send(JSON.stringify(['EOSE',message[1]]));}));
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));return {url:`ws://127.0.0.1:${(server.address() as any).port}`,requests,sent,closes,close:async()=>{for(const socket of wss.clients)socket.terminate();await new Promise<void>(r=>wss.close(()=>server.close(()=>r())));}};
}
test('finite shared-pool kind3 queries honor read relays, EOSE count, partial failures and verified latest; publish writes only and CLOSE',async()=>{
 const a=await signer.signEvent({kind:3,created_at:1,content:'old',tags:[]}),b=await signer.signEvent({kind:3,created_at:2,content:'new',tags:[]});const read=await relay([a,{...b,id:'f'.repeat(64)},b]),silent=await relay([],'silent'),write=await relay([]),rx=createRxNostr({websocketCtor:WebSocket,verifier:verifiedEvent,skipFetchNip11:true,connectionStrategy:'lazy',disconnectTimeout:0,retry:{strategy:'off'}});
 rx.setDefaultRelays([{url:read.url,read:true,write:false},{url:silent.url,read:true,write:false},{url:write.url,read:false,write:true}]);
 try{const result=await replaceableQuery(rx,80)(owner,3,new AbortController().signal);assert.equal(result.event?.id,b.id);assert.equal(result.responded,1);assert.equal(result.complete,false);assert.equal(write.requests.length,0);for(const r of [read,silent]){assert.equal(r.requests.length,1);assert.deepEqual(r.requests[0][2].authors,[owner]);assert.deepEqual(r.requests[0][2].kinds,[3]);assert.equal(r.requests[0][2].limit,3);}
 const signed=await signer.signEvent({kind:3,created_at:3,content:'kept',tags:[['p','a'.repeat(64),'','pet']]});const published=await eventPublisher(rx,200)(signed,[write.url],new AbortController().signal);assert.equal(published.accepted,true);assert.equal(write.sent[0].id,signed.id);assert.equal(read.sent.length,0);assert.equal(silent.sent.length,0);
 await new Promise(r=>setTimeout(r,30));assert.equal(read.closes.length,1);assert.equal(silent.closes.length,1);
 }finally{rx.dispose();await Promise.all([read.close(),silent.close(),write.close()]);}
});
test('EOSE with missing kind3 is distinct from all CLOSED/timeouts; no automatic retries',async()=>{
 for(const mode of ['eose','closed','silent'] as const){const r=await relay([],mode),rx=createRxNostr({websocketCtor:WebSocket,verifier:verifiedEvent,skipFetchNip11:true,connectionStrategy:'lazy',disconnectTimeout:0,retry:{strategy:'off'}});rx.setDefaultRelays([r.url]);try{const result=await replaceableQuery(rx,50)(owner,3,new AbortController().signal);assert.equal(result.responded,mode==='eose'?1:0);assert.equal(result.event,undefined);assert.equal(result.complete,mode==='eose');assert.equal(r.requests.length,1);}finally{rx.dispose();await r.close();}}
});

test('concurrent same-owner kind3 queries count only their own EOSE, never another query completion',async()=>{
 const r=await relay([],'alternate'),rx=createRxNostr({websocketCtor:WebSocket,verifier:verifiedEvent,skipFetchNip11:true,connectionStrategy:'lazy',disconnectTimeout:0,retry:{strategy:'off'}});rx.setDefaultRelays([r.url]);try{
 const query=replaceableQuery(rx,100),[silent,completed]=await Promise.all([query(owner,3,new AbortController().signal),query(owner,3,new AbortController().signal)]);
 assert.equal(silent.responded,0);assert.equal(silent.complete,false);assert.equal(completed.responded,1);assert.equal(completed.complete,true);assert.equal(r.requests.length,2);assert.notEqual(r.requests[0][1],r.requests[1][1]);
 }finally{rx.dispose();await r.close();}
});
