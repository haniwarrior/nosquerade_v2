import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WebSocket,WebSocketServer} from 'ws';
import {seckeySigner} from '@rx-nostr/crypto';
import {createTimelineClient} from '../src/nostr/client';
import {TimelineStore} from '../src/timeline/store';
import {hashtagTags,hashtagTokens,hashRoute,hashtagPath} from '../src/post/hashtag';
import {bodyDisplayTokens} from '../src/post/body';
import {DISPLAY_KINDS,eventDisplaySupported} from '../src/event/data';
import {orderPosts} from '../src/user/pageQuery';

test('Unicode, delimiters, emoji, URL fragments and legacy references share tag recognition',()=>{
 const content='  (#秋田)、#Nostr\n#nOSTR #é_12。#雪 # #[0] :fox: https://example.org/#bad';
 assert.deepEqual(hashtagTags(content),['秋田','nostr','é_12','雪'].map(t=>['t',t]));
 const tokens=hashtagTokens(bodyDisplayTokens({content,tags:[['emoji','fox','https://example.org/f.png']]}));
 assert.deepEqual(tokens.flatMap(t=>t.type==='text'&&t.hashtag?[t.text]:[]),['#秋田','#Nostr','#nOSTR','#é_12','#雪']);
});
test('strict root fragment routing',()=>{
 for(const value of ['秋田','Nostr'])assert.equal(hashRoute(hashtagPath(value)),value.toLowerCase());
 for(const path of ['/#','/#%','/#a%20b','/note#x','/#'+('a'.repeat(129))])assert.equal(hashRoute(path),undefined);
});
test('display kinds include songs but exclude settings',()=>{
 assert.ok(DISPLAY_KINDS.includes(30078));
 for(const [value,expected] of [['sfx-song/a',true],['nosquerade_preference',false]] as const)
  assert.equal(eventDisplaySupported({kind:30078,tags:[['d',value]]}),expected);
});
test('finite #t on shared read pool: overlap, signatures, filtering, timeout and cancellation',async()=>{
 const signer=seckeySigner('3'.repeat(64));
 const sign=(content:string,kind=1,tag='秋田')=>signer.signEvent({kind,content,created_at:100,tags:[['t',tag],['d','nosquerade_preference']]});
 const notes=(await Promise.all(Array.from({length:37},(_,i)=>sign(String(i))))).sort(orderPosts);
 const invalid=[await sign('prefs',30078),await sign('wrong',1,'wrong'),{...await sign('fake'),sig:'0'.repeat(128)}];
 const requests:any[]=[],closed:string[]=[],servers:WebSocketServer[]=[],urls:string[]=[];
 let silent=2;
 for(let i=0;i<3;i++){
  const ws=new WebSocketServer({port:0,host:'127.0.0.1'});servers.push(ws);
  await new Promise<void>(r=>ws.once('listening',r));
  urls.push('ws://127.0.0.1:'+(ws.address() as {port:number}).port);
  ws.on('connection',socket=>socket.on('message',raw=>{
   const [op,id,f]=JSON.parse(raw.toString());
   if(op==='CLOSE'){closed.push(id);return;}
   requests.push({i,f});if(i>=silent)return;
   for(const e of [...invalid,...notes.filter((_,n)=>i===0?n<23:n>=18)].slice(0,f.limit))socket.send(JSON.stringify(['EVENT',id,e]));
   socket.send(JSON.stringify(['EOSE',id]));
  }));
 }
 const store=new TimelineStore(0,urls);
 const client=createTimelineClient(store,{relays:urls,websocketCtor:WebSocket});
 client.setRelays(urls.map((url,i)=>({url,read:i<2,write:true})));
 const query=client.queryTag;
 const signal=new AbortController().signal;
 try{
  assert.equal(requests.length,0);
  const first=await query('秋田',200,new Set(),signal);
  assert.equal(first.notes.length,30);assert.equal(first.nextUntil,100);
  assert.deepEqual(requests[0].f['#t'],['秋田']);assert.equal(requests[0].f.limit,30);
  assert.deepEqual(requests[0].f.kinds,DISPLAY_KINDS);
  const second=await query('秋田',100,new Set(first.notes.map(n=>n.id)),signal);
  assert.deepEqual([...first.notes,...second.notes].map(n=>n.id),notes.map(n=>n.id));
  assert.ok(requests.some(r=>r.f.limit===60));assert.ok(requests.every(r=>r.i<2));
  assert.equal(store.findEvent(first.notes[0].id),undefined);
  silent=1;const partial=await query('秋田',200,new Set(),signal);assert.ok(partial.warning);assert.deepEqual(partial.notes,notes.slice(0,23));
  silent=0;await assert.rejects(query('秋田',200,new Set(),signal));
  const c=new AbortController(),pending=query('秋田',200,new Set(),c.signal);
  await new Promise(r=>setTimeout(r,40));const count=closed.length;c.abort();await assert.rejects(pending,{name:'AbortError'});
  await new Promise(r=>setTimeout(r,40));assert.ok(closed.length>count);
  const stale=query('秋田',200,new Set(),signal);
  client.setRelays([{url:urls[2],read:true,write:false}]);
  await assert.rejects(stale,{name:'AbortError'});
 }finally{
  client();for(const ws of servers){for(const socket of ws.clients)socket.terminate();ws.close();}
 }
});

test('compact article excludes code, image labels and links even with identical tags',async()=>{
 const {articleMarkdown,articleTagMask}=await import('../src/article/markdown');
 const event=await seckeySigner('4'.repeat(64)).signEvent({kind:30023,created_at:5,tags:[['d','a']],content:'`#雪` [#雪](https://example.org) ![#雪](https://example.org/p.png) #雪'});
 const {plain}=articleMarkdown(event);
 const parts=hashtagTokens(bodyDisplayTokens(event,plain),{plain,mask:articleTagMask(event)});
 assert.equal(parts.filter(t=>t.type==='text'&&t.hashtag).length,1);
 assert.deepEqual(parts.at(-1),{type:'text',text:'#雪',hashtag:'雪'});
});
