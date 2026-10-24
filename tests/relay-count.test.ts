import {test} from 'node:test';
import assert from 'node:assert/strict';
import {extensionSettings,validateSettings} from '../src/account/relays';
import {serverRelays} from '../src/account/events';
import {Preferences} from '../src/account/preferences';
import {AccountController} from '../src/account/controller';
import {createTimelineClient} from '../src/nostr/client';
import {TimelineStore,type Note} from '../src/timeline/store';
import {WebSocket,WebSocketServer} from 'ws';
import {createServer} from 'node:http';
import {Nip11Registry} from 'rx-nostr';
const owner='a'.repeat(64);
const rows=(count:number)=>Array.from({length:count},(_,i)=>({url:`wss://r${i}.example`,read:i%3!==1,write:i%3!==0}));
const tick=()=>new Promise<void>(r=>setImmediate(r));
const wait=async(check:()=>boolean)=>{const end=Date.now()+4000;while(!check()){if(Date.now()>end)throw Error('timeout');await new Promise(r=>setTimeout(r,10));}};
test('manual, extension, and kind:10002 preserve more than 8/32 relays, order and flags; storage quota failures stay explicit',async()=>{
  for(const count of [9,40,100]){
    const value=rows(count),memory=new Map<string,string>(),preferences=new Preferences({getItem:k=>memory.get(k)??null,setItem:(k,v)=>{memory.set(k,v);},removeItem:k=>{memory.delete(k);}});
    assert.deepEqual(validateSettings(value),value);preferences.save(owner,value);assert.deepEqual(preferences.manual(owner).relays,value);
    assert.deepEqual(extensionSettings(Object.fromEntries(value.map(v=>[v.url,{read:v.read,write:v.write}]))),value);
    const event:Note={id:'b'.repeat(64),pubkey:owner,created_at:1,kind:10002,content:'',sig:'c'.repeat(128),tags:value.map(v=>['r',v.url,...(v.read&&v.write?[]:[v.read?'read':'write'])])};
    assert.deepEqual(serverRelays(event).relays,value);
    let applied=value;
    const controller=new AccountController({preferences,provider:()=>({getPublicKey:async()=>owner}),setRelays:r=>{applied=r;},query:async(_key,kind)=>({event:kind===10002?event:undefined,complete:true,responded:1,total:1})});
    await controller.login();await tick();assert.equal(controller.getSnapshot().relays.length,count);
    await controller.readServer();assert.equal(controller.getSnapshot().server.relays?.length,count);assert.deepEqual(applied,value);
    await controller.applyServer(controller.getSnapshot().server.relays!,event.id);assert.deepEqual(applied,value);assert.deepEqual(preferences.manual(owner).relays,value);controller.dispose();
  }
  assert.throws(()=>validateSettings([...rows(9),rows(9)[0]]),/重複/);
  const quota=new Preferences({getItem:()=>null,setItem:()=>{throw new DOMException('Quota exceeded','QuotaExceededError');},removeItem:()=>{}});assert.throws(()=>quota.save(owner,rows(9)),/Quota/);
});
test('9 configured read relays all subscribe; removing them releases every old subscription and socket',async()=>{
  const server=createServer((_q,r)=>r.end('{}')),wss=new WebSocketServer({server});let reqs=0,closes=0;
  wss.on('connection',ws=>ws.on('message',raw=>{const message=JSON.parse(raw.toString());if(message[0]==='REQ'){reqs++;ws.send(JSON.stringify(['EOSE',message[1]]));}if(message[0]==='CLOSE')closes++;}));
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const destination=`ws://127.0.0.1:${(server.address()as {port:number}).port}`;
  const urls=Array.from({length:9},(_,n)=>`wss://configured${n}.example`);for(const url of urls)Nip11Registry.set(url,{});
  class RoutedSocket extends WebSocket{constructor(_url:string|URL){super(destination);}}
  const store=new TimelineStore(0,urls),client=createTimelineClient(store,{relays:urls,websocketCtor:RoutedSocket});
  try{
    client.setTimeline(owner,['b'.repeat(64)]);await wait(()=>reqs===9);assert.equal(wss.clients.size,9);
    client.setRelays(urls.map(url=>({url,read:false,write:true})));await wait(()=>wss.clients.size===0);assert.equal(closes,9);
    assert.equal(reqs,9);assert.equal(store.getSnapshot().relays.length,0);
  }finally{client();for(const url of urls)Nip11Registry.forget(url);for(const ws of wss.clients)ws.terminate();await new Promise<void>(r=>wss.close(()=>server.close(()=>r())));}
});
