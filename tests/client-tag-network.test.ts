import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {WebSocket,WebSocketServer} from 'ws';
import {seckeySigner} from '@rx-nostr/crypto';
import {createRxNostr,Nip11Registry} from 'rx-nostr';
import {clientInfoQuery} from '../src/clientInfo/query';
import {ClientRepository} from '../src/clientInfo/repository';
import {RelayHintBudget} from '../src/nostr/relayHint';
import {verifiedEvent} from '../src/nostr/validation';
import {createTimelineClient} from '../src/nostr/client';
import {TimelineStore,type Note} from '../src/timeline/store';
const signer=seckeySigner('6'.repeat(64));
const pubkey=await signer.getPublicKey(),reference={pubkey,identifier:'app',address:`31990:${pubkey}:app`};
const sign=(kind:number,content:string,time=1,tags:string[][]=kind===31990?[['d','app']]:[])=>signer.signEvent({kind,content,created_at:time,tags});
const signal=()=>new AbortController().signal;
const wait=async(fn:()=>boolean)=>{const end=Date.now()+2500;while(!fn()){if(Date.now()>end)throw Error('timeout');await new Promise(r=>setTimeout(r,5));}};
async function relay(events:Note[],options:{silent?:boolean;closed?:boolean;limits?:object;delay?:number}={}){
 const server=createServer((_q,r)=>r.end(JSON.stringify({limitation:options.limits??{}}))),wss=new WebSocketServer({server});
 const requests:any[][]=[],live=new Set<string>();let connects=0,closes=0;
 wss.on('connection',ws=>{connects++;ws.on('message',raw=>{const m=JSON.parse(raw.toString());if(m[0]==='CLOSE'){live.delete(m[1]);closes++;return;}if(m[0]!=='REQ')return;requests.push(m);live.add(m[1]);
 if(options.silent)return;if(options.closed){live.delete(m[1]);ws.send(JSON.stringify(['CLOSED',m[1],'blocked']));return;}
 for(const event of events)ws.send(JSON.stringify(['EVENT',m[1],event]));setTimeout(()=>{if(ws.readyState===1)ws.send(JSON.stringify(['EOSE',m[1]]));},options.delay??0);
 });});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));return {url:`ws://127.0.0.1:${(server.address() as {port:number}).port}`,requests,live,stats:()=>({connects,closes}),close:async()=>{for(const ws of wss.clients)ws.terminate();await new Promise<void>(r=>wss.close(()=>server.close(()=>r())));}};
}
function transport(urls:string[]){const rx=createRxNostr({websocketCtor:WebSocket,verifier:verifiedEvent,connectionStrategy:'lazy',disconnectTimeout:100,retry:{strategy:'off'}});rx.setDefaultRelays(urls);return rx;}
test('NIP89 selects latest verified address across relays, socket reuse/cache and bounded exact filters',async()=>{
 const old=await sign(31990,'{"website":"https://old.example.com"}'),newest=await sign(31990,'{"website":"https://new.example.com"}',3);
 const wrongAuthor=await seckeySigner('7'.repeat(64)).signEvent({kind:31990,created_at:9,tags:[['d','app']],content:'{"website":"https://wrong.example.com"}'});
 const a=await relay([old]),b=await relay([wrongAuthor,{...newest,id:'a'.repeat(64)},{...newest,sig:'0'.repeat(128)},await sign(31990,'{"website":"https://wrong.example.com"}',9,[['d','other']]),await sign(31990,'{"website":"https://expired.example.com"}',9,[['d','app'],['expiration','1']]),newest],{delay:30});
 const store=new TimelineStore(0,[a.url,b.url]),client=createTimelineClient(store,{relays:[a.url,b.url],websocketCtor:WebSocket});
 try{client.setTimeline(pubkey,[pubkey]);await wait(()=>a.requests.length===1&&b.requests.length===1);
 const [x,y]=await Promise.all([client.getClientInfo(reference,signal()),client.getClientInfo(reference,signal())]);assert.equal(x,'https://new.example.com/');assert.equal(y,x);
 await client.getClientInfo(reference,signal());assert.equal(a.stats().connects,1);assert.equal(a.requests.length,2);assert.equal(b.requests.length,2);
 const f=a.requests[1][2];assert.deepEqual(f.authors,[pubkey]);assert.deepEqual(f.kinds,[31990]);assert.deepEqual(f['#d'],['app']);assert.equal(f.limit,3);assert.ok(JSON.stringify(a.requests[1]).length<1024);await wait(()=>a.live.size===1&&b.live.size===1);
 assert.equal(store.getSnapshot().notes.length,0);
 }finally{client();await a.close();await b.close();}
});
test('kind0 fallback only for a verified matching descriptor; web handler never becomes website',async()=>{
 const r=await relay([await sign(31990,'',1,[['d','app'],['web','https://handler.example.com/<bech32>']]),await sign(0,'{"website":"https://site.example.com"}',2)]),rx=transport([r.url]);
 try{assert.equal(await clientInfoQuery(rx,new RelayHintBudget(),()=>[])(reference,signal()),'https://site.example.com/');assert.deepEqual(r.requests.map(m=>m[2].kinds[0]),[31990,0]);await wait(()=>!r.live.size);}
 finally{rx.dispose();await r.close();}
 const missing=await relay([await sign(0,'{"website":"https://not-app.example.com"}')]),rx2=transport([missing.url]);
 try{assert.equal(await clientInfoQuery(rx2,new RelayHintBudget(),()=>[])(reference,signal()),undefined);assert.equal(missing.requests.length,1);}finally{rx2.dispose();await missing.close();}
});
test('timeout, CLOSED, abort unsubscribe without retries; relay/account changes cancel and clear',async()=>{
 for(const mode of ['silent','closed','abort'] as const){const r=await relay([],{silent:mode!=='closed',closed:mode==='closed'}),rx=transport([r.url]),c=new AbortController();
 try{const promise=clientInfoQuery(rx,new RelayHintBudget(),()=>[],150)(reference,c.signal);await wait(()=>r.requests.length===1);if(mode==='abort'){c.abort();await assert.rejects(promise,{name:'AbortError'});}else assert.equal(await promise,undefined);await wait(()=>mode==='closed'?r.live.size===0:r.stats().closes===1);assert.equal(r.requests.length,1);}finally{rx.dispose();await r.close();}}
 const r=await relay([],{silent:true}),next=await relay([await sign(31990,'{"website":"https://next.example.com"}')]),client=createTimelineClient(new TimelineStore(0,[r.url]),{relays:[r.url],websocketCtor:WebSocket});
 try{const first=client.getClientInfo(reference,signal());await wait(()=>r.requests.length===1);client.setRelays([{url:next.url,read:true,write:false}]);await assert.rejects(first,{name:'AbortError'});assert.equal(await client.getClientInfo(reference,signal()),'https://next.example.com/');client.setTimeline(pubkey,[]);await client.getClientInfo(reference,signal());assert.equal(next.requests.length,2);}finally{client();await r.close();await next.close();}
});
test('NIP11 subscription/REQ constraints skip optional metadata; fanout never exceeds four relays',async()=>{
 for(const limits of [{max_subscriptions:4},{max_message_length:50},{max_limit:0},{max_subid_length:1}]){const r=await relay([],{limits}),rx=transport([r.url]);try{assert.equal(await clientInfoQuery(rx,new RelayHintBudget(),()=>[pubkey])(reference,signal()),undefined);assert.equal(r.requests.length,0);}finally{rx.dispose();await r.close();}}
 const relays=await Promise.all(Array.from({length:6},()=>relay([]))),rx=transport(relays.map(r=>r.url));
 try{const repo=new ClientRepository(clientInfoQuery(rx,new RelayHintBudget(),()=>[]));await Promise.all(Array.from({length:20},()=>repo.get(reference,signal())));assert.equal(relays.reduce((n,r)=>n+r.requests.length,0),4);assert.ok(relays.every(r=>r.requests.length<=1));repo.dispose();}finally{rx.dispose();await Promise.all(relays.map(r=>r.close()));}
});

test('safe hint shares the same temporary budget without changing defaults or duplicate destinations',async()=>{
 const normal=await relay([]),hint=await relay([await sign(31990,'{"website":"https://hint-app.example.com"}')]);
 const destination='wss://client-hint.example';Nip11Registry.set(destination,{});
 class RoutedSocket extends WebSocket{constructor(url:string|URL){super(new URL(url).hostname==='client-hint.example'?hint.url:String(url));}}
 const rx=createRxNostr({websocketCtor:RoutedSocket,verifier:verifiedEvent,skipFetchNip11:true,connectionStrategy:'lazy',disconnectTimeout:0,retry:{strategy:'off'}});rx.setDefaultRelays([normal.url]);
 try{const query=clientInfoQuery(rx,new RelayHintBudget(),()=>[]);assert.equal(await query({...reference,relayHint:destination},signal()),'https://hint-app.example.com/');assert.equal(normal.requests.length,1);assert.equal(hint.requests.length,1);assert.equal(Object.keys(rx.getDefaultRelays({filter:'read-all'})).length,1);await wait(()=>!hint.live.size);
 await query({...reference,relayHint:'ws://127.0.0.1'},signal());assert.equal(hint.requests.length,1);
 }finally{rx.dispose();await normal.close();await hint.close();}
});

import {clientTag} from '../src/clientInfo/data';
test('kind1/6/1111 client references share one verified descriptor query and cache without new subscriptions',async()=>{
 const r=await relay([await sign(31990,'{"website":"https://shared.example.com"}')]),rx=transport([r.url]),repo=new ClientRepository(clientInfoQuery(rx,new RelayHintBudget(),()=>[]));
 try{
 const notes=await Promise.all([1,6,1111].map(kind=>sign(kind,'body',1,[['client','Shared',reference.address]]))),before=JSON.stringify(notes);
 const urls=await Promise.all(notes.map(n=>repo.get(clientTag(n)!.reference!,signal())));assert.deepEqual(urls,Array(3).fill('https://shared.example.com/'));assert.equal(r.requests.length,1);assert.deepEqual(r.requests[0][2].kinds,[31990]);assert.deepEqual(r.requests[0][2].authors,[pubkey]);assert.deepEqual(r.requests[0][2]['#d'],['app']);
 for(const n of notes)assert.equal(await repo.get(clientTag(n)!.reference!,signal()),'https://shared.example.com/');assert.equal(r.requests.length,1);await wait(()=>r.live.size===0);assert.equal(r.stats().connects,1);assert.equal(JSON.stringify(notes),before);
 }finally{repo.dispose();rx.dispose();await r.close();}
});
