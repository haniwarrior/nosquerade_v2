import {prepareFork} from '../src/song/forks';
import test from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'node:http';import {WebSocket,WebSocketServer} from 'ws';import {createRxNostr} from 'rx-nostr';import {seckeySigner} from '@rx-nostr/crypto';import {verifiedEvent} from '../src/nostr/validation';import {eventLookup} from '../src/nostr/lookup';import {EventRepository,LookupError} from '../src/nostr/repository';import {referenceLookup} from '../src/reference/lookup';import {coordinateMatches} from '../src/post/coordinate';
const signal=()=>new AbortController().signal;
test('signed songs use existing bounded ID/coordinate REQs, newest valid evidence, shared cache and cleanup',async()=>{
 const signer=seckeySigner('8'.repeat(64)),pubkey=await signer.getPublicKey(),make=(at:number,extra:string[][]=[],d='sfx-song/network',content=JSON.stringify({title:'local',tracks:[{steps:[[440,1]]}]}))=>signer.signEvent({kind:30078,created_at:at,tags:[['d',d],...extra],content});
 const old=await make(1),newer=await make(2),expired=await make(3,[['expiration','1']]),wrong=await make(4,[],'other'),large=await make(5,[],'sfx-song/network','x'.repeat(65536)),bad={...newer,sig:'0'.repeat(128)},records:unknown[][]=[];
 const root=await make(6,[],'sfx-song/root',JSON.stringify({bpm:120,collab:true,tracks:[{steps:[[110,1]]}]}));
 const fork=await make(7,[['e',root.id,'','root'],['e',root.id,'','parent']],'sfx-song/fork',JSON.stringify({bpm:120,tracks:[{steps:[[220,1]]}]}));
 const http=createServer((_q,r)=>r.end('{}')),wss=new WebSocketServer({server:http});wss.on('connection',ws=>ws.on('message',raw=>{const m=JSON.parse(raw.toString());records.push(m);if(m[0]!=='REQ')return;const f=m[2];if(f.ids){for(const e of [old,bad,large,root])if(f.ids.includes(e.id))ws.send(JSON.stringify(['EVENT',m[1],e]));}else{assert.deepEqual(f.authors,[pubkey]);assert.deepEqual(f.kinds,[30078]);assert.deepEqual(f['#d'],['sfx-song/network']);assert.equal(f.limit,3);for(const e of [old,bad,expired,wrong,large,newer])ws.send(JSON.stringify(['EVENT',m[1],e]));}ws.send(JSON.stringify(['EOSE',m[1]]));}));await new Promise<void>(r=>http.listen(0,'127.0.0.1',r));
 const rx=createRxNostr({websocketCtor:WebSocket,verifier:verifiedEvent,skipFetchNip11:true,retry:{strategy:'off'},connectionStrategy:'lazy'});rx.setDefaultRelays([`ws://127.0.0.1:${(http.address() as {port:number}).port}`]);const repo=new EventRepository(()=>undefined,eventLookup(rx,800)),coordinate={kind:30078,pubkey,identifier:'sfx-song/network'};
 try{const results=await Promise.all([repo.getPage({coordinate},signal()),referenceLookup(repo.getPreview)({coordinate},signal())]);assert.ok(results.every(e=>e.id===newer.id&&coordinateMatches(coordinate,e)));assert.equal(records.filter(r=>r[0]==='REQ').length,1);assert.equal((await repo.getPage({coordinate},signal())).id,newer.id);assert.equal(records.filter(r=>r[0]==='REQ').length,1);assert.equal((await repo.getPage({id:old.id},signal())).id,old.id);assert.equal(repo.peekReference({coordinate})?.id,newer.id);assert.equal(records.filter(r=>r[0]==='REQ').length,2);
 repo.clear();const before=records.filter(r=>r[0]==='REQ').length,shared=await Promise.allSettled([repo.getBackground({id:old.id,purpose:'reference',expectedCoordinate:{...coordinate,identifier:'sfx-song/wrong'}},signal()),repo.getBackground({id:old.id,purpose:'reference'},signal())]);assert.equal(shared[0].status,'rejected');assert.equal(shared[1].status,'fulfilled');assert.equal(records.filter(r=>r[0]==='REQ').length,before+1);
 repo.clear();await assert.rejects(repo.getPage({id:newer.id},signal()),(e:LookupError)=>e.code==='not-found');await assert.rejects(repo.getPage({id:large.id},signal()),(e:LookupError)=>e.code==='not-found');assert.equal(repo.peekReference({id:newer.id}),undefined);await new Promise(r=>setTimeout(r,10));assert.ok(records.some(r=>r[0]==='CLOSE'));assert.ok(records.every(r=>['REQ','CLOSE'].includes(String(r[0]))));
 repo.clear();
 const count=records.length;
 const prepare=prepareFork(fork,referenceLookup(repo.getPreview));
 const both=await Promise.all([prepare(signal(),()=>{}),prepare(signal(),()=>{})]);
 assert.ok(both.every(r=>!r.fallback&&r.score.tracks.length===2));
 assert.equal((await prepare(signal(),()=>{})).fallback,false);
 const reqs=records.slice(count).filter(r=>r[0]==='REQ');
 assert.equal(reqs.length,1);assert.deepEqual((reqs[0][2] as {ids:string[]}).ids,[root.id]);
 assert.ok(!records.slice(count).some(r=>r[0]==='EVENT'));
 }finally{repo.dispose();rx.dispose();for(const ws of wss.clients)ws.terminate();await new Promise<void>(r=>wss.close(()=>http.close(()=>r())));}
});
