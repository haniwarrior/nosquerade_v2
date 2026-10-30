import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {WebSocket,WebSocketServer} from 'ws';
import {IDBFactory} from 'fake-indexeddb';
import {seckeySigner} from '@rx-nostr/crypto';
import {Nip11Registry} from 'rx-nostr';
import {TimelineDatabase} from '../src/persistence/database';
import {TimelinePersistence} from '../src/persistence/controller';
import {packCache} from '../src/persistence/data';
import {TimelineStore,type Note} from '../src/timeline/store';
import {createTimelineClient} from '../src/nostr/client';
import {AccountController} from '../src/account/controller';
import {Preferences} from '../src/account/preferences';
import {watchFollowTimeline} from '../src/timeline/follow';
const wait=async(fn:()=>boolean)=>{const end=Date.now()+3500;while(!fn()){if(Date.now()>end)throw Error('timeout');await new Promise(r=>setTimeout(r,5));}};
test('real pooled REQs restore before delayed kind3, merge duplicates/pending, avoid same-set resubscribe and retain changed-set intersection',async()=>{
 const user=seckeySigner('1'.repeat(64)),a=seckeySigner('2'.repeat(64)),b=seckeySigner('3'.repeat(64)),c=seckeySigner('4'.repeat(64)),owner=await user.getPublicKey(),ak=await a.getPublicKey(),bk=await b.getPublicKey(),ck=await c.getPublicKey();
 const make=(signer:typeof user,time:number)=>signer.signEvent({kind:1,created_at:time,content:'post '+time,tags:[]});const first=await make(a,1),second=await make(b,2),live=await make(a,3),added=await make(c,4);
 const f=(keys:string[],time:number)=>user.signEvent({kind:3,created_at:time,content:'',tags:keys.map(k=>['p',k])});
 const server=createServer((_q,r)=>r.end('{}')),wss=new WebSocketServer({server});const requests:Array<{ws:WebSocket;message:any[]}>=[],closes:string[]=[];let connections=0;
 wss.on('connection',ws=>{connections++;ws.on('message',raw=>{const message=JSON.parse(raw.toString());if(message[0]==='CLOSE'){closes.push(message[1]);return;}if(message[0]!=='REQ')return;requests.push({ws,message});if(message[2].kinds.includes(1)){for(const event of [first,second,first,live])ws.send(JSON.stringify(['EVENT',message[1],event]));ws.send(JSON.stringify(['EOSE',message[1]]));}});});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const local=`ws://127.0.0.1:${(server.address() as {port:number}).port}`,url='wss://persistence-relay.example';Nip11Registry.set(url,{});
 class RoutedSocket extends WebSocket{constructor(u:string|URL){super(String(u).startsWith(url)?local:String(u));}}
 const store=new TimelineStore(Math.floor(Date.now()/1000),[url]),client=createTimelineClient(store,{relays:[url],websocketCtor:RoutedSocket});
 // One factory per database lifetime, including later transactions.
 const factory=new IDBFactory(),database=new TimelineDatabase(()=>factory),persistence=new TimelinePersistence(database);await database.write(packCache(owner,await f([ak,bk],1),Date.now(),[first,second])!);
 const memory=new Map<string,string>(),prefs=new Preferences({getItem:k=>memory.get(k)??null,setItem:(k,v)=>{memory.set(k,v);},removeItem:k=>{memory.delete(k);}});prefs.save(owner,[{url,read:true,write:true}]);
 const account=new AccountController({provider:()=>({getPublicKey:async()=>owner}),preferences:prefs,setRelays:client.setRelays,query:client.queryAccount,restoreTimeline:persistence.load,applyTimeline:cache=>store.restore(cache.notes,cache.position)}),binding=watchFollowTimeline(account,client.setTimeline);
 const count=(kind:number)=>requests.filter(r=>r.message[2].kinds.includes(kind));
 const reply=async(keys:string[],time:number)=>{const request=count(3).at(-1)!;request.ws.send(JSON.stringify(['EVENT',request.message[1],await f(keys,time)]));request.ws.send(JSON.stringify(['EOSE',request.message[1]]));};
 try{
 await account.login();await wait(()=>count(3).length===1&&count(1).length===1&&store.getSnapshot().pendingCount===1);
 assert.deepEqual(store.getSnapshot().notes.map(n=>n.id),[second.id,first.id]);assert.equal(account.getSnapshot().follow.status,'loading');assert.equal(count(1)[0].message[2].limit,100);assert.deepEqual([...count(1)[0].message[2].authors].sort(),[ak,bk].sort());assert.equal(connections,1);
 const revision=store.getSnapshot().revision;store.finishRestore();await reply([bk,ak,bk],2);await wait(()=>account.getSnapshot().follow.status==='ready');assert.equal(count(1).length,1);assert.equal(store.getSnapshot().notes.length,2);
 const refresh=account.reloadFollows();await wait(()=>count(3).length===2);await reply([bk,ck],3);await refresh;await wait(()=>count(1).length===2);
 assert.deepEqual(store.getSnapshot().notes.map(n=>n.id),[second.id]);assert.equal(store.getSnapshot().pendingCount,0);assert.equal(store.getSnapshot().revision,revision);assert.deepEqual([...count(1)[1].message[2].authors].sort(),[bk,ck].sort());
 const old=count(1)[0],next=count(1)[1];old.ws.send(JSON.stringify(['EVENT',old.message[1],live]));next.ws.send(JSON.stringify(['EVENT',next.message[1],added]));await wait(()=>store.getSnapshot().pendingCount===1);assert.equal(store.findEvent(live.id),undefined);assert.equal(store.findEvent(added.id)?.pubkey,ck);assert.equal(connections,1);assert.ok(closes.includes(old.message[1]));store.revealPending();assert.deepEqual(store.getSnapshot().notes.map(n=>n.id),[added.id,second.id]);
 client.setTimeline(owner,[bk,ck],false);await wait(()=>closes.includes(next.message[1]));assert.equal(store.getSnapshot().notes.length,2);client.setTimeline(owner,[ck,bk],false);assert.equal(count(1).length,2);client.setTimeline(owner,[bk,ck],true);await wait(()=>count(1).length===3);assert.equal(store.getSnapshot().notes.length,2);
 account.logout();assert.equal(store.getSnapshot().notes.length,0);await wait(()=>wss.clients.size===0);assert.ok(requests.every(r=>r.message[2].authors?.length));
 }finally{binding.unsubscribe();account.dispose();client();persistence.dispose();for(const ws of wss.clients)ws.terminate();await new Promise<void>(r=>wss.close(()=>server.close(()=>r())));}
});
