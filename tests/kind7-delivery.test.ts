import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {WebSocket,WebSocketServer} from 'ws';
import {seckeySigner} from '@rx-nostr/crypto';
import {Nip11Registry} from 'rx-nostr';
import {createTimelineClient} from '../src/nostr/client';
import {TimelineStore,type Note} from '../src/timeline/store';
import {eventSource} from '../src/nostr/eventSource';
import {resolveRepostTarget} from '../src/compose/resolve';
import {repostPayload} from '../src/compose/repost';
import {ComposerController} from '../src/compose/controller';
import {Preferences} from '../src/account/preferences';
import {replyableComment,supportedComment} from '../src/post/comment';
import {verifiedEvent} from '../src/nostr/validation';
const wait=async(fn:()=>unknown)=>{for(let i=0;i<1000;i++){if(fn())return;await new Promise(r=>setTimeout(r,5));}throw Error('timeout');};
test('dedicated Reaction subscription preserves actual source through Store, resolver and repost publication',async()=>{
 const signer=seckeySigner('1'.repeat(64)),other=seckeySigner('2'.repeat(64)),owner=await signer.getPublicKey(),original=await signer.signEvent({kind:1,created_at:1,content:'original',tags:[]}),reaction=await other.signEvent({kind:7,created_at:2,content:'🌱',tags:[['e',original.id],['p',owner],['k','1']]});
 const server=createServer(),wss=new WebSocketServer({server}),sent:Note[]=[];
 wss.on('connection',ws=>ws.on('message',raw=>{const m=JSON.parse(raw.toString());if(m[0]==='EVENT'){sent.push(m[1]);ws.send(JSON.stringify(['OK',m[1].id,true,'']));}if(m[0]==='REQ'){if(m[2].kinds?.includes(7)&&m[2]['#p'])ws.send(JSON.stringify(['EVENT',m[1],reaction]));ws.send(JSON.stringify(['EOSE',m[1]]));}}));
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const local=`ws://127.0.0.1:${(server.address() as {port:number}).port}`,url='wss://reaction-source.example';Nip11Registry.set(url,{});Nip11Registry.set(new URL(url).href,{});
 class RoutedSocket extends WebSocket{constructor(u:string|URL){super(new URL(u).hostname==='reaction-source.example'?local:String(u));}}
 const store=new TimelineStore(0,[]),client=createTimelineClient(store,{relays:[url],websocketCtor:RoutedSocket});
 try{client.setTimeline(owner,[owner]);client.setReactionAccount(owner);await wait(()=>!!store.findEvent(reaction.id));const received=store.findEvent(reaction.id)!;assert.equal(eventSource(received),url);assert.equal(JSON.stringify(received),JSON.stringify(reaction));const target=await resolveRepostTarget(received,client.getEvent,new AbortController().signal);assert.equal(target.relayHint,url);const event=await signer.signEvent(repostPayload(target.event,target.relayHint));assert.equal((await client.publish(event,[url],new AbortController().signal)).accepted,true);assert.equal(sent[0].kind,16);assert.deepEqual(sent[0].tags,[['e',reaction.id,url],['p',reaction.pubkey],['k','7']]);assert.equal(eventSource(structuredClone(received)),undefined);
 }finally{client();for(const ws of wss.clients)ws.terminate();server.closeAllConnections();await new Promise<void>(r=>wss.close(()=>server.close(()=>r())));}
});
test('Reply completion requires real relay OK; reject/timeout/exception preserve draft and same signed retry',async()=>{
 const signer=seckeySigner('3'.repeat(64)),owner=await signer.getPublicKey(),original=await signer.signEvent({kind:1,created_at:1,content:'original',tags:[]}),reaction=await signer.signEvent({kind:7,created_at:2,content:'🌱',tags:[['e',original.id],['p',owner]]});
 const server=createServer(),wss=new WebSocketServer({server}),received:Note[]=[],saved=new Map<string,Note>();let mode='hold',release=()=>{};
 wss.on('connection',ws=>ws.on('message',raw=>{const m=JSON.parse(raw.toString());if(m[0]==='EVENT'){received.push(m[1]);const accept=()=>{saved.set(m[1].id,m[1]);ws.send(JSON.stringify(['OK',m[1].id,true,'']));};if(mode==='hold')release=accept;else if(mode==='accept')accept();else if(mode==='reject')ws.send(JSON.stringify(['OK',m[1].id,false,'blocked: test']));}if(m[0]==='REQ'){for(const id of m[2].ids??[])if(saved.has(id))ws.send(JSON.stringify(['EVENT',m[1],saved.get(id)]));ws.send(JSON.stringify(['EOSE',m[1]]));}}));
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const url=`ws://127.0.0.1:${(server.address() as {port:number}).port}`,client=createTimelineClient(new TimelineStore(0,[]),{relays:[url],websocketCtor:WebSocket,publishTimeoutMs:1000});let signs=0,throws=false;
 const memory=new Map<string,string>(),prefs=new Preferences({getItem:k=>memory.get(k)??null,setItem:(k,v)=>{memory.set(k,v);},removeItem:k=>{memory.delete(k);}}),extension={getPublicKey:async()=>owner,signEvent:async(e:any)=>{signs++;return signer.signEvent(e);}},controller=new ComposerController({getSnapshot:()=>({pubkey:owner,relays:[{url,read:true,write:true}]} as any),subscribe:()=>()=>{}},()=>extension,async(...args)=>{if(throws)throw Error('test publish exception');return client.publish(...args);},{preferences:prefs,knownEvent:id=>id===reaction.id?reaction:undefined,lookup:async()=>reaction});
 try{client.setTimeline(owner,[owner]);controller.setDraft('reply https://example.com/attached.png');controller.setTarget({mode:'reply',event:reaction});const sending=controller.send();await wait(()=>received.length===1);assert.equal(controller.getSnapshot().draft,'reply https://example.com/attached.png');assert.ok(controller.getSnapshot().target);assert.equal(replyableComment(received[0]),true);assert.equal(supportedComment(received[0]),true);release();await sending;assert.equal(controller.getSnapshot().error,undefined);assert.equal(controller.getSnapshot().draft,'');assert.equal(await verifiedEvent(received[0]),true);const readback=await new Promise<Note>((resolve,reject)=>{const socket=new WebSocket(url),timer=setTimeout(()=>{socket.terminate();reject(Error('readback timeout'));},2000);socket.on('open',()=>socket.send(JSON.stringify(['REQ','readback',{ids:[received[0].id],kinds:[1111],limit:1}])));socket.on('message',raw=>{const m=JSON.parse(raw.toString());if(m[0]==='EVENT'){clearTimeout(timer);socket.close();resolve(m[2]);}});});assert.deepEqual(readback,received[0]);assert.equal(await verifiedEvent(readback),true);
 for(const failure of ['reject','timeout','exception']){mode=failure;throws=failure==='exception';controller.setDraft(failure);controller.setTarget({mode:'reply',event:reaction});await controller.send();assert.ok(controller.getSnapshot().error);assert.equal(controller.getSnapshot().draft,failure);assert.ok(controller.getSnapshot().target);const count=signs;throws=false;mode='accept';await controller.send();assert.equal(signs,count);assert.equal(controller.getSnapshot().draft,'');if(failure!=='exception')assert.equal(received.at(-1)!.id,received.at(-2)!.id);}
 }finally{controller.dispose();client();for(const ws of wss.clients)ws.terminate();server.closeAllConnections();await new Promise<void>(r=>wss.close(()=>server.close(()=>r())));}
});
