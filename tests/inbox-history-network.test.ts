import test from 'node:test';
import {WebSocket,WebSocketServer} from 'ws';
import {seckeySigner} from '@rx-nostr/crypto';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {createTimelineClient} from '../src/nostr/client';
import {TimelineStore,type Note} from '../src/timeline/store';
import {packCache} from '../src/persistence/data';
const self=seckeySigner('1'.repeat(64)),follow=seckeySigner('2'.repeat(64)),stranger=seckeySigner('3'.repeat(64));
const owner=await self.getPublicKey(),author=await follow.getPublicKey();
const now=Math.floor(Date.now()/1000),root=await self.signEvent({kind:1,created_at:now-1000,content:'local parent',tags:[]});
const followEvent=await self.signEvent({kind:3,created_at:now-100,content:'',tags:[['p',author]]});
const delay=(ms:number)=>new Promise(r=>setTimeout(r,ms));
async function wait(f:()=>unknown,label:string){for(let i=0;i<500;i++){if(f())return;await delay(10);}throw Error('timeout '+label);}
const matches=(n:Note,f:any)=>(!f.ids||f.ids.includes(n.id))&&(!f.authors||f.authors.includes(n.pubkey))&&(!f.kinds||f.kinds.includes(n.kind))&&(!f['#p']||n.tags.some(t=>t[0]==='p'&&f['#p'].includes(t[1])));
async function run(followed:boolean,kind=1){
 const records:Note[]=[root],requests:{session:number;filters:any[]}[]=[],connections=new Map<any,{session:number;subs:Map<string,any[]>}>();let count=0;
 const server=createServer((_q,r)=>{r.setHeader('content-type','application/nostr+json');r.end(JSON.stringify({limitation:{max_subscriptions:16,max_limit:100}}));}),wss=new WebSocketServer({server});
 wss.on('connection',(ws:any)=>{const state={session:++count,subs:new Map<string,any[]>()};connections.set(ws,state);ws.on('message',(raw:any)=>{const m=JSON.parse(raw.toString());if(m[0]==='CLOSE'){state.subs.delete(m[1]);return;}if(m[0]!=='REQ')throw Error('unexpected non-read request');const filters=m.slice(2);state.subs.set(m[1],filters);requests.push({session:state.session,filters});const result=new Map<string,Note>();for(const f of filters)for(const n of records.filter(n=>matches(n,f)).sort((a,b)=>b.created_at-a.created_at||a.id.localeCompare(b.id)).slice(0,f.limit??100))result.set(n.id,n);for(const n of result.values())ws.send(JSON.stringify(['EVENT',m[1],n]));ws.send(JSON.stringify(['EOSE',m[1]]));});ws.on('close',()=>connections.delete(ws));});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const url=`ws://127.0.0.1:${(server.address() as any).port}`;
 const make=(inbox=true)=>{const store=new TimelineStore(now-10,[url]),client=createTimelineClient(store,{relays:[url],websocketCtor:WebSocket});client.setTimeline(owner,[author]);client.setReactionAccount(owner);client.setReplyFilter(owner,{scope:'all',includeOwn:true},{scope:'all',includeOwn:true});if(inbox)store.setFeedTab('inbox');store.setAtTop(true);return {store,client};};
 const live=(event:Note)=>{records.push(event);for(const [ws,state]of connections)for(const [id,filters]of state.subs)if(ws.readyState===1&&filters.some(f=>matches(event,f)))ws.send(JSON.stringify(['EVENT',id,event]));};
 let a:ReturnType<typeof make>|undefined,b:ReturnType<typeof make>|undefined;
 try{
 a=make(!followed);await wait(()=>requests.some(r=>r.session===1&&r.filters.some(f=>f['#p']&&f.kinds.includes(1111))),'A inbox subscribed');
 const target=await (followed?follow:stranger).signEvent({kind,created_at:now-9,content:'local reply',tags:kind===1?[['e',root.id,'','reply'],['p',owner]]:[['E',root.id,'',owner],['K','1'],['P',owner],['e',root.id,'',owner],['k','1'],['p',owner]]});live(target);
 await wait(()=>!!a!.store.findEvent(target.id),'A live accepted');a.store.setFeedTab('inbox');a.store.setAtTop(true);await wait(()=>a!.store.getSnapshot().inboxNotes?.some(n=>n.id===target.id),'A live visible');if(followed){a.store.setFeedTab('home');a.store.setAtTop(true);}
 for(let i=0;i<(followed?110:0);i++)live(await follow.signEvent({kind:1,created_at:now+i,content:'local ordinary '+i,tags:[]}));
 for(let i=0;i<20;i++)live(await stranger.signEvent({kind:1,created_at:now+200+i,content:'local p-tag-only candidate '+i,tags:[['p',owner]]}));
 await wait(()=>!followed||a!.store.retainedEvents().filter(n=>n.pubkey===author).length>=110,'A burst drained');await delay(100);
 const aInbox=!!a.store.getSnapshot().inboxNotes?.some(n=>n.id===target.id),cache=packCache(owner,followEvent,Date.now(),a.store.getSnapshot().notes,undefined,a.store.knownEvent,a.store.inboxEvents());
 b=make();await wait(()=>requests.some(r=>r.session===2&&r.filters.some(f=>f['#p']&&f.kinds.includes(1111))),'B history subscribed');await wait(()=>!!b!.store.findEvent(target.id),'B restored reply');b.store.setFeedTab('inbox');b.store.setAtTop(true);
 const bInbox=!!b.store.getSnapshot().inboxNotes?.some(n=>n.id===target.id);
 assert.equal(aInbox,true);assert.equal(bInbox,true);
 assert.equal(requests.filter(r=>r.session===2&&r.filters.some(f=>f['#p']&&f.kinds.includes(1111))).length,1);
 const history=requests.find(r=>r.session===2&&r.filters.some(f=>f.authors))!.filters;assert.equal(history[0].limit,90);assert.equal(history[1].limit,10);assert.equal(requests.find(r=>r.session===2&&r.filters.some(f=>f.kinds[0]===7))!.filters[0].limit,100);
 assert.ok(cache?.inbox?.notes.some(n=>n.id===target.id),'dedicated cache keeps the reply even when home cache omits it');

 }finally{a?.client();b?.client();for(const ws of wss.clients)ws.terminate();await new Promise<void>(r=>wss.close(()=>server.close(()=>r())));}
}
for(const [followed,kind]of [[false,1],[true,1],[false,1111]] as const)test(`fresh session restores ${followed?'followed':'foreign'} kind${kind} reply past old 20-candidate boundary`,()=>run(followed,kind));
