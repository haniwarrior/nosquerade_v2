import test from 'node:test';
import assert from 'node:assert/strict';
import {seckeySigner} from '@rx-nostr/crypto';
import {createRxNostr,Nip11Registry} from 'rx-nostr';
import {WebSocket,WebSocketServer} from 'ws';
import type {Note} from '../src/timeline/store';
import {verifiedEvent} from '../src/nostr/validation';
import {UserPageQuery} from '../src/user/pageQuery';
import {BadgeReader,BADGE_LIMIT,type BadgeFilter} from '../src/user/badges';

const [user,issuer,other]=['1','2','3'].map(k=>seckeySigner(k.repeat(64)));
const [owner,author,stranger]=await Promise.all([user,issuer,other].map(k=>k.getPublicKey()));
const sign=(kind:number,tags:string[][],created_at=1,by=user)=>by.signEvent({kind,tags,content:'',created_at});
const addr=(d:string)=>'30009:'+author+':'+d;
const def=(d:string,time=1)=>sign(30009,[['d',d],['name',d+time],['thumb','javascript:evil'],['thumb','https://example.org/s.png','32x32'],['thumb','https://example.org/m.png','64x64'],['image','https://example.org/l.png']],time,issuer);
const award=(d:string,by=issuer,to=owner)=>sign(8,[['a',addr(d)],['p',stranger],['p',to]],1,by);
const [a,b,c]=await Promise.all(['a','b','c'].map(d=>award(d)));
const pair=(d:string,e:Note)=>[['a',addr(d)],['e',e.id]];
const list=await sign(10008,[...pair('a',a),['a','30008:'+owner+':set'],...pair('c',c)],3);
const set=await sign(30008,[['d','set'],...pair('b',b),...pair('a',a),['a','30008:'+owner+':nested']]);
const legacy=await sign(30008,[['d','profile_badges'],...pair('c',c)],2);
const data=[a,b,c,await def('a'),await def('a',2),await def('b'),await def('c'),set];
const signal=()=>new AbortController().signal;
function matches(e:Note,f:BadgeFilter){
 return f.kinds.includes(e.kind)&&(!f.authors||f.authors.includes(e.pubkey))&&(!f.ids||f.ids.includes(e.id))&&
  (!f['#d']||f['#d'].includes(e.tags.find(t=>t[0]==='d')?.[1]??''));
}
function reader(events:Note[],calls:BadgeFilter[][]=[]){
 return new BadgeReader(owner,async filters=>{
  calls.push(filters);
  return {events:events.filter(e=>filters.some((f:BadgeFilter)=>matches(e,f))),complete:true};
 });
}
test('current, legacy, newest empty, ordered one-level set and latest thumbnails',async()=>{
 const calls:BadgeFilter[][]=[];
 const page=await reader([...data,legacy,list],calls).load(32,signal());
 assert.deepEqual(page?.items.map(b=>b.name),['a2','b1','c1']);
 assert.equal(page?.items[0].small,'https://example.org/m.png');
 assert.equal(page?.items[0].large,'https://example.org/l.png');
 assert.equal(calls.length,3);
 assert.deepEqual(calls[1][0]['#d'],['set']);
 assert.equal(calls[2].find(f=>f.ids)?.ids?.length,3);
 assert.deepEqual((await reader([...data,legacy]).load(4,signal()))?.items.map(b=>b.d),['c']);
 for(const empty of [await sign(10008,[],4),await sign(30008,[['d','profile_badges']],4)]){
  assert.deepEqual((await reader([...data,list,legacy,empty]).load(4,signal()))?.items,[]);
 }
});
test('bad issuer, recipient, coordinate, signature and incomplete pairs do not hide subsequent valid entries',async()=>{
 const wrong=await award('a',other),missing=await award('a',issuer,stranger),tampered={...a,sig:'0'.repeat(128)};
 const root=await sign(10008,[['a',addr('c')],['name','gap'],['e',c.id],...pair('a',wrong),...pair('a',missing),...pair('a',b),...pair('a',a),...pair('b',b)]);
 const page=await reader([root,wrong,missing,tampered,...data.slice(1)]).load(10,signal());
 assert.deepEqual(page?.items.map(x=>x.d),['b']);
 assert.equal(await reader([{...root,content:'invalid'}]).load(4,signal()),undefined);
});
test('confirmed absence is cached, failed reads preserve previously verified data',async()=>{
 const empty=await reader([]).load(4,signal());
 assert.equal(empty?.list,'');
 const failed=new BadgeReader(owner,async()=>({events:[],complete:false}));
 assert.equal(await failed.load(4,signal()),undefined);
 const saved=await reader([list,...data]).load(4,signal());
 assert.ok(saved?.items.length);
 const stale={...saved!,until:0};
 assert.equal(await failed.load(4,signal(),stale),stale);
});
test('bounded sequential batching, deferred expansion, no duplicate definitions or ID lookups',async()=>{
 const tags:string[][]=[],events:Note[]=[],calls:BadgeFilter[][]=[];
 for(let i=0;i<BADGE_LIMIT+2;i++){
  const item=await award(String(i));events.push(item,await def(String(i)));tags.push(...pair(String(i),item));
 }
 const q=reader([await sign(10008,tags),...events],calls);
 const first=await q.load(12,signal());assert.equal(first?.items.length,12);assert.equal(calls.length,2);
 const all=await q.load(200,signal());assert.equal(all?.items.length,BADGE_LIMIT);
 assert.equal(calls.length,9);assert.ok(calls.every(batch=>batch.length<=13));
 assert.equal(new Set(calls.flat().flatMap(f=>f.ids??[])).size,BADGE_LIMIT);
});
test('local sockets share discovery, select valid partial results, abort and release',async()=>{
 const urls:string[]=[],servers:WebSocketServer[]=[],requests:string[]=[],closed:string[]=[];
 for(let i=0;i<2;i++){
  const server=new WebSocketServer({host:'127.0.0.1',port:0});servers.push(server);
  await new Promise<void>(r=>server.once('listening',r));const address=server.address();if(!address||typeof address==='string')throw Error();
  const url='ws://127.0.0.1:'+address.port;urls.push(url);Nip11Registry.set(url,{});
  server.on('connection',ws=>ws.on('message',raw=>{
   const [op,id,...filters]=JSON.parse(raw.toString());
   if(op==='CLOSE'){closed.push(id);return;}
   assert.equal(op,'REQ');requests.push(id);
   if(i&&!filters[0].kinds.includes(10002))return;
   for(const e of [list,...data])if(filters.some((f:BadgeFilter)=>matches(e,f)))ws.send(JSON.stringify(['EVENT',id,e]));
   ws.send(JSON.stringify(['EOSE',id]));
  }));
 }
 const q=new UserPageQuery(owner,450,createRxNostr({websocketCtor:WebSocket,verifier:verifiedEvent,skipFetchNip11:true}),urls);
 try{
  const page=await q.badges(12,signal());assert.deepEqual(page?.items.map(b=>b.d),['a','b','c']);
  assert.equal(requests.length,8);assert.equal(page?.partial,true);
  await q.badges(12,signal(),page);assert.equal(requests.length,8);
  const job=new AbortController();const silent=new UserPageQuery(owner,450,createRxNostr({websocketCtor:WebSocket,verifier:verifiedEvent,skipFetchNip11:true}),[urls[1]]);
  try{
  const pending=silent.badges(12,job.signal);setTimeout(()=>job.abort(),40);
  await assert.rejects(pending,{name:'AbortError'});
  }finally{silent.dispose();}
  await new Promise(r=>setTimeout(r,30));assert.ok(closed.length>=8);
 }finally{q.dispose();for(const s of servers){s.clients.forEach(ws=>ws.terminate());s.close();}}
});
