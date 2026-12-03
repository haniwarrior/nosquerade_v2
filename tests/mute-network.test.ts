import {eventPublisher} from '../src/nostr/publish';
import {MuteUpdateController} from '../src/mute/update';
import type {AccountController} from '../src/account/controller';
import test from 'node:test';import assert from 'node:assert/strict';
import {createServer} from 'node:http';import {WebSocket,WebSocketServer} from 'ws';
import {createRxNostr,Nip11Registry} from 'rx-nostr';import {seckeySigner} from '@rx-nostr/crypto';
import {verifiedEvent} from '../src/nostr/validation';import {replaceableQuery} from '../src/nostr/replaceable';
import {MuteStore} from '../src/mute/store';import {muteQuery} from '../src/nostr/mutes';
const signer=seckeySigner('1'.repeat(64)),owner=await signer.getPublicKey(),key='2'.repeat(64);
const note=(time:number,tags:string[][]=[],content='',kind=10000)=>signer.signEvent({kind,created_at:time,tags,content});
async function relay(handler:(ws:WebSocket,m:any)=>void){const seen:any[]=[],server=createServer((_req,res)=>{res.setHeader('Content-Type','application/nostr+json');res.end('{}');}),wss=new WebSocketServer({server});wss.on('connection',ws=>ws.on('message',raw=>{const m=JSON.parse(raw.toString());seen.push(m);handler(ws,m);}));await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));return {url:`ws://127.0.0.1:${(server.address()as {port:number}).port}`,seen,close:async()=>{wss.clients.forEach(ws=>ws.terminate());await new Promise<void>(r=>wss.close(()=>server.close(()=>r())));}};}
function client(urls:string[]){const rx=createRxNostr({websocketCtor:WebSocket,verifier:verifiedEvent,skipFetchNip11:true,disconnectTimeout:0,retry:{strategy:'off'}});rx.setDefaultRelays(urls);return rx;}
const send=(ws:WebSocket,id:string,e?:unknown)=>{if(e)ws.send(JSON.stringify(['EVENT',id,e]));ws.send(JSON.stringify(['EOSE',id]));};
test('bounded shared-pool mute query selects newest/smallest ID with partial EOSE/CLOSED/timeout, never unions',async()=>{
 const a=await note(20,[['p',key]]),b=await note(20,[['word','keep']]),winner=[a,b].sort((x,y)=>x.id.localeCompare(y.id))[0];
 const one=await relay((ws,m)=>{if(m[0]==='REQ'){for(const e of [a,b])ws.send(JSON.stringify(['EVENT',m[1],e]));ws.send(JSON.stringify(['EOSE',m[1]]));}}),closed=await relay((ws,m)=>{if(m[0]==='REQ')ws.send(JSON.stringify(['CLOSED',m[1],'restricted']));}),silent=await relay(()=>{}),rx=client([one.url,closed.url,silent.url]);
 try{const q=replaceableQuery(rx,150,[],undefined,undefined,()=>[]),r=await q(owner,10000,new AbortController().signal);assert.equal(r.event?.id,winner.id);assert.deepEqual(r.event?.tags,winner.tags);assert.equal(r.complete,false);assert.equal(r.responded,1);assert.ok(r.relays?.some(r=>r.status==='closed'));assert.ok(r.relays?.some(r=>r.status==='timeout'));assert.ok(one.seen.filter(m=>m[0]==='REQ').every(m=>m[2].authors[0]===owner&&m[2].kinds[0]===10000&&m[2].limit===3));}finally{rx.dispose();await Promise.all([one.close(),closed.close(),silent.close()]);}
});
test('real local relay: complete absence alone falls back to #d=mute; signed invalid legacy rejected',async()=>{
 const legacy=await note(10,[['d','mute'],['p',key]],'',30000),bad=await note(20,[['d','other']],'',30000);let invalid=false;
 const r=await relay((ws,m)=>{if(m[0]==='REQ')send(ws,m[1],m[2].kinds[0]===30000?(invalid?bad:legacy):undefined);}),rx=client([r.url]);
 try{const q=replaceableQuery(rx,300,[]),s=new MuteStore((o,k,signal)=>q(o,k,signal,k===30000?'mute':undefined),{read:async()=>undefined,write:async()=>{},close:()=>{}},()=>undefined);s.configure(owner);await s.ready();await s.refresh();assert.equal(s.getSnapshot().event?.id,legacy.id);assert.equal(s.getSnapshot().fetch,'legacy');const filters=r.seen.filter(m=>m[0]==='REQ').map(m=>m[2]);assert.deepEqual(filters.map(f=>f.kinds[0]),[10000,30000]);assert.deepEqual(filters[1]['#d'],['mute']);s.dispose();invalid=true;const out=await q(owner,30000,new AbortController().signal,'mute');assert.equal(out.event,undefined);assert.equal(out.invalidOnly,true);assert.equal(out.complete,false);}finally{rx.dispose();await r.close();}
});
test('signature/ID/author/expiration/oversize invalid candidates never become an empty verified mute list',async()=>{
 const good=await note(10),other=await seckeySigner('3'.repeat(64)).signEvent({kind:10000,created_at:20,content:'',tags:[]}),expired=await note(20,[['expiration','1']]),big=await note(20,[],'x'.repeat(65536));let items:unknown[]=[];
 const r=await relay((ws,m)=>{if(m[0]==='REQ'){items.forEach(e=>ws.send(JSON.stringify(['EVENT',m[1],e])));send(ws,m[1]);}}),rx=client([r.url]);try{for(const bad of [{...good,sig:'0'.repeat(128)},{...good,id:'0'.repeat(64)},other,expired,big]){items=[bad];const result=await replaceableQuery(rx,300,[])(owner,10000,new AbortController().signal);assert.equal(result.event,undefined);assert.equal(result.complete,false);assert.equal(result.invalidOnly,true);}}finally{rx.dispose();await r.close();}
});
test('NIP11 reduces limit, skips insufficient subscription/message budget; maximum 8 relays; zero read and abort are distinct',async()=>{
 const relays=await Promise.all(Array.from({length:9},()=>relay((ws,m)=>{if(m[0]==='REQ')send(ws,m[1]);}))),rx=client(relays.map(r=>r.url));
 try{for(const r of relays)Nip11Registry.set(r.url,{limitation:{max_limit:1,max_subscriptions:20,max_message_length:1000}});
  const q=replaceableQuery(rx,300,[]),out=await q(owner,10000,new AbortController().signal);assert.equal(out.total,8);assert.equal(out.limited,true);assert.equal(out.complete,false);assert.ok(relays.slice(0,8).every(r=>r.seen.some(m=>m[0]==='REQ'&&m[2].limit===1)));assert.equal(relays[8].seen.length,0);
  rx.setDefaultRelays([relays[0].url]);Nip11Registry.set(relays[0].url,{limitation:{max_subscriptions:1}});assert.equal((await q(owner,10000,new AbortController().signal)).reason,'limit');Nip11Registry.set(relays[0].url,{limitation:{max_message_length:10}});assert.equal((await q(owner,10000,new AbortController().signal)).reason,'limit');
  rx.setDefaultRelays([]);assert.equal((await q(owner,10000,new AbortController().signal)).reason,'unavailable');const job=new AbortController();job.abort();await assert.rejects(muteQuery(rx,()=>[])(owner,10000,job.signal),{name:'AbortError'});
 }finally{rx.dispose();for(const r of relays){Nip11Registry.set(r.url,{});await r.close();}}
});

test('local WebSocket unmute: partial read, signed retry, positive OK, persistence and rollback protection share the pool',async()=>{
 let current=await note(10,[['p',key],['word','keep']]),accepted=false;const ids:string[]=[],saved:any[]=[];
 const online=await relay((ws,m)=>{if(m[0]==='REQ')send(ws,m[1],current);if(m[0]==='EVENT'){ids.push(m[1].id);if(accepted)current=m[1];ws.send(JSON.stringify(['OK',m[1].id,accepted,accepted?'':'denied']));}}),silent=await relay(()=>{}),rx=client([online.url,silent.url]);
 const provider={getPublicKey:()=>signer.getPublicKey(),signEvent:(e:any)=>signer.signEvent(e)},state:any={pubkey:owner,method:'nip07',relaysReady:true,relays:[{url:online.url,read:true,write:true},{url:silent.url,read:true,write:false}]};
 const account={getSnapshot:()=>state,getSigner:()=>provider,subscribe:()=>()=>{},acquireFollowWrite:()=>()=>{}} as unknown as AccountController;
 const store=new MuteStore((o,k,s)=>replaceableQuery(rx,80,[])(o,k,s,k===30000?'mute':undefined),{read:async()=>undefined,write:async c=>{saved.push(c);},close:()=>{}},()=>provider),publish=eventPublisher(rx,200),update=new MuteUpdateController(account,store,publish);
 try{store.configure(owner);await store.ready();await store.refresh();assert.equal(store.getSnapshot().coverage,'partial');await update.remove(key);assert.equal(update.getSnapshot().phase,'error');assert.equal(store.check(key).muted,true);accepted=true;await update.remove(key);assert.equal(update.getSnapshot().phase,'saved');assert.equal(ids.length,2);assert.equal(ids[0],ids[1]);assert.deepEqual(current.tags,[['word','keep']]);assert.equal(store.display(key),'show');assert.equal(saved.at(-1).event.id,current.id);await assert.rejects(publish(await note(1,[['d','mute']],'',30000),[online.url],new AbortController().signal));await assert.rejects(publish(await note(1,[],'',10001),[online.url],new AbortController().signal));}
 finally{update.dispose();store.dispose();rx.dispose();await online.close();await silent.close();}
});
