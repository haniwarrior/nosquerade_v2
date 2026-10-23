import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {WebSocket,WebSocketServer} from 'ws';
import {createRxNostr,createRxForwardReq} from 'rx-nostr';
import {seckeySigner,verifier} from '@rx-nostr/crypto';
import {eventLookup} from '../src/nostr/lookup';
import {EventRepository} from '../src/nostr/repository';
const wait=async(check:()=>boolean)=>{const end=Date.now()+3000;while(!check()){if(Date.now()>end)throw Error('timeout');await new Promise(r=>setTimeout(r,10));}};
test('ID lookup shares default socket, queries validated hint in parallel, cancels/closes and reuses cache',async()=>{
  const signer=seckeySigner('2'.repeat(64));
  const event=await signer.signEvent({kind:1,created_at:Math.floor(Date.now()/1000)-10,content:'返信先',tags:[]});
  const wrong=await signer.signEvent({kind:1,created_at:event.created_at,content:'別のID',tags:[]});
  const missing='a'.repeat(64),stalled='b'.repeat(64),closed='c'.repeat(64);
  const stats={defaultSockets:0,hintSockets:0,defaultReq:0,hintReq:0,closes:0};
  const servers=[] as ReturnType<typeof createServer>[];const sockets=[] as WebSocketServer[];
  async function relay(hint:boolean){
    const server=createServer();servers.push(server);const wss=new WebSocketServer({server});sockets.push(wss);
    wss.on('connection',ws=>{
      if(hint)stats.hintSockets++;else stats.defaultSockets++;
      ws.on('message',raw=>{
        const msg=JSON.parse(raw.toString());
        if(msg[0]==='CLOSE'){stats.closes++;return;}
        if(msg[0]!=='REQ')return;
        if(hint)stats.hintReq++;else stats.defaultReq++;
        const filter=msg[2];if(!filter.ids)return; // timeline must stay open
        assert.equal(filter.limit,1);assert.deepEqual(filter.kinds,[1]);assert.ok(filter.until);
        if(filter.ids[0]===stalled)return;
        if(filter.ids[0]===closed){ws.send(JSON.stringify(['CLOSED',msg[1],'restricted']));return;}
        if(hint && filter.ids[0]===event.id){
          ws.send(JSON.stringify(['EVENT',msg[1],wrong]));
          ws.send(JSON.stringify(['EVENT',msg[1],{...event,sig:'0'.repeat(128)}]));
          ws.send(JSON.stringify(['EVENT',msg[1],event]));
        }
        ws.send(JSON.stringify(['EOSE',msg[1]]));
      });
    });
    await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
    return `ws://127.0.0.1:${(server.address() as {port:number}).port}`;
  }
  const normal=await relay(false),hintUrl=await relay(true);
  class RoutedSocket extends WebSocket {
    constructor(url:string|URL){super(/^hint(?:[0-9]+)?\.example$/.test(new URL(url).hostname)?hintUrl:String(url));}
  }
  const rx=createRxNostr({verifier,websocketCtor:RoutedSocket,skipFetchNip11:true,disconnectTimeout:0,retry:{strategy:'off'}});
  rx.setDefaultRelays([normal]);const req=createRxForwardReq();const timeline=rx.use(req).subscribe();req.emit({kinds:[1],authors:['f'.repeat(64)],limit:50});
  const repo=new EventRepository(()=>undefined,eventLookup(rx,250));
  try{
    await wait(()=>stats.defaultReq===1);
    const result=await repo.get({id:event.id,relayHint:'wss://hint.example/'},new AbortController().signal);
    assert.equal(result.id,event.id);assert.equal(result.sig,event.sig);assert.equal(stats.defaultSockets,1);assert.equal(stats.hintSockets,1);
    await wait(()=>sockets[1].clients.size===0); // temporary socket released
    const requests=stats.defaultReq+stats.hintReq;
    await repo.get({id:event.id},new AbortController().signal);assert.equal(stats.defaultReq+stats.hintReq,requests);
    await assert.rejects(repo.get({id:missing,relayHint:'ws://127.0.0.1'},new AbortController().signal),/not-found/);
    assert.equal(stats.hintSockets,1);
    await assert.rejects(repo.get({id:closed},new AbortController().signal),/network/);
    await assert.rejects(repo.get({id:stalled},new AbortController().signal),/timeout/);
    const cancel=new AbortController();const pending=repo.get({id:stalled},cancel.signal);
    await wait(()=>stats.defaultReq>=6);cancel.abort();await assert.rejects(pending,{name:'AbortError'});
    await wait(()=>stats.closes>=4);
    assert.equal(stats.defaultSockets,1);assert.equal(sockets[0].clients.size,1);
    assert.equal(Object.keys(rx.getDefaultRelays()).length,1);
    for(let i=1;i<=7;i++){
      await assert.rejects(repo.get({id:missing,relayHint:`wss://hint${i}.example`},new AbortController().signal),/not-found/);
      await wait(()=>sockets[1].clients.size===0);
    }
    assert.equal(stats.hintSockets,8);
    await assert.rejects(repo.get({id:missing,relayHint:'wss://hint8.example'},new AbortController().signal),/not-found/);
    assert.equal(stats.hintSockets,8); // lifetime cap: a ninth distinct hint is not contacted
  }finally{repo.dispose();timeline.unsubscribe();rx.dispose();for(const wss of sockets){for(const ws of wss.clients)ws.terminate();await new Promise<void>(r=>wss.close(()=>r()));}for(const server of servers)await new Promise<void>(r=>server.close(()=>r()));}
});
