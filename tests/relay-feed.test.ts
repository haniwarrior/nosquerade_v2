import test from 'node:test';
import assert from 'node:assert/strict';
import {createRxNostr,Nip11Registry} from 'rx-nostr';
import {WebSocket,WebSocketServer} from 'ws';
import {seckeySigner} from '@rx-nostr/crypto';
import {relayFeed,type FeedStatus} from '../src/nostr/relayFeed';
import {publicRelay,relayRoute,relayPath} from '../src/nostr/relayRoute';
import {bodyDisplayTokens} from '../src/post/body';
import {hashtagTokens} from '../src/post/hashtag';
import {articleMarkdown,articleTagMask} from '../src/article/markdown';
import {TimelineStore} from '../src/timeline/store';
import {verifiedEvent} from '../src/nostr/validation';
import {npub} from '../src/account/nip07';

test('relay paths preserve ports and nested paths and reject unsafe authorities and secrets',()=>{
 for(const url of ['wss://yabu.me','wss://nos.lol','wss://example.com:8443/a/b','wss://example.com/nostr/']){
  assert.equal(relayPath(url),'/relay/'+url.slice(6));
  assert.equal(relayRoute(relayPath(url)!)?.url,url);
 }
 for(const host of ['localhost','127.1','0x7f000001','10.0.0.1','192.168.1.1','[::1]','169.254.1.1','home.arpa','a.local','bad..com','user:pw@relay.org','@relay.org','relay.org?','relay.org/x?auth=secret','relay.org/#','relay.org:0','relay.org:65536','relay.org/../path','relay.org/%5c','192.168.0.1.nip.io','/relay.org']){
  assert.equal(publicRelay('wss://'+host),undefined,host);
  assert.equal(relayRoute('/relay/'+host)?.url,undefined);
 }
 assert.equal(publicRelay('ws://example.com'),undefined);
 assert.equal(relayRoute('/around/abc'),undefined);
});
test('shared display tokens preserve surrounding Japanese, web links, hashtags, profiles and emoji',()=>{
 const content='こちら「wss://nos.lol」、（wss://example.com:8443/relay）。\nhttps://example.com/ #abc nostr:'+npub('a'.repeat(64))+' :e: wss://secret.org/?token=1 wss://a@bad.org';
 for(const kind of [0,1,7,8,20,21,22,1068,1111,30023]){
  const tokens=hashtagTokens(bodyDisplayTokens({content,kind,tags:[['emoji','e','https://img.example.org/a.png']]}));
  assert.deepEqual(tokens.flatMap(t=>t.type==='text'&&t.relay?[t.text]:[]),['wss://nos.lol','wss://example.com:8443/relay']);
  for(const type of ['url','profile','emoji'])assert.ok(tokens.some(t=>t.type===type));
  assert.ok(tokens.some(t=>t.type==='text'&&t.hashtag==='abc'));
 }
});
const signer=seckeySigner('2'.repeat(64));
test('compact Markdown protects code and link labels',async()=>{
 const note=await signer.signEvent({kind:30023,created_at:12,tags:[['d','test']],content:'`wss://code.org` [wss://label.org](https://example.org) wss://text.org\n\n~~~\nwss://block.org\n~~~'});
 const {plain}=articleMarkdown(note);
 const tokens=hashtagTokens(bodyDisplayTokens(note,plain),{plain,mask:articleTagMask(note)});
 assert.deepEqual(tokens.flatMap(t=>t.type==='text'&&t.relay?[t.text]:[]),['wss://text.org']);
});
test('shared relay sessions keep the other subscription, history and write defaults intact',async()=>{
 const server=new WebSocketServer({host:'127.0.0.1',port:0});
 await new Promise<void>(r=>server.once('listening',r));
 const address=server.address();if(!address||typeof address==='string')throw Error();
 const url='wss://feed.example.com:8443/path',requests:string[]=[],closes:string[]=[],connected:string[]=[];
 const port=address.port;
 class Routed extends WebSocket{constructor(target:string){super('ws://127.0.0.1:'+port);connected.push(target);}}
 const now=Math.floor(Date.now()/1000);
 const event=await signer.signEvent({kind:1,content:'only',tags:[],created_at:now-5});
 let refused=false;
 server.on('connection',s=>s.on('message',raw=>{
  const [op,id,...filters]=JSON.parse(String(raw)) as [string,string,...{kinds:number[];authors?:string[]}[]];
  if(op==='CLOSE'){closes.push(id);return;}
  assert.equal(op,'REQ');requests.push(id);
  assert.deepEqual(filters.flatMap(f=>f.kinds),[1,6,1111,1068,16]);
  assert.ok(filters.every(f=>!f.authors));
  if(refused){s.send(JSON.stringify(['CLOSED',id,'denied']));return;}
  s.send(JSON.stringify(['EVENT',id,event]));s.send(JSON.stringify(['EOSE',id]));
 }));
 Nip11Registry.set(url,{});
 const rx=createRxNostr({websocketCtor:Routed,verifier:verifiedEvent,skipFetchNip11:true,connectionStrategy:'lazy',retry:{strategy:'off'}});
 rx.setDefaultRelays([url]);
 const before=rx.getDefaultRelays(),open=relayFeed(rx,async()=>{throw Error();},Routed);
 const a=new TimelineStore(now,[]),b=new TimelineStore(now,[]);
 const states:FeedStatus[]=[];
 const home=open(url,a,()=>{}),page=open(url,b,s=>states.push(s));
 try{
  await home.start();await page.start();
  for(let i=0;i<50&&!b.getSnapshot().notes.length;i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(connected.length,1);assert.equal(b.getSnapshot().notes[0]?.id,event.id);
  refused=true;await page.start(true);
  assert.equal(states.at(-1),'failed');assert.equal(b.getSnapshot().notes[0]?.id,event.id);
  page.dispose();
  await new Promise(r=>setTimeout(r,40));
  assert.ok(closes.includes(requests[1]));assert.ok(!closes.includes(requests[0]));
  assert.equal(server.clients.size,1);assert.deepEqual(rx.getDefaultRelays(),before);
  assert.throws(()=>open('wss://localhost',b,()=>{}));
 }finally{home.dispose();page.dispose();rx.dispose();for(const s of server.clients)s.terminate();server.close();}
});
