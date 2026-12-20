import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {WebSocket,WebSocketServer} from 'ws';
import {seckeySigner} from '@rx-nostr/crypto';
import {createTimelineClient} from '../src/nostr/client';
import {TimelineStore,type Note} from '../src/timeline/store';
import {AccountController,type AccountState} from '../src/account/controller';
import {Preferences} from '../src/account/preferences';
import {followTimeline,watchFollowTimeline} from '../src/timeline/follow';
const a='a'.repeat(64),b='b'.repeat(64);
const sample=(pubkey=a,kind=3):Note=>({pubkey,kind,id:'c'.repeat(64),sig:'d'.repeat(128),created_at:1,tags:[],content:''});
function state():AccountState{return {pubkey:a,busy:false,source:'default',relays:[],server:{status:'idle'},follow:{status:'ready',event:sample(),keys:[b]}};}
const wait=async(check:()=>boolean)=>{const until=Date.now()+4000;while(!check()){if(Date.now()>until)throw Error('timeout');await new Promise(r=>setTimeout(r,10));}};
const settle=()=>new Promise(r=>setTimeout(r,75));
test('selector distinguishes guest, unresolved, missing, empty, failure and large lists; refresh retains only this owner',()=>{
  let s=state();assert.equal(followTimeline(s).status,'ready');assert.deepEqual(followTimeline(s).authors,[b]);
  s.follow={...s.follow,status:'loading'};assert.equal(followTimeline(s).status,'ready');
  s.follow={...s.follow,status:'error',error:'offline'};assert.equal(followTimeline(s).status,'ready');assert.ok(followTimeline(s).message);
  s.pubkey=b;assert.equal(followTimeline(s).status,'error');assert.deepEqual(followTimeline(s).authors,[]);
  s=state();s.follow={status:'error',keys:[],error:'offline'};assert.equal(followTimeline(s).status,'error');
  s.follow={status:'missing',keys:[]};assert.equal(followTimeline(s).status,'missing');
  s.follow={status:'loading',keys:[]};assert.equal(followTimeline(s).status,'loading');
  s.follow={status:'ready',event:sample(),keys:[]};assert.equal(followTimeline(s).status,'empty');
  s.follow.keys=Array.from({length:5000},(_,n)=>n.toString(16).padStart(64,'0'));
  assert.equal(followTimeline(s).status,'ready');assert.equal(followTimeline(s).authors.length,5000);
  delete s.pubkey;assert.equal(followTimeline(s).status,'guest');assert.deepEqual(followTimeline(s).authors,[]);
});
test('store reset clears visible/pending/seen state without releasing settings pause',()=>{
  const store=new TimelineStore(0,[]),one={...sample(b,1),created_at:Math.floor(Date.now()/1000)};
  store.receive(one);store.pause(true);store.receive({...one,id:'e'.repeat(64)});
  store.reset();assert.equal(store.getSnapshot().notes.length,0);assert.equal(store.getSnapshot().pendingCount,0);
  store.receive(one);assert.equal(store.getSnapshot().notes.length,0);assert.equal(store.getSnapshot().pendingCount,1);
  store.pause(false);store.setAtTop(true);assert.equal(store.getSnapshot().notes.length,1);
});
async function relay(){
  const server=createServer((_req,res)=>{res.setHeader('Content-Type','application/nostr+json');res.end('{}');});
  const wss=new WebSocketServer({server}),requests:any[]=[],closes:string[]=[],active=new Map<WebSocket,Set<string>>();
  wss.on('connection',ws=>{active.set(ws,new Set());ws.on('close',()=>active.delete(ws));ws.on('message',raw=>{
    const message=JSON.parse(raw.toString());
    if(message[0]==='REQ'){requests.push({ws,message});active.get(ws)?.add(message[1]);ws.send(JSON.stringify(['EOSE',message[1]]));}
    if(message[0]==='CLOSE'){closes.push(message[1]);active.get(ws)?.delete(message[1]);}
  });});
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  return {url:`ws://127.0.0.1:${(server.address()as {port:number}).port}`,requests,closes,wss,active,
    close:async()=>{for(const ws of wss.clients)ws.terminate();await new Promise<void>(r=>wss.close(()=>server.close(()=>r())));}};
}
const send=(request:any,event:Note)=>request.ws.send(JSON.stringify(['EVENT',request.message[1],event]));
test('real REQs are author-limited and bounded; changes CLOSE old feed, reject late/non-followed events, and reuse same read sockets',async()=>{
  const first=await relay(),second=await relay();const signer=seckeySigner('6'.repeat(64)),other=seckeySigner('7'.repeat(64));
  const key=await signer.getPublicKey(),otherKey=await other.getPublicKey();
  const one=await signer.signEvent({kind:1,created_at:Math.floor(Date.now()/1000),content:'followed',tags:[]});
  const two=await other.signEvent({kind:1,created_at:one.created_at+1,content:'other',tags:[]});
  const store=new TimelineStore(0,[first.url]),client=createTimelineClient(store,{relays:[first.url],websocketCtor:WebSocket});
  try{
    await settle();assert.equal(first.wss.clients.size,0);assert.equal(first.requests.length,0);
    client.setTimeline(a,[]);await settle();assert.equal(first.requests.length,0);
    client.setTimeline(a,[key]);await wait(()=>first.requests.length===1);
    let request=first.requests[0];assert.deepEqual(request.message.slice(2),[{kinds:[1,6,1111,1068],authors:[key],limit:90},{kinds:[16],authors:[key],limit:10}]);
    send(request,two);send(request,one);send(request,one);await wait(()=>store.getSnapshot().notes.length===1);assert.equal(store.getSnapshot().notes[0].id,one.id);
    client.setTimeline(a,[key,key]);await settle();assert.equal(first.requests.length,1);
    store.setAtTop(false);const live=await signer.signEvent({kind:1,created_at:one.created_at+2,content:'new',tags:[]});send(request,live);
    await wait(()=>store.getSnapshot().pendingCount===1);assert.equal(store.getSnapshot().notes.length,1);
    client.setTimeline(a,[otherKey]);assert.equal(store.getSnapshot().notes.length,0);assert.equal(store.getSnapshot().pendingCount,0);
    await wait(()=>first.requests.length===2);assert.ok(first.closes.includes(request.message[1])||request.ws.readyState!==1);
    if(request.ws.readyState===1)send(request,one);request=first.requests[1];send(request,one);send(request,two);store.setAtTop(true);
    await wait(()=>store.getSnapshot().notes.length===1);assert.equal(store.getSnapshot().notes[0].id,two.id);
    const config=[{url:second.url,read:true,write:false}];client.setRelays(config);client.setRelays(config);
    await wait(()=>second.requests.length===1&&first.wss.clients.size===0);assert.deepEqual(second.requests[0].message[2].authors,[otherKey]);
    assert.equal(store.getSnapshot().notes[0].id,two.id);
    client.setRelays([{url:second.url,read:true,write:true}]);await settle();assert.equal(second.requests.length,1);
    client.setTimeline(undefined,[]);assert.equal(store.getSnapshot().notes.length,0);await wait(()=>second.wss.clients.size===0);

    const authors=Array.from({length:200},(_,n)=>(n+1).toString(16).padStart(64,'0'));
    client.setTimeline(b,authors);await wait(()=>second.requests.length===2);
    const large=second.requests[1].message;assert.equal(large.length,4);assert.equal(large[2].authors.length,200);assert.equal(large[2].limit,90);assert.equal(large[3].limit,10);client.setTimeline(b,[...authors].reverse());await settle();assert.equal(second.requests.length,2);assert.ok(Buffer.byteLength(JSON.stringify(large))<64*1024);
    assert.equal([...second.active.values()].reduce((n,ids)=>n+ids.size,0),1);
    assert.ok([...first.requests,...second.requests].every(r=>r.message[2].authors?.length>0));
  }finally{client();await first.close();await second.close();}
});
test('account binding never requests a global feed: waits for list, retains on failure, updates only changes, clears on switch/logout',async()=>{
  const r=await relay(),store=new TimelineStore(0,[r.url]),client=createTimelineClient(store,{relays:[r.url],websocketCtor:WebSocket});
  const signer=seckeySigner('8'.repeat(64)),key=await signer.getPublicKey();
  const note=await signer.signEvent({kind:1,created_at:Math.floor(Date.now()/1000),content:'held',tags:[]});
  let version=0,owner=a,keys=[key],mode='ready',release:(()=>void)|undefined;
  const memory=new Map<string,string>();
  const account=new AccountController({provider:()=>({getPublicKey:async()=>owner,getRelays:async()=>({'wss://one.example':{read:true,write:true}})}),preferences:new Preferences({getItem:k=>memory.get(k)??null,setItem:(k,v)=>{memory.set(k,v);},removeItem:k=>{memory.delete(k);}}),setRelays:()=>{},query:async(requested,_kind,signal)=>{
    const captured=keys.slice(),capturedMode=mode;
    if(mode==='wait')await new Promise<void>(r=>{release=r;});
    if(signal.aborted)throw new DOMException('Aborted','AbortError');
    if(capturedMode==='fail')return {complete:false,responded:0,total:1};
    if(capturedMode==='missing')return {complete:true,responded:1,total:1};
    return {complete:true,responded:1,total:1,event:{...sample(requested),created_at:++version,tags:captured.map(k=>['p',k])}};
  }});
  const binding=watchFollowTimeline(account,client.setTimeline);
  try{
    await settle();assert.equal(r.requests.length,0);
    mode='wait';await account.login();await wait(()=>!!release);assert.equal(r.requests.length,0);
    release!();await wait(()=>r.requests.length===1);send(r.requests[0],note);await wait(()=>store.getSnapshot().notes.length===1);
    mode='fail';await account.reloadFollows();assert.equal(followTimeline(account.getSnapshot()).status,'ready');assert.equal(store.getSnapshot().notes.length,1);assert.equal(r.requests.length,1);
    mode='ready';await account.reloadFollows();await settle();assert.equal(r.requests.length,1);
    keys=[b];await account.reloadFollows();await wait(()=>r.requests.length===2);assert.equal(store.getSnapshot().notes.length,0);assert.deepEqual(r.requests[1].message[2].authors,[b]);
    keys=[];await account.reloadFollows();await wait(()=>r.wss.clients.size===0);assert.equal(followTimeline(account.getSnapshot()).status,'empty');assert.equal(r.requests.length,2);
    mode='missing';await account.reloadFollows();assert.equal(followTimeline(account.getSnapshot()).status,'empty');assert.equal(r.requests.length,2);
    account.logout();mode='fail';await account.login();await wait(()=>account.getSnapshot().follow.status==='error');assert.equal(followTimeline(account.getSnapshot()).status,'error');assert.equal(r.requests.length,2);
    mode='ready';keys=[key];await account.reloadFollows();await wait(()=>r.requests.length===3);send(r.requests[2],note);await wait(()=>store.getSnapshot().notes.length===1);
    mode='wait';owner=b;release=undefined;await account.login();assert.equal(store.getSnapshot().notes.length,0);await wait(()=>!!release);assert.equal(r.requests.length,3);
    account.logout();release!();await settle();assert.equal(r.requests.length,3);assert.equal(store.getSnapshot().notes.length,0);
  }finally{binding.unsubscribe();account.dispose();client();await r.close();}
});

test('闇鍋 is account-local and starts without kind 3; mode changes replace only home',async()=>{
  const r=await relay(),store=new TimelineStore(0,[r.url]),client=createTimelineClient(store,{relays:[r.url],websocketCtor:WebSocket});
  const memory=new Map<string,string>(),preferences=new Preferences({getItem:k=>memory.get(k)??null,setItem:(k,v)=>{memory.set(k,v);},removeItem:k=>{memory.delete(k);}});
  const account=new AccountController({preferences,provider:()=>({getPublicKey:async()=>a}),setRelays:()=>{},query:async()=>({complete:false,responded:0,total:1})});
  const binding=watchFollowTimeline(account,client.setTimeline);
  try{
    await account.login();await wait(()=>account.getSnapshot().follow.status==='error');
    assert.equal(account.getSnapshot().yaminabe,false);assert.equal(r.requests.length,0);
    account.setYaminabe(true);assert.equal(preferences.yaminabe(b),false);assert.equal(preferences.kotatsu(a),false);
    await wait(()=>r.requests.length===1);const first=r.requests[0];
    assert.deepEqual(first.message.slice(2),[{kinds:[1,6,1111,1068],limit:90},{kinds:[16],limit:10}]);
    const signer=seckeySigner('7'.repeat(64)),created_at=Math.floor(Date.now()/1000);
    const one=await signer.signEvent({kind:1,created_at,content:'outside',tags:[]});
    const reply=await signer.signEvent({kind:1,created_at,content:'reply',tags:[['e',one.id,'','reply']]});
    const mention=await signer.signEvent({kind:1,created_at,content:'#[0]',tags:[['p',a],['content-warning','CW']]});
    const none={scope:'none' as const,includeOwn:false};
    client.setReplyFilter(a,none,none);
    for(const event of [one,reply,mention,one])send(first,event);
    await wait(()=>store.getSnapshot().visibleNotes?.length===3);
    assert.equal(store.inboxEvents().length,0);assert.equal(store.cacheNotes().length,0);
    assert.deepEqual(store.findEvent(mention.id)?.tags,mention.tags);
    store.setMuteFilter(a,k=>k!==one.pubkey);assert.equal(store.getSnapshot().visibleNotes?.length,0);
    store.setMuteFilter(a);client.setTimeline(a,[b],true,true);await settle();assert.equal(r.requests.length,1);
    client.setTimeline(a,[b]);await wait(()=>r.requests.length===2);
    assert.deepEqual(r.requests[1].message[2].authors,[b]);
    assert.ok(r.closes.includes(first.message[1])||first.ws.readyState!==1);
    if(first.ws.readyState===1)send(first,one);await settle();assert.equal(store.getSnapshot().notes.length,0);
    account.logout();await account.login();await wait(()=>r.requests.length===3);
    assert.equal(account.getSnapshot().yaminabe,true);assert.ok(!('authors' in r.requests[2].message[2]));
    account.setYaminabe(false);await wait(()=>r.wss.clients.size===0);assert.equal(preferences.yaminabe(a),false);
  }finally{binding.unsubscribe();account.logout();client();await r.close();}
});

test('闇鍋 keeps normal cache isolated, restores scopes and bounds high traffic',()=>{
  const store=new TimelineStore(0,[]),none={scope:'none' as const,includeOwn:false};
  store.reset(false,a);store.setReplyFilter(a,[b],none,undefined,none);
  const normal={...sample(b,1),content:'#[0]',tags:[['p',a]]};
  store.setYaminabe(true);store.restore([normal]);assert.equal(store.getSnapshot().notes.length,0);
  const flood=(offset:number)=>{for(let i=1;i<=220;i++)store.receive({...sample('e'.repeat(64),1),id:(i+offset).toString(16).padStart(64,'0'),created_at:i+offset});};
  flood(0);assert.equal(store.getSnapshot().visibleNotes?.length,200);
  store.pause(true);flood(220);assert.equal(store.getSnapshot().pendingCount,200);assert.ok(store.getSnapshot().pendingOverflow);
  assert.deepEqual(store.cacheNotes(),[normal]);store.setYaminabe(false);
  assert.equal(store.getSnapshot().pendingCount,0);assert.deepEqual(store.getSnapshot().notes,[normal]);
  assert.equal(store.getSnapshot().visibleNotes?.length,0);
});
