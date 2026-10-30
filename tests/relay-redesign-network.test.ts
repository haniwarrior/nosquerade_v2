import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {WebSocket,WebSocketServer} from 'ws';
import {createRxNostr,Nip11Registry} from 'rx-nostr';
import {seckeySigner} from '@rx-nostr/crypto';
import {Subscription,Subject} from 'rxjs';
import type {RxNostr} from 'rx-nostr';
import {verifiedEvent} from '../src/nostr/validation';
import {relayListPublisher} from '../src/nostr/relayPublish';
import {replaceableQuery} from '../src/nostr/replaceable';
import {monitorErrors} from '../src/communication/monitor';
import {CommunicationHistory} from '../src/communication/history';
import {eventPublisher} from '../src/nostr/publish';
const signer=seckeySigner('1'.repeat(64)),owner=await signer.getPublicKey();
const event=(at:number,tags=[['r','wss://configured.example']])=>signer.signEvent({kind:10002,created_at:at,content:'',tags});
const signal=()=>new AbortController().signal;
const wait=async(fn:()=>boolean)=>{const end=Date.now()+3000;while(!fn()){if(Date.now()>end)throw Error('timeout');await new Promise(r=>setTimeout(r,5));}};
async function relay(handler:(ws:WebSocket,message:any[],host:string)=>void){
 const server=createServer((_q,r)=>r.end('{}')),wss=new WebSocketServer({server});let connections=0;
 wss.on('connection',(ws,req)=>{connections++;const host=decodeURIComponent(req.url!.slice(1));ws.on('message',raw=>handler(ws,JSON.parse(raw.toString()),host));});await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const url=`ws://127.0.0.1:${(server.address() as {port:number}).port}`;
 class RoutedSocket extends WebSocket{constructor(u:string|URL){super(url+'/'+encodeURIComponent(new URL(u).hostname));}}
 return {wss,url,RoutedSocket,connections:()=>connections,close:async()=>{for(const ws of wss.clients)ws.terminate();await new Promise<void>(r=>wss.close(()=>server.close(()=>r())));}};
}
function history(){const h=new CommunicationHistory({load:()=>[],save:()=>{}});h.configure(owner);return h;}
test('kind10002 publication uses same signed ID, at most four pending sends, bounded targets and exact OK results',async()=>{
 const signed=await event(1),sent:string[]=[],requests:any[]=[];let active=0,peak=0;
 const r=await relay((ws,m,host)=>{if(m[0]!=='EVENT')return;requests.push(m);sent.push(host);active++;peak=Math.max(peak,active);setTimeout(()=>{active--;if(ws.readyState===1)ws.send(JSON.stringify(['OK',m[1].id,host!=='r1.example','denied: secret payload should not be stored']));},15);});
 const urls=Array.from({length:20},(_,i)=>`wss://r${i}.example`),h=history(),rx=createRxNostr({websocketCtor:r.RoutedSocket,verifier:verifiedEvent,skipFetchNip11:true,connectionStrategy:'lazy',disconnectTimeout:0,retry:{strategy:'off'}});
 try{const result=await relayListPublisher(rx,100,h.add)(signed,urls,signal());assert.equal(result.accepted,true);assert.equal(result.relays.length,12);assert.equal(sent.length,12);assert.ok(peak<=4);assert.equal(result.relays.find(v=>v.url==='wss://r1.example/')?.status,'rejected');assert.ok(requests.every(m=>m[1].id===signed.id&&JSON.stringify(m[1])===JSON.stringify(signed)));assert.ok(h.getSnapshot().some(v=>v.code==='send-rejected'));assert.ok(!JSON.stringify(h.getSnapshot()).includes('secret'));await wait(()=>r.wss.clients.size===0);}finally{rx.dispose();h.dispose();await r.close();}
});
test('NIP65 query caps discovery fanout, selects latest verified list and CLOSEs all finite queries; EOSE is not an error',async()=>{
 const old=await event(1),newest=await event(9),wrong=await seckeySigner('2'.repeat(64)).signEvent({kind:10002,created_at:20,content:'',tags:[]}),requests:any[][]=[],closes:string[]=[];
 const r=await relay((ws,m,host)=>{if(m[0]==='CLOSE'){closes.push(m[1]);return;}if(m[0]!=='REQ')return;requests.push(m);assert.deepEqual(m[2].authors,[owner]);assert.deepEqual(m[2].kinds,[10002]);assert.ok(m[2].limit<=3);for(const e of [old,wrong,{...newest,sig:'0'.repeat(128)},{...newest,id:'a'.repeat(64)},...(host==='r1.example'?[newest]:[])])ws.send(JSON.stringify(['EVENT',m[1],e]));setTimeout(()=>ws.readyState===1&&ws.send(JSON.stringify(['EOSE',m[1]])),10);});
 const urls=Array.from({length:20},(_,i)=>`wss://r${i}.example`),h=history(),rx=createRxNostr({websocketCtor:r.RoutedSocket,verifier:verifiedEvent,skipFetchNip11:true,connectionStrategy:'lazy',disconnectTimeout:0,retry:{strategy:'off'}});rx.setDefaultRelays(urls);const monitor=monitorErrors(rx,()=>owner,h.add);
 try{const result=await replaceableQuery(rx,200,[urls[0]],undefined,h.add)(owner,10002,signal());assert.equal(result.event?.id,newest.id);assert.equal(requests.length,8);assert.equal(result.total,8);assert.equal(result.complete,false);await wait(()=>closes.length===8);assert.equal(h.getSnapshot().length,0);}finally{monitor.unsubscribe();rx.dispose();h.dispose();await r.close();}
});
test('CLOSED and negative OK are recorded once; actual deadlines record timeout; abort and normal EOSE never become errors',async()=>{
 const r=await relay((ws,m)=>{if(m[0]==='EVENT'){ws.send(JSON.stringify(['OK',m[1].id,false,'token=private body and signature']));return;}if(m[0]==='REQ'&&m[2].kinds[0]===10002)ws.send(JSON.stringify(['CLOSED',m[1],'blocked: private body']));});
 const url='wss://single.example',rx=createRxNostr({websocketCtor:r.RoutedSocket,verifier:verifiedEvent,skipFetchNip11:true,connectionStrategy:'lazy',disconnectTimeout:0,retry:{strategy:'off'}}),h=history();rx.setDefaultRelays([url]);const monitor=monitorErrors(rx,()=>owner,h.add);
 try{
 await replaceableQuery(rx,50,[],undefined,h.add)(owner,10002,signal());assert.equal(h.getSnapshot().filter(v=>v.code==='req-rejected').length,1);assert.equal(h.getSnapshot().filter(v=>v.code==='req-rejected')[0].count,1);
 const n=await signer.signEvent({kind:1,created_at:1,content:'private body',tags:[]});await eventPublisher(rx,50,h.add)(n,[url],signal());assert.equal(h.getSnapshot().filter(v=>v.code==='send-rejected')[0].count,1);
 await replaceableQuery(rx,30,[],undefined,h.add)(owner,3,signal());assert.equal(h.getSnapshot().filter(v=>v.code==='fetch-timeout')[0].count,1);
 const before=JSON.stringify(h.getSnapshot()),abort=new AbortController(),pending=replaceableQuery(rx,1000,[],undefined,h.add)(owner,3,abort.signal);await new Promise(r=>setTimeout(r,5));abort.abort();await assert.rejects(pending,{name:'AbortError'});assert.equal(JSON.stringify(h.getSnapshot()),before);assert.ok(!before.includes('private'));await wait(()=>r.wss.clients.size===0);
 }finally{monitor.unsubscribe();rx.dispose();h.dispose();await r.close();}
});
test('observer monitor deduplicates connection error notifications and ignores late/explicitly released and normal packets',()=>{
 const errors=new Subject<any>(),states=new Subject<any>(),outgoing=new Subject<any>(),messages=new Subject<any>(),h=history();let current:string|undefined=owner;
 const rx={createAllErrorObservable:()=>errors,createConnectionStateObservable:()=>states,createOutgoingMessageObservable:()=>outgoing,createAllMessageObservable:()=>messages} as unknown as RxNostr,subscription=monitorErrors(rx,()=>current,h.add),url='wss://relay.example/';
 states.next({from:url,state:'connecting'});errors.next({from:url,reason:{body:'secret'}});states.next({from:url,state:'error'});assert.equal(h.getSnapshot().length,1);assert.equal(h.getSnapshot()[0].count,1);
 outgoing.next({to:url,message:['REQ','a',{kinds:[1]}]});messages.next({from:url,type:'EOSE',subId:'a'});outgoing.next({to:url,message:['CLOSE','a']});messages.next({from:url,type:'CLOSED',subId:'a',notice:'late'});states.next({from:url,state:'dormant'});states.next({from:url,state:'terminated'});assert.equal(h.getSnapshot().length,1);
 outgoing.next({to:url,message:['REQ','old',{kinds:[3]}]});current='b'.repeat(64);h.configure(current);messages.next({from:url,type:'CLOSED',subId:'old',notice:'secret'});assert.equal(h.getSnapshot().length,0);subscription.unsubscribe();h.dispose();
});
