import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {WebSocket,WebSocketServer} from 'ws';
import {createRxNostr} from 'rx-nostr';
import {seckeySigner,verifier} from '@rx-nostr/crypto';
import {replaceableQuery} from '../src/nostr/replaceable';
import {createDiagnostics} from '../src/diagnostics';
import {AccountController} from '../src/account/controller';
import {Preferences} from '../src/account/preferences';
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
test('diagnostic records bounded timings without event content; no logger means no output',()=>{
  const records:any[]=[];const diagnostic=createDiagnostics(r=>records.push(r),3);
  for(let i=0;i<10;i++)diagnostic('sample',{durationMs:i});assert.equal(records.length,3);assert.ok(records.every(r=>r.at&&r.elapsedMs>=0));
});
test('measured authentication is serial; restore still calls getRelays without manual settings',async(t)=>{
  const records:any[]=[],diagnostic=createDiagnostics(r=>records.push(r)),memory=new Map<string,string>();let calls=0;
  const preferences=new Preferences({getItem:k=>memory.get(k)??null,setItem:(k,v)=>{memory.set(k,v);},removeItem:k=>{memory.delete(k);}});
  const account=new AccountController({diagnostic,preferences,provider:()=>({getPublicKey:async()=>{await sleep(20);return 'a'.repeat(64);},getRelays:async()=>{calls++;await sleep(40);return {'wss://one.example':{read:true,write:true}};}}),setRelays:()=>{},query:async()=>({complete:true,responded:1,total:1})});
  await account.login();await sleep(0);assert.equal(calls,1);
  const publicEnd=records.find(r=>r.phase==='auth.getPublicKey.end'),relayStart=records.find(r=>r.phase==='auth.getRelays.start'),relayEnd=records.find(r=>r.phase==='auth.getRelays.end');
  assert.ok(relayStart.elapsedMs>=publicEnd.elapsedMs);assert.ok(publicEnd.durationMs>=15);assert.ok(relayEnd.durationMs>=35);
  account.dispose();const restored=new AccountController({diagnostic,preferences,provider:()=>({getPublicKey:async()=> 'a'.repeat(64),getRelays:async()=>{calls++;return {};}}),setRelays:()=>{},query:async()=>({complete:true,responded:1,total:1})});
  await restored.restore();assert.equal(calls,2);assert.ok(records.some(r=>r.phase==='auth.start'&&r.mode==='restore'));
  t.diagnostic(JSON.stringify({getPublicKeyMs:publicEnd.durationMs,getRelaysMs:relayEnd.durationMs,restoreGetRelaysCalls:1}));restored.dispose();
});
test('kind:3 waits for later EOSE/newer event; missing EOSE returns after bounded grace',async(t)=>{
  const signer=seckeySigner('a'.repeat(64)),owner=await signer.getPublicKey();
  const old=await signer.signEvent({kind:3,created_at:10,content:'not logged',tags:[]}),newer=await signer.signEvent({kind:3,created_at:20,content:'not logged',tags:[]});
  let mode='eose';const records:any[]=[],servers:{server:ReturnType<typeof createServer>;wss:WebSocketServer}[]=[];
  async function relay(slow:boolean){
    const server=createServer((_q,r)=>r.end('{}')),wss=new WebSocketServer({server});servers.push({server,wss});
    wss.on('connection',ws=>ws.on('message',raw=>{const message=JSON.parse(raw.toString());if(message[0]!=='REQ')return;
      setTimeout(()=>{if(ws.readyState===1)ws.send(JSON.stringify(['EVENT',message[1],slow?newer:old]));},slow?60:5);
      if(!slow||mode==='eose')setTimeout(()=>{if(ws.readyState===1)ws.send(JSON.stringify(['EOSE',message[1]]));},slow?180:10);
    }));await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));return `ws://127.0.0.1:${(server.address()as {port:number}).port}`;
  }
  const urls=[await relay(false),await relay(true)],rx=createRxNostr({websocketCtor:WebSocket,verifier,skipFetchNip11:true,disconnectTimeout:100,retry:{strategy:'off'}});rx.setDefaultRelays(urls);
  const query=replaceableQuery(rx,8000,[],createDiagnostics(r=>records.push(r)));
  try{
    let start=performance.now();const result=await query(owner,3,new AbortController().signal),eoseMs=Math.round(performance.now()-start);
    assert.equal(result.event?.id,newer.id);assert.equal(result.complete,true);assert.ok(eoseMs>=170);
    mode='timeout';start=performance.now();const partial=await query(owner,3,new AbortController().signal),timeoutMs=Math.round(performance.now()-start);
    assert.equal(partial.complete,false);assert.equal(partial.event?.id,newer.id);assert.equal(partial.responded,1);assert.ok(timeoutMs>=1150&&timeoutMs<5000);
    assert.ok(records.some(r=>r.phase==='account.query.finish'&&r.reason==='grace'));
    assert.equal(records.filter(r=>r.phase==='account.query.req').length,4);assert.equal(records.filter(r=>r.phase==='account.query.firstEvent').length,4);
    assert.ok(!JSON.stringify(records).includes('not logged'));assert.ok(!JSON.stringify(records).includes(owner));
    t.diagnostic(JSON.stringify({firstQuery:records.filter(r=>r.query===records.find(v=>v.phase==='account.query.start').query&&['account.query.req','account.query.firstEvent','account.query.eose'].includes(r.phase)).map(r=>({phase:r.phase,relay:r.relay===urls[0]?'fast':'slow',afterMs:r.afterMs})),controlledFirstEventDelayMs:5,controlledSlowEoseDelayMs:180,completeMs:eoseMs,missingEoseMs:timeoutMs,requests:4}));
  }finally{rx.dispose();for(const {server,wss} of servers){for(const ws of wss.clients)ws.terminate();await new Promise<void>(r=>wss.close(()=>server.close(()=>r())));}}
});

test('diagnostics redact relay URL credentials, path and query before one-line copying',()=>{const rows:Record<string,unknown>[]=[],trace=createDiagnostics(row=>rows.push(row));trace('relay.connection',{relay:'wss://user:password@relay.example/private?token=secret',state:'connected'});assert.equal(rows[0].relay,'wss://relay.example');assert.doesNotMatch(JSON.stringify(rows[0]),/password|secret|private/);});
