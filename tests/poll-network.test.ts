import test from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'node:http';import {WebSocket,WebSocketServer} from 'ws';import {createRxNostr,Nip11Registry} from 'rx-nostr';import {seckeySigner} from '@rx-nostr/crypto';import {pollQuery} from '../src/nostr/polls';import {parsePoll,tallyPoll} from '../src/poll/data';import {verifiedEvent} from '../src/nostr/validation';import {eventPublisher} from '../src/nostr/publish';import {createTimelineClient} from '../src/nostr/client';import {TimelineStore,type Note} from '../src/timeline/store';import {timelineFilters,planTimeline} from '../src/nostr/timelinePlan';
const signer=seckeySigner('9'.repeat(64)),signal=()=>new AbortController().signal,now=()=>Math.floor(Date.now()/1000),wait=async(f:()=>unknown)=>{for(let i=0;i<500;i++){if(f())return;await new Promise(r=>setTimeout(r,10));}throw Error('timeout');};
async function server(events:Note[],mode='eose'){
 const http=createServer((_q,r)=>r.end('{}')),wss=new WebSocketServer({server:http}),requests:any[][]=[],sent:Note[]=[],closed:string[]=[];let sockets=0;
 wss.on('connection',ws=>{sockets++;ws.on('message',raw=>{const m=JSON.parse(raw.toString());if(m[0]==='CLOSE'){closed.push(m[1]);return;}if(m[0]==='EVENT'){sent.push(m[1]);if(mode!=='silent')ws.send(JSON.stringify(['OK',m[1].id,mode!=='ng','']));return;}if(m[0]!=='REQ')return;requests.push(m);if(mode==='closed'){ws.send(JSON.stringify(['CLOSED',m[1],'blocked']));return;}for(const e of events)if(m.slice(2).some((f:any)=>f.kinds?.includes(e.kind)&&(!f.authors||f.authors.includes(e.pubkey))&&(!f['#e']||e.tags.some(t=>t[0]==='e'&&f['#e'].includes(t[1])))))ws.send(JSON.stringify(['EVENT',m[1],e]));if(mode!=='silent')ws.send(JSON.stringify(['EOSE',m[1]]));});});
 await new Promise<void>(r=>http.listen(0,'127.0.0.1',r));return {url:`ws://127.0.0.1:${(http.address() as {port:number}).port}`,requests,sent,closed,sockets:()=>sockets,close:async()=>{for(const ws of wss.clients)ws.terminate();await new Promise<void>(r=>wss.close(()=>http.close(()=>r())));}};
}
const makePoll=async(relays=['wss://poll-one.example'])=>signer.signEvent({kind:1068,created_at:now()-100,content:'question',tags:[['option','a','A'],['option','b','B'],...relays.map(r=>['relay',r])]});
async function transport(r:Awaited<ReturnType<typeof server>>,defaults=['wss://poll-one.example']){
 class Routed extends WebSocket{constructor(url:string|URL){assert.ok(String(url).startsWith('wss://poll-'));super(r.url);}}
 for(const url of defaults)Nip11Registry.set(url,{});
 const rx=createRxNostr({websocketCtor:Routed,verifier:verifiedEvent,skipFetchNip11:true,connectionStrategy:'lazy',disconnectTimeout:100,retry:{strategy:'off'}});rx.setDefaultRelays(defaults);return rx;
}
test('poll read and publication use shared local rx socket, finite authors/e/since/until; OK true only',async()=>{
 const p=await makePoll(),v=await signer.signEvent({kind:1018,created_at:now()-10,tags:[['e',p.id],['response','a']],content:''}),r=await server([v]),rx=await transport(r);
 try{const query=pollQuery(rx,()=>[]),out=await query(parsePoll(p),v.pubkey,signal());assert.equal(out.complete,true);assert.equal(out.events.length,1);const f=r.requests[0][2];assert.deepEqual(f.kinds,[1018]);assert.deepEqual(f.authors,[v.pubkey]);assert.deepEqual(f['#e'],[p.id]);assert.equal(f.since,p.created_at);assert.ok(f.until<=now());assert.equal(f.limit,100);
 assert.equal((await eventPublisher(rx,200)(v,parsePoll(p).relays,signal())).accepted,true);assert.equal(r.sockets(),1);assert.equal(r.sent.length,1);
 const all=await query(parsePoll(p),undefined,signal());assert.equal(all.events.length,1);assert.equal(r.requests[1][2].limit,1000);assert.equal(r.requests[1][2].authors,undefined);assert.equal(r.sent.length,1);
 Nip11Registry.set('wss://poll-one.example',{limitation:{max_subscriptions:0}});assert.equal((await query(parsePoll(p),undefined,signal())).complete,false);assert.equal(r.requests.length,2);
 }finally{rx.dispose();await r.close();Nip11Registry.set('wss://poll-one.example',{});}
});
test('1000 event aggregate cap across relays, deduplication and early EOSE',async()=>{
 const urls=['wss://poll-one.example','wss://poll-two.example'],p=await makePoll(urls),events:Note[]=[];for(let i=0;i<1005;i++)events.push(await signer.signEvent({kind:1018,created_at:now()-50+i%40,content:String(i),tags:[['e',p.id],['response','a']]}));const r=await server(events),rx=await transport(r,urls);
 try{const out=await pollQuery(rx,()=>[])(parsePoll(p),undefined,signal());assert.equal(out.events.length,1000);assert.equal(new Set(out.events.map(e=>e.id)).size,1000);assert.equal(out.complete,false);assert.equal(r.sent.length,0);}finally{rx.dispose();await r.close();}
});
for(const mode of ['silent','closed','ng'])test(`poll ${mode}: partial timeout/rejection, CLOSE on cancel, no automatic publish retry`,async()=>{
 const p=await makePoll(),v=await signer.signEvent({kind:1018,created_at:now()-5,tags:[['e',p.id],['response','a']],content:''}),r=await server([v],mode),rx=await transport(r);
 try{const start=Date.now(),query=pollQuery(rx,()=>[],undefined,120),out=await query(parsePoll(p),undefined,signal());assert.ok(Date.now()-start<2000);assert.equal(out.complete,mode==='ng');assert.equal((await tallyPoll(parsePoll(p),out.events)).voters,mode==='closed'?0:1);
 assert.equal((await eventPublisher(rx,100)(v,parsePoll(p).relays,signal())).accepted,mode==='closed');assert.equal(r.sent.length,1);
 if(mode==='silent'){const job=new AbortController(),pending=query(parsePoll(p),undefined,job.signal);await wait(()=>r.requests.length===2);job.abort();await assert.rejects(pending,{name:'AbortError'});await wait(()=>r.closed.length>0);}
 }finally{rx.dispose();await r.close();}
});
test('follow poll subscription shares unchanged 100 history budget; nonfollow and kind1018 excluded',async()=>{
 const p=await makePoll(),key=p.pubkey,foreign=await seckeySigner('a'.repeat(64)).signEvent({kind:p.kind,tags:p.tags,content:p.content,created_at:now()-90}),v=await signer.signEvent({kind:1018,created_at:now(),content:'',tags:[['e',p.id],['response','a']]}),r=await server([p,foreign,v]),store=new TimelineStore(now(),[]),client=createTimelineClient(store,{relays:[r.url],websocketCtor:WebSocket});Nip11Registry.set(r.url,{});
 try{client.setTimeline(key,[key]);await wait(()=>store.getSnapshot().notes.length===1);assert.equal(store.getSnapshot().notes[0].id,p.id);assert.equal(r.requests.filter(m=>m[2].kinds.includes(1068)).length,1);const plan=planTimeline([key]);assert.equal(plan.parts.reduce((sum,p)=>sum+p.limit+(p.genericLimit??0),0),100);assert.deepEqual(timelineFilters(plan.parts[0])[0].kinds,[1,6,1111,1068]);assert.ok(!r.requests.some(m=>m[2].kinds.includes(1018)));assert.equal(r.sent.length,0);}finally{client();await r.close();}
});
