import {npub} from '../src/account/nip07';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {WebSocket,WebSocketServer} from 'ws';
import {seckeySigner} from '@rx-nostr/crypto';
import {createTimelineClient} from '../src/nostr/client';
import {TimelineStore,type Note} from '../src/timeline/store';
import {ComposerController} from '../src/compose/controller';
import type {AccountState} from '../src/account/controller';
const wait=async(fn:()=>boolean)=>{for(let i=0;i<300;i++){if(fn())return;await new Promise(r=>setTimeout(r,10));}throw Error('timeout');};
async function relay(mode:'accept'|'reject'|'hang'){
 const events:Note[]=[],messages:string[]=[];let connections=0;
 const server=createServer((_q,r)=>{r.setHeader('Content-Type','application/nostr+json');r.end('{}');}),wss=new WebSocketServer({server});
 wss.on('connection',ws=>{connections++;ws.on('message',raw=>{const m=JSON.parse(raw.toString());messages.push(m[0]);if(m[0]==='REQ')ws.send(JSON.stringify(['EOSE',m[1]]));if(m[0]==='EVENT'){events.push(m[1]);if(mode!=='hang')ws.send(JSON.stringify(['OK',m[1].id,mode==='accept',mode==='accept'?'':'blocked: test']));}});});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 return {url:`ws://127.0.0.1:${(server.address()as {port:number}).port}`,events,messages,connections:()=>connections,active:()=>wss.clients.size,close:async()=>{for(const ws of wss.clients)ws.terminate();await new Promise<void>(r=>wss.close(()=>server.close(()=>r())));}};
}
test('mock NIP-07 + real rx-nostr sockets: same EVENT on writes only, shared connection, OK success, no extra REQ/AUTH',async()=>{
 const read=await relay('accept'),yes=await relay('accept'),no=await relay('reject'),all=[read,yes,no];const signer=seckeySigner('2'.repeat(64)),key=await signer.getPublicKey();
 const settings=all.map((r,i)=>({url:r.url,read:i<2,write:i>0}));const store=new TimelineStore(0,[read.url,yes.url]),client=createTimelineClient(store,{relays:[read.url,yes.url],websocketCtor:WebSocket,publishTimeoutMs:1000});client.setRelays(settings);client.setTimeline(key,[key]);
 let signs=0;const state:AccountState={pubkey:key,busy:false,source:'manual',relays:settings,follow:{status:'ready',keys:[key]},server:{status:'idle'}};
 const composer=new ComposerController({getSnapshot:()=>state,subscribe:()=>()=>{}},()=>extension,(e,u,s)=>client.publish(e,u,s));const extension={getPublicKey:async()=>key,signEvent:async(e:{kind:number;content:string;tags:string[][];created_at:number})=>{signs++;return signer.signEvent(e);}};
 try{await wait(()=>all.slice(0,2).every(r=>r.messages.includes('REQ')));const reqs=all.map(r=>r.messages.filter(x=>x==='REQ').length);composer.setDraft('local integration');composer.insertMention(key,{name:'test'},{start:0,end:0},'local integration',key);await Promise.all([composer.send(),composer.send()]);await wait(()=>yes.events.length===1&&no.events.length===1);assert.equal(yes.events[0].content,'nostr:'+npub(key)+' local integration');assert.deepEqual(yes.events[0].tags[0],['p',key]);assert.equal(signs,1);assert.equal(read.events.length,0);assert.deepEqual(yes.events[0],no.events[0]);assert.equal(yes.connections(),1);assert.equal(composer.getSnapshot().draft,'');assert.equal(composer.getSnapshot().error,undefined);assert.deepEqual(all.map(r=>r.messages.filter(x=>x==='REQ').length),reqs);assert.ok(all.every(r=>!r.messages.includes('AUTH')));await wait(()=>no.active()===0);assert.equal(yes.active(),1);
 }finally{composer.dispose();client();await Promise.all(all.map(r=>r.close()));}
});
test('rejected/timeout/abort are finite, signed retries preserve id and never count socket send as acceptance',async()=>{
 const no=await relay('reject'),hang=await relay('hang'),signer=seckeySigner('3'.repeat(64));const event=await signer.signEvent({kind:1,content:'local only',tags:[],created_at:Math.floor(Date.now()/1000)});
 const client=createTimelineClient(new TimelineStore(0,[]),{relays:[],websocketCtor:WebSocket,publishTimeoutMs:300});
 try{const rejected=await client.publish(event,[no.url],new AbortController().signal);assert.equal(rejected.accepted,false);assert.equal(rejected.relays[0].status,'rejected');
 const timeout=await client.publish(event,[hang.url],new AbortController().signal);assert.equal(timeout.accepted,false);assert.equal(timeout.relays[0].status,'timeout');
 await client.publish(event,[no.url],new AbortController().signal);assert.equal(no.events[0].id,no.events[1].id);
 const c=new AbortController(),job=client.publish(event,[hang.url],c.signal);await wait(()=>hang.events.length===2);c.abort();await assert.rejects(job,{name:'AbortError'});assert.ok(![...no.messages,...hang.messages].includes('REQ'));await wait(()=>hang.active()===0&&no.active()===0);
 }finally{client();await Promise.all([no.close(),hang.close()]);}
});
test('real sockets: verified kind6 OK precedes exact original broadcast, writes only and no new REQ',async()=>{
 const read=await relay('accept'),write=await relay('accept'),all=[read,write],signer=seckeySigner('4'.repeat(64)),author=seckeySigner('5'.repeat(64)),owner=await signer.getPublicKey();
 const original=await author.signEvent({kind:1,created_at:Math.floor(Date.now()/1000),content:'unchanged original',tags:[]});const {recordEventSource}=await import('../src/nostr/eventSource');recordEventSource(original,'wss://received.example');
 const settings=[{url:read.url,read:true,write:false},{url:write.url,read:true,write:true}],client=createTimelineClient(new TimelineStore(0,[read.url,write.url]),{relays:[read.url,write.url],websocketCtor:WebSocket,publishTimeoutMs:500});client.setRelays(settings);client.setTimeline(owner,[owner]);
 const state:AccountState={pubkey:owner,busy:false,source:'manual',relays:settings,follow:{status:'ready',keys:[owner]},server:{status:'idle'}};let signs=0;const extension={getPublicKey:async()=>owner,signEvent:async(e:any)=>{signs++;return signer.signEvent(e);}},composer=new ComposerController({getSnapshot:()=>state,subscribe:()=>()=>{}},()=>extension,client.publish);
 try{await wait(()=>all.every(r=>r.messages.includes('REQ')));const reqs=all.map(r=>r.messages.filter(m=>m==='REQ').length);composer.setEmptyRepostContent(false);composer.setBroadcast(true);await composer.repost(original,async()=>original);await wait(()=>write.events.length===2);assert.deepEqual(write.events.map(e=>e.kind),[6,1]);assert.deepEqual(write.events[1],original);assert.deepEqual(JSON.parse(write.events[0].content),original);assert.equal(read.events.length,0);assert.equal(write.connections(),1);assert.equal(signs,1);assert.deepEqual(all.map(r=>r.messages.filter(m=>m==='REQ').length),reqs);assert.ok(all.every(r=>!r.messages.includes('AUTH')));
 }finally{composer.dispose();client();await Promise.all(all.map(r=>r.close()));}
});
test('kind0 publication uses existing sockets and requires affirmative OK, never read-only relay or AUTH',async()=>{
 const read=await relay('accept'),yes=await relay('accept'),no=await relay('reject'),client=createTimelineClient(new TimelineStore(0,[]),{relays:[read.url],websocketCtor:WebSocket,publishTimeoutMs:500});
 try{client.setRelays([{url:read.url,read:true,write:false},{url:yes.url,read:false,write:true},{url:no.url,read:false,write:true}]);const signer=seckeySigner('4'.repeat(64)),event=await signer.signEvent({kind:0,created_at:10,content:'{"name":"profile","unknown":{"keep":true}}',tags:[['emoji','x','https://e.test/x.png']]});const result=await client.publish(event,[yes.url,no.url],new AbortController().signal);assert.equal(result.accepted,true);assert.equal(read.events.length,0);assert.deepEqual(yes.events[0],event);assert.equal(yes.messages.includes('AUTH'),false);const rejected=await client.publish(event,[no.url],new AbortController().signal);assert.equal(rejected.accepted,false);}finally{client();await Promise.all([read.close(),yes.close(),no.close()]);}
});
