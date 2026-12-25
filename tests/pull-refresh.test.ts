import test from 'node:test';
import assert from 'node:assert/strict';
import {WebSocket,WebSocketServer} from 'ws';
import {Nip11Registry} from 'rx-nostr';
import {seckeySigner} from '@rx-nostr/crypto';
import {npub} from '../src/account/nip07';
import {createTimelineClient} from '../src/nostr/client';
import {TimelineStore,type Note} from '../src/timeline/store';

const signer=seckeySigner('1'.repeat(64)),author=await signer.getPublicKey(),owner=await seckeySigner('2'.repeat(64)).getPublicKey();
const make=(time:number,mention=false)=>signer.signEvent({kind:1,created_at:time,content:mention?'nostr:'+npub(owner):'test',tags:mention?[['p',owner]]:[]});
async function relay(silent=false){
 const server=new WebSocketServer({host:'127.0.0.1',port:0});
 await new Promise<void>(r=>server.once('listening',r));
 const addr=server.address();if(typeof addr==='string'||!addr)throw Error();
 const url='ws://127.0.0.1:'+addr.port;
 Nip11Registry.set(url,{});
 const active=new Map<string,string>(),requests:string[]=[];
 const data={home:[] as Note[],inbox:[] as Note[],lookup:[] as Note[],silent};
 server.on('connection',ws=>ws.on('message',raw=>{
  const [op,id,filter]=JSON.parse(raw.toString());
  if(op==='CLOSE'){active.delete(id);return;}
  if(op!=='REQ')return;
  const tab=filter.ids?'lookup':filter['#p']?'inbox':'home';
  requests.push(id);active.set(id,tab);
  if(data.silent)return;
  for(const event of data[tab])ws.send(JSON.stringify(['EVENT',id,event]));
  ws.send(JSON.stringify(['EOSE',id]));
 }));
 return {url,data,active,requests,send:(id:string,event:Note)=>server.clients.forEach(ws=>ws.send(JSON.stringify(['EVENT',id,event]))),
  close(){server.clients.forEach(ws=>ws.terminate());server.close();}};
}
test('pull replaces one history, retains shared lookup, rejects stale packets and distinguishes empty EOSE from silence',async()=>{
 const [r,silent]=await Promise.all([relay(),relay(true)]),urls=[r.url,silent.url];
 const old=await make(1,true),same=await make(2),fresh=await make(3,true);
 r.data.lookup=[same];r.data.home=[old];
 const store=new TimelineStore(10,urls),client=createTimelineClient(store,{relays:urls,websocketCtor:WebSocket});
 try{
  client.setTimeline(owner,[author]);client.setReplyFilter(owner,{scope:'all',includeOwn:true});
  await client.getEvent({id:same.id},new AbortController().signal);
  const wait=async(check:()=>boolean)=>{for(let i=0;i<200;i++){if(check())return;await new Promise(r=>setTimeout(r,10));}throw Error('timeout');};
  await wait(()=>!!store.findEvent(old.id));
  const previous=[...r.active].find(([,v])=>v==='home')![0];
  r.data.home=[same];
  const first=client.refreshFeed('home');
  assert.equal(await client.refreshFeed('home'),undefined);
  assert.equal(await first,true);
  r.send(previous,old);
  assert.equal(r.active.has(previous),false);
  assert.deepEqual(store.getSnapshot().notes.map(n=>n.id),[same.id]);
  assert.deepEqual(store.inboxEvents().map(n=>n.id),[old.id]);
  store.setFeedTab('inbox');store.setAtTop(true);
  r.data.inbox=[fresh];assert.equal(await client.refreshFeed('inbox'),true);
  assert.deepEqual(store.inboxEvents().map(n=>n.id),[fresh.id]);
  assert.deepEqual(store.getSnapshot().notes.map(n=>n.id),[same.id]);
  r.data.inbox=[];assert.equal(await client.refreshFeed('inbox'),true);
  assert.deepEqual(store.inboxEvents(),[]);
  r.data.silent=true;assert.equal(await client.refreshFeed('home'),false);
  assert.equal(store.getSnapshot().notes[0].id,same.id);
  r.data.silent=false;r.data.home=[];assert.equal(await client.refreshFeed('home'),true);
  assert.deepEqual(store.getSnapshot().notes,[]);
  assert.equal(client.peekEvent(same.id)?.id,same.id);
  assert.deepEqual([...r.active.values()].sort(),['home','inbox']);
  // The existing inbox receiver releases a silent stream after eight seconds.
  assert.deepEqual([...silent.active.values()],['home']);
  client.setTimeline(owner,[author],true,true);
  assert.equal(await client.refreshFeed('home'),false);
  assert.equal(await client.refreshFeed('inbox'),true);
 }finally{client();r.close();silent.close();}
});

test('inbox refresh excludes old home mentions even after re-projection and restoration',async()=>{
 const old=await make(1,true),store=new TimelineStore(10,[]);
 store.reset(false,owner);store.setReplyFilter(owner,[author],{scope:'all',includeOwn:true});
 store.receive(old);assert.equal(store.inboxEvents().length,1);
 store.replaceFeed('inbox');store.refreshReplyView();
 assert.deepEqual(store.inboxEvents(),[]);assert.equal(store.getSnapshot().notes[0].id,old.id);
 store.reset(false,owner);store.restore([old],undefined,[],true);store.restoreInbox(owner,[]);
 assert.deepEqual(store.inboxEvents(),[]);
 store.receiveInbox(old);assert.equal(store.inboxEvents()[0].id,old.id);
});

test('live delivery during grace, temporary inbox and cancellation on account switch',async()=>{
 const r=await relay(),urls=[r.url],store=new TimelineStore(10,urls);
 const client=createTimelineClient(store,{relays:urls,websocketCtor:WebSocket});
 try{
  client.setTimeline(owner,[author]);client.setReplyFilter(owner,{scope:'all',includeOwn:false},{scope:'all',includeOwn:false});
  const live=await make(Math.floor(Date.now()/1000)+1);
  const first=client.refreshFeed('home',()=>{
   const id=[...r.active].find(([,v])=>v==='home')![0];
   r.send(id,live);
  });
  assert.equal(await first,true);
  assert.equal(store.getSnapshot().notes[0]?.id,live.id);
  r.data.inbox=[await make(4,true)];
  assert.equal(await client.refreshFeed('inbox'),true);
  assert.equal(store.inboxEvents().length,1);
  assert.equal(store.getSnapshot().notes.length,1);
  r.data.silent=true;
  const pending=client.refreshFeed('home');
  client.setTimeline(author,[owner]);
  assert.equal(await pending,undefined);
  assert.equal(store.getSnapshot().owner,author);
  assert.deepEqual(store.getSnapshot().notes,[]);
  assert.deepEqual(store.inboxEvents(),[]);
 }finally{client();r.close();}
});
