import {test} from 'node:test';
import assert from 'node:assert/strict';
import {renderToStaticMarkup} from 'react-dom/server';
import {createElement} from 'react';
import {About} from '../src/components/UserPage';
import {routeKey,userPath} from '../src/user/navigation';
import {profileInfo} from '../src/profile/data';
import type {Note} from '../src/timeline/store';
import {UserPageQuery,discoveryRelays} from '../src/user/pageQuery';
import {createServer} from 'node:http';
import {WebSocket,WebSocketServer} from 'ws';
import {createRxNostr} from 'rx-nostr';
import {verifiedEvent} from '../src/nostr/validation';
import {seckeySigner} from '@rx-nostr/crypto';
test('canonical npub routes and plain full about links',()=>{
 const key='a'.repeat(64);assert.equal(routeKey(userPath(key)),key);assert.equal(routeKey('/npub1broken'),undefined);assert.equal(routeKey('/nprofile1broken'),undefined);
 const about='こんにちは\nhttps://example.com/very/long/path?q=value#anchor <script>x</script>';
 const info=profileInfo({content:JSON.stringify({about}),tags:[]} as unknown as Note);assert.equal(info?.about,about);
 const html=renderToStaticMarkup(createElement(About,{text:about}));assert.ok(html.includes('target="_blank"'));assert.ok(html.includes('rel="noopener noreferrer"'));assert.ok(html.includes('>https://example.com/very/long/path?q=value#anchor</a>'));assert.ok(!html.includes('<script>'));assert.ok(!html.includes('🔗'));
});
test('NIP-65 discovery uses write relays, deduplicates and caps at eight',()=>{
 const event={tags:[['r','wss://read.example','read'],['r','wss://write.example','write'],['r','wss://both.example'],['r','ws://unsafe.example'],...Array.from({length:20},(_,i)=>['r',`wss://relay${i}.example`])]} as Note;
 const relays=discoveryRelays(['wss://bootstrap.example','wss://write.example'],event);assert.equal(relays.length,8);assert.equal(new Set(relays).size,8);assert.ok(relays.includes('wss://both.example'));assert.ok(!relays.includes('wss://read.example'));assert.ok(!relays.includes('ws://unsafe.example'));
});
test('one-shot verified guest discovery and inclusive same-second pagination; CLOSE, abort, timeout',async()=>{
 const signer=seckeySigner('8'.repeat(64)),key=await signer.getPublicKey();
 const notes:Note[]=[];for(let i=0;i<75;i++)notes.push(await signer.signEvent({kind:i%2?1:6,created_at:100,content:String(i),tags:[]}));
 notes.push(await signer.signEvent({kind:1,created_at:99,content:'older',tags:[]}));notes.sort((a,b)=>b.created_at-a.created_at||a.id.localeCompare(b.id));
 const server=createServer((_q,r)=>r.end('{}')),wss=new WebSocketServer({server}),requests:any[][]=[],closes:string[]=[];let silence=false,omitEose=false;
 wss.on('connection',ws=>ws.on('message',raw=>{const m=JSON.parse(raw.toString());if(m[0]==='CLOSE'){closes.push(m[1]);return;}if(m[0]!=='REQ')return;requests.push(m);if(silence)return;
 const f=m[2];if(f.kinds.includes(1)){for(const n of notes.filter(n=>n.created_at<=f.until).slice(0,f.limit))ws.send(JSON.stringify(['EVENT',m[1],n]));ws.send(JSON.stringify(['EVENT',m[1],{...notes[0],sig:'0'.repeat(128)}]));}
 if(!omitEose)ws.send(JSON.stringify(['EOSE',m[1]]));
 }));
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const url=`ws://127.0.0.1:${(server.address() as {port:number}).port}`;
 const rx=createRxNostr({websocketCtor:WebSocket,verifier:verifiedEvent,connectionStrategy:'lazy'}),q=new UserPageQuery(key,500,rx,[url]),seen=new Set<string>();
 try{
  let until=100;for(const count of [30,30,16]){const p=await q.posts(until,seen,new AbortController().signal);assert.equal(p.notes.length,count);for(const n of p.notes){assert.ok(!seen.has(n.id));seen.add(n.id);}until=p.notes.at(-1)!.created_at;}
  assert.equal(seen.size,76);assert.equal(requests.filter(r=>r[2].kinds.includes(10002)).length,1);assert.ok(requests.every(r=>r[2].until!==98));assert.ok(requests.every(r=>r[2].authors[0]===key));
  await new Promise(r=>setTimeout(r,20));assert.ok(closes.length>=requests.length);
  omitEose=true;const partial=await q.posts(100,new Set(),new AbortController().signal);assert.equal(partial.notes.length,30);assert.equal(partial.nextUntil,100);assert.ok(partial.warning);
  silence=true;const abort=new AbortController(),pending=q.posts(100,seen,abort.signal);setTimeout(()=>abort.abort(),20);await assert.rejects(pending,{name:'AbortError'});
  await assert.rejects(q.posts(100,seen,new AbortController().signal),/時間内/);
  silence=false;omitEose=false;const before=requests.filter(r=>r[2].kinds.includes(10002)).length;
  const parallel=new UserPageQuery(key,500,createRxNostr({websocketCtor:WebSocket,verifier:verifiedEvent,connectionStrategy:'lazy'}),[url]);
  try{const [info,page]=await Promise.all([parallel.profile(new AbortController().signal),parallel.posts(100,new Set(),new AbortController().signal)]);assert.equal(info.complete,true);assert.equal(page.notes.length,30);assert.equal(requests.filter(r=>r[2].kinds.includes(10002)).length,before+1,'concurrent metadata and history share discovery');}finally{parallel.dispose();}

 }finally{q.dispose();for(const ws of wss.clients)ws.terminate();await new Promise<void>(r=>wss.close(()=>server.close(()=>r())));}
});
