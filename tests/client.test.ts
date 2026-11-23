import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket, WebSocketServer } from 'ws';
import { createServer } from 'node:http';
import { seckeySigner } from '@rx-nostr/crypto';
import { createTimelineClient } from '../src/nostr/client';
import { TimelineStore } from '../src/timeline/store';
const wait = async (predicate: () => boolean, ms=12000) => {
  const until=Date.now()+ms;
  while(!predicate()) { if(Date.now()>until) throw new Error('Timed out'); await new Promise(r=>setTimeout(r,20)); }
};
test('real rx-nostr: one REQ/socket, EOSE keeps live feed, verification, reconnect, cleanup', async () => {
  const server=createServer((_req,res)=>{res.setHeader('Content-Type','application/nostr+json');res.end('{}');});
  const wss=new WebSocketServer({server});
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  const address=server.address() as {port:number}; const url=`ws://127.0.0.1:${address.port}`;
  const store=new TimelineStore(Math.floor(Date.now()/1000),[url]);
  const signer=seckeySigner('1'.repeat(64));
  const old=await signer.signEvent({kind:1,created_at:Math.floor(Date.now()/1000)-10,content:'履歴',tags:[]});
  const live=await signer.signEvent({kind:1,created_at:Math.floor(Date.now()/1000),content:'リアルタイム',tags:[]});
  const other=await signer.signEvent({kind:16,created_at:live.created_at,content:'対象外',tags:[]});
  let connections=0; let requests=0; let closes=0; let socket: WebSocket; let subId='';
  const outgoing: string[]=[];
  wss.on('connection',ws=>{
    socket=ws; connections++;
    ws.on('message',raw=>{
      const msg=JSON.parse(raw.toString());outgoing.push(msg[0]);
      if(msg[0]==='CLOSE') closes++;
      if(msg[0]==='REQ') {
        if(msg[2].ids) { ws.send(JSON.stringify(['CLOSED',msg[1],'blocked'])); return; }
        requests++; subId=msg[1]; assert.deepEqual(msg[2],{kinds:[1,6,1111,1068],authors:[old.pubkey],limit:90});
        ws.send(JSON.stringify(['EVENT',subId,old])); ws.send(JSON.stringify(['EVENT',subId,old]));
        ws.send(JSON.stringify(['EVENT',subId,other]));
        ws.send(JSON.stringify(['EVENT',subId,{...live,sig:'0'.repeat(128)}]));
        ws.send(JSON.stringify(['EOSE',subId]));
        ws.send(JSON.stringify(['AUTH','challenge']));
      }
    });
  });
  const stop=createTimelineClient(store,{relays:[url],websocketCtor:WebSocket});
  stop.setTimeline(old.pubkey,[old.pubkey]);
  try {
    await wait(()=>store.getSnapshot().notes.length===1);
    assert.equal(connections,1);assert.equal(requests,1);
    await assert.rejects(stop.getEvent({id:'d'.repeat(64)},new AbortController().signal),/network/);
    assert.equal(store.getSnapshot().relays[0].closed,false);
    socket!.send(JSON.stringify(['EVENT',subId,live]));
    await wait(()=>store.getSnapshot().notes.length===2);
    assert.equal(store.getSnapshot().notes[0].content,'リアルタイム');
    store.setAtTop(false);
    socket!.close(1012,'restart');
    await wait(()=>connections===2 && requests===2);
    await new Promise(r=>setTimeout(r,100));
    assert.equal(store.getSnapshot().notes.length,2);assert.equal(store.getSnapshot().pendingCount,0);
    assert.ok(!outgoing.includes('AUTH'));assert.ok(!outgoing.includes('EVENT'));
    stop();stop();
    await wait(()=>wss.clients.size===0);
    assert.ok(closes>=1);assert.equal(requests,2);
  } finally {stop();for(const client of wss.clients) client.terminate();await new Promise<void>(r=>wss.close(()=>server.close(()=>r())));}
});
