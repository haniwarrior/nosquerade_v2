import {fixture} from './preference-fixture';
import test from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'node:http';import {WebSocket,WebSocketServer} from 'ws';import {seckeySigner} from '@rx-nostr/crypto';import {createRxNostr,Nip11Registry} from 'rx-nostr';import {createTimelineClient} from '../src/nostr/client';import {TimelineStore,type Note} from '../src/timeline/store';import {replaceableQuery} from '../src/nostr/replaceable';import {verifiedEvent} from '../src/nostr/validation';import {CustomEmojiStore} from '../src/emoji/store';
const ownerSigner=seckeySigner('7'.repeat(64)),setSigner=seckeySigner('8'.repeat(64)),owner=await ownerSigner.getPublicKey(),author=await setSigner.getPublicKey(),coordinate=`30030:${author}:test`,signal=()=>new AbortController().signal;
async function relay(events:Note[],mode='eose'){const server=createServer((_q,r)=>r.end('{}')),wss=new WebSocketServer({server}),requests:any[]=[],closes:string[]=[],publications:unknown[]=[];let connections=0;wss.on('connection',ws=>{connections++;ws.on('message',async raw=>{const m=JSON.parse(raw.toString());if(m[0]==='CLOSE'){closes.push(m[1]);return;}if(m[0]==='EVENT'){publications.push(m);if(mode==='accept')ws.send(JSON.stringify(['OK',m[1].id,true,'']));return;}if(m[0]!=='REQ')return;requests.push(m);if(mode==='silent')return;if(mode==='slow')await new Promise(r=>setTimeout(r,100));if(mode==='closed'){ws.send(JSON.stringify(['CLOSED',m[1],'blocked']));return;}for(const event of events)if(m.slice(2).some((f:any)=>f.kinds.includes(event.kind)&&f.authors.includes(event.pubkey)&&(!f['#d']||f['#d'].includes(event.tags.find(t=>t[0]==='d')?.[1]))))ws.send(JSON.stringify(['EVENT',m[1],event]));ws.send(JSON.stringify(['EOSE',m[1]]));});});await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const url=`ws://127.0.0.1:${(server.address() as {port:number}).port}`;Nip11Registry.set(url,{});return {url,requests,closes,publications,connections:()=>connections,close:async()=>{for(const ws of wss.clients)ws.terminate();await new Promise<void>(r=>wss.close(()=>server.close(()=>r())));}};}
test('manual NIP51 reads share timeline socket and preserve author/d filters, latest valid event, finite CLOSE and no publication',async()=>{
 const list=(time:number,emoji:string)=>ownerSigner.signEvent({kind:10030,created_at:time,content:'encrypted ignored',tags:[['a',coordinate],['emoji',emoji,'https://emoji.example/a.png']]}),old=await list(1,'old'),a=await list(2,'a'),b=await list(2,'b'),newest=[a,b].sort((x,y)=>x.id.localeCompare(y.id))[0],set=await setSigner.signEvent({kind:30030,created_at:3,content:'',tags:[['d','test'],['emoji','x','https://emoji.example/x.png']]}),bad={...await list(4,'bad'),sig:'0'.repeat(128)},r=await relay([old,a,b,bad,set]),client=createTimelineClient(new TimelineStore(0,[]),{relays:[r.url],websocketCtor:WebSocket}),store=new CustomEmojiStore((...args)=>client.queryEmoji(...args),{load:()=>[],save:()=>{}});
 try{client.setTimeline(owner,[owner]);store.configure(owner);await store.ready();assert.equal(r.requests.filter(m=>m[2].kinds.includes(10030)).length,0);await store.load();assert.equal(store.available().some(e=>e.shortcode===newest.tags[1][1]),true);assert.equal(store.available().some(e=>e.shortcode==='bad'),false);assert.equal(store.available().find(e=>e.shortcode==='x')?.coordinate,coordinate);const reads=r.requests.filter(m=>m[2].kinds.includes(10030)||m[2].kinds.includes(30030));assert.equal(reads.length,2);assert.deepEqual(reads[1][2].authors,[author]);assert.deepEqual(reads[1][2]['#d'],['test']);assert.equal(r.connections(),1);assert.equal(r.publications.length,0);await new Promise(r=>setTimeout(r,10));assert.ok(r.closes.length>=2);await store.load();assert.equal(r.requests.filter(m=>m[2].kinds.includes(10030)).length,2);
 }finally{store.cancel();client();await r.close();}
});
test('finite read distinguishes EOSE absence, CLOSED refusal, timeout, NIP11 refusal and cancellation',async()=>{
 for(const mode of ['eose','closed','silent']){const r=await relay([],mode),rx=createRxNostr({websocketCtor:WebSocket,verifier:verifiedEvent,skipFetchNip11:true,retry:{strategy:'off'}});rx.setDefaultRelays([r.url]);try{const query=replaceableQuery(rx,150,[]),result=await query(owner,10030,signal());assert.equal(result.complete,mode==='eose');if(mode==='closed')assert.equal(result.reason,'rejected');if(mode==='silent'){assert.equal(result.reason,'timeout');const controller=new AbortController(),pending=query(owner,10030,controller.signal);controller.abort();await assert.rejects(pending,{name:'AbortError'});}assert.equal(r.publications.length,0);Nip11Registry.set(r.url,{limitation:{max_limit:0}});const blocked=await query(owner,10030,signal());assert.equal(blocked.reason,'limit');}finally{rx.dispose();await r.close();}}
});
test('10030 update reads twice on shared socket and waits for relay OK without reloading the set',async()=>{
 const f=await fixture();
 const root=await f.signer.signEvent({kind:10030,created_at:2,tags:[['x','opaque']],content:'encrypted'});
 const old=await f.signer.signEvent({kind:10030,created_at:1,tags:[],content:'old'});
 const set=await setSigner.signEvent({kind:30030,created_at:3,content:'',tags:[['d','test'],['emoji','x','https://emoji.example/x.png']]});
 const r=await relay([root,old],'accept'),client=createTimelineClient(new TimelineStore(0,[]),{relays:[r.url],websocketCtor:WebSocket});
 try{
  client.setTimeline(f.owner,[]);
  const store=new CustomEmojiStore(client.queryEmoji,{load:()=>[],save:()=>{}},{account:f.account,publish:(e,urls,s)=>{
   assert.deepEqual(urls,['wss://write.example']);return client.publish(e,[r.url],s);
  }});
  store.configure(f.owner);await store.ready();assert.equal(r.requests.length,0);
  assert.equal(await store.add(set),'絵文字セットを追加しました');
  assert.deepEqual(r.requests.map(r=>r[2].kinds),[[10030],[10030]]);
  assert.equal(r.publications.length,1);
  const sent=(r.publications[0] as [string,Note])[1];assert.equal(sent.content,root.content);
  assert.deepEqual(sent.tags,[...root.tags,['a',coordinate]]);assert.ok(await verifiedEvent(sent));
 }finally{client();await r.close();}
});

test('verified emoji data wins without waiting for silent relay, including later versions in grace',async()=>{
 const list=await ownerSigner.signEvent({kind:10030,created_at:1,content:'',tags:[['a',coordinate],['a','30030:'+author+':two']]});
 const sets=(time:number)=>Promise.all(['test','two'].map(d=>setSigner.signEvent({kind:30030,created_at:time,content:'',tags:[['d',d],['emoji',d+time,'https://emoji.example/x.png']]})));
 const relays=[await relay([list,...await sets(1)]),await relay([list,...await sets(2)],'slow'),await relay([],'silent')];
 const rx=createRxNostr({websocketCtor:WebSocket,verifier:verifiedEvent,skipFetchNip11:true,retry:{strategy:'off'}});
 rx.setDefaultRelays(relays.map(r=>r.url));
 const timeouts:string[]=[];
 const store=new CustomEmojiStore(replaceableQuery(rx,5000,[],undefined,(_,code)=>timeouts.push(code)),{load:()=>[],save:()=>{}});
 try{
  store.configure(owner);await store.ready();await store.load();
  assert.equal(store.getSnapshot().status,'loaded');
  assert.deepEqual(store.available().map(e=>e.shortcode),['test2','two2']);
  assert.deepEqual(timeouts,[]);
  for(const r of relays){assert.equal(r.requests.length,3);assert.equal(r.publications.length,0);}
 }finally{store.cancel();rx.dispose();await Promise.all(relays.map(r=>r.close()));}
});
