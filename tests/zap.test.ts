import test from 'node:test';import assert from 'node:assert/strict';import {bech32} from '@scure/base';import {seckeySigner} from '@rx-nostr/crypto';
import {safeZapUrl,zapEndpoint,zapPublicKey,zapRecipient,zapResponse,zapTarget} from '../src/zap/data';import {ZapRepository,fetchZap,ZAP_LIMITS} from '../src/zap/repository';import type {ProfileInfoLookup} from '../src/profile/query';import type {Note} from '../src/timeline/store';
const key=await seckeySigner('4'.repeat(64)).getPublicKey(),other=await seckeySigner('5'.repeat(64)).getPublicKey(),signal=()=>new AbortController().signal;
const response=(patch:Record<string,unknown>={})=>({tag:'payRequest',allowsNostr:true,nostrPubkey:key,callback:'https://wallet.example/callback',minSendable:1000,maxSendable:1000000,metadata:'[["text/plain","tips"]]',...patch});
const profile=(lud16='me@wallet.example'):ProfileInfoLookup=>async()=>({lud16});
const note=(kind=1,tags:string[][]=[]):Note=>({kind,tags,id:'a'.repeat(64),pubkey:key,created_at:1,content:'',sig:'0'.repeat(128)});
test('NIP57 response requires BIP340 key, safe callback, positive safe msat bounds and structured pay metadata',()=>{
 assert.equal(zapPublicKey(key),true);assert.equal(zapPublicKey('f'.repeat(64)),false);assert.equal(zapResponse(response(),'https://wallet.example/pay')?.minSendable,1000);
 for(const patch of [{allowsNostr:false},{allowsNostr:'true'},{nostrPubkey:undefined},{nostrPubkey:'wrong'},{nostrPubkey:'f'.repeat(64)},{callback:'http://wallet.example'},{callback:'https://127.0.0.1/'},{minSendable:0},{maxSendable:10},{maxSendable:Infinity},{maxSendable:Number.MAX_SAFE_INTEGER+1},{minSendable:'1000'},{metadata:'{}'},{metadata:'[["image/png","no text"]]'},{commentAllowed:-1}])assert.equal(zapResponse(response(patch),'https://wallet.example/pay'),undefined,JSON.stringify(patch));
});
test('lud16 and lud06 endpoints are finite public HTTPS only and never callback/amount requests',()=>{
 assert.equal(zapEndpoint({lud16:'user+tips@wallet.example'}),'https://wallet.example/.well-known/lnurlp/user%2Btips');
 const encode=(s:string)=>bech32.encode('lnurl',bech32.toWords(new TextEncoder().encode(s)),4096);
 assert.equal(zapEndpoint({lud06:encode('https://wallet.example/pay?user=one')}),'https://wallet.example/pay?user=one');assert.equal(zapEndpoint({lud16:'me@wallet.example',lud06:encode('https://other.example/pay')}),'https://wallet.example/.well-known/lnurlp/me');
 for(const url of ['http://wallet.example/pay','https://localhost/pay','https://127.1/pay','https://[::1]/pay','https://u:p@wallet.example/pay','https://service.local/pay','https://wallet.example/#x','https://wallet.example/pay?amount=1000'])assert.equal(zapEndpoint({lud06:encode(url)}),undefined,url);
 assert.equal(zapEndpoint({lud06:'lnurl1broken'}),undefined);assert.equal(zapEndpoint({lud16:'broken'}),undefined);assert.equal(zapEndpoint({}),undefined);assert.equal(safeZapUrl('javascript:alert(1)'),undefined);
});
test('single Appendix G recipient overrides author; malformed/split tags never fallback; repost resolves only original kind1',()=>{
 assert.deepEqual(zapRecipient(note()),{pubkey:key});const single=['zap',other,'wss://relay.example','2'];assert.deepEqual(zapRecipient(note(1,[single])),{pubkey:other,relayHint:'wss://relay.example'});
 for(const tags of [[['zap']],[['zap','bad','wss://relay.example']],[['zap',other,'']],[['zap',other,'ws://relay.example']],[['zap',other,'wss://relay.example','0']],[single,single]])assert.equal(zapRecipient(note(1,tags)),undefined);
 const original=note(),repost={...note(6,[['e',original.id]]),id:'c'.repeat(64)};assert.equal(zapTarget(repost),undefined);assert.equal(zapTarget(repost,original),original);assert.equal(zapTarget(repost,{...original,id:'d'.repeat(64)}),undefined);assert.equal(zapTarget(repost,{...original,kind:1111}),undefined);
 const quote=note(1,[['q','d'.repeat(64)]]);assert.equal(zapTarget(quote,original),quote);assert.equal(zapTarget(note(7)),undefined);
});
test('HTTP validates size, MIME, redirects, status, JSON and never calls the returned callback',async()=>{
 const calls:string[]=[];const fetcher=(async(url,options)=>{calls.push(String(url));assert.equal(options?.redirect,'error');assert.equal(options?.credentials,'omit');assert.equal(options?.referrerPolicy,'no-referrer');assert.equal(options?.method,undefined);return new Response(JSON.stringify(response()),{headers:{'content-type':'application/json'}});}) as typeof fetch;
 assert.equal((await fetchZap('https://wallet.example/pay',signal(),fetcher)).state,'supported');assert.deepEqual(calls,['https://wallet.example/pay']);
 for(const body of ['<html>oops</html>','{'])await assert.rejects(fetchZap('https://wallet.example/pay',signal(),async()=>new Response(body,{headers:{'content-type':'application/json'}})));
 await assert.rejects(fetchZap('https://wallet.example/pay',signal(),async()=>new Response('{}',{headers:{'content-type':'text/html'}})));
 await assert.rejects(fetchZap('https://wallet.example/pay',signal(),async()=>new Response('x'.repeat(ZAP_LIMITS.responseBytes+1),{headers:{'content-type':'application/json'}})));
 await assert.rejects(fetchZap('https://wallet.example/pay',signal(),async()=>new Response('{}',{headers:{'content-type':'application/json','content-length':'9999999'}})));
 await assert.rejects(fetchZap('https://wallet.example/pay',signal(),async()=>{throw Error('CORS');}));
 const bad=async()=>new Response(JSON.stringify(response({allowsNostr:false})),{headers:{'content-type':'application/json'}});assert.equal((await fetchZap('https://wallet.example/pay',signal(),bad)).state,'unsupported');
});
test('same recipient shares HTTP/cache with per-consumer cancellation; changed address cannot reuse old capability',async()=>{
 let address='me@wallet.example',calls=0,release!:(r:Response)=>void,now=1000;const repo=new ZapRepository(async()=>({lud16:address}),(async()=>{calls++;return new Promise(r=>release=r);}) as typeof fetch,()=>now);
 try{const a=new AbortController(),first=repo.lookup({pubkey:key},a.signal),second=repo.lookup({pubkey:key},signal());await Promise.resolve();await Promise.resolve();assert.equal(calls,1);a.abort();assert.equal((await first).state,'unknown');release(new Response(JSON.stringify(response()),{headers:{'content-type':'application/json'}}));assert.equal((await second).state,'supported');assert.equal((await repo.lookup({pubkey:key},signal())).state,'supported');assert.equal(calls,1);address='new@wallet.example';const changed=repo.lookup({pubkey:key},signal());await Promise.resolve();await Promise.resolve();assert.equal(calls,2);release(new Response(JSON.stringify(response()),{headers:{'content-type':'application/json'}}));await changed;now+=ZAP_LIMITS.successTtl+1;const expired=repo.lookup({pubkey:key},signal());await Promise.resolve();await Promise.resolve();assert.equal(calls,3);release(new Response(JSON.stringify(response()),{headers:{'content-type':'application/json'}}));await expired;}finally{repo.dispose();}
});
test('error TTL is short, missing profile is unknown and invalid/missing address is non-support without HTTP',async()=>{
 let calls=0,now=1000;const repo=new ZapRepository(profile(),(async()=>{calls++;throw Error('CORS');}) as typeof fetch,()=>now);
 try{assert.equal((await repo.lookup({pubkey:key},signal())).state,'error');await repo.lookup({pubkey:key},signal());assert.equal(calls,1);now+=ZAP_LIMITS.errorTtl+1;await repo.lookup({pubkey:key},signal());assert.equal(calls,2);}finally{repo.dispose();}
 for(const info of [undefined,{}, {lud16:'broken'}]){const r=new ZapRepository(async()=>info,async()=>{throw Error('must not fetch');});try{assert.equal((await r.lookup({pubkey:key},signal())).state,info?'unsupported':'unknown');}finally{r.dispose();}}
});
test('HTTP queue/concurrency are bounded and clear cancels active/waiting/late work without new requests',async()=>{
 let active=0,peak=0,starts=0;const fetcher=((_url,options)=>new Promise((_resolve,reject)=>{starts++;active++;peak=Math.max(peak,active);options?.signal?.addEventListener('abort',()=>{active--;reject(new DOMException('abort','AbortError'));},{once:true});})) as typeof fetch;
 const repo=new ZapRepository(profile(),fetcher);const promises=Array.from({length:80},(_,i)=>repo.lookup({pubkey:i.toString(16).padStart(64,'0')},signal()));await Promise.resolve();await Promise.resolve();assert.equal(starts,2);assert.equal(peak,2);repo.clear();await Promise.all(promises);assert.equal(starts,2);assert.equal(active,0);repo.dispose();
});
test('timeout settles as error and aborts HTTP; detached last consumer is not cached',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let aborted=false;const repo=new ZapRepository(profile(),((_u,o)=>new Promise((_r,j)=>o?.signal?.addEventListener('abort',()=>{aborted=true;j(Error('abort'));},{once:true}))) as typeof fetch);
 try{const pending=repo.lookup({pubkey:key},signal());await Promise.resolve();await Promise.resolve();t.mock.timers.tick(ZAP_LIMITS.timeout+1);assert.equal((await pending).state,'error');assert.equal(aborted,true);}finally{repo.dispose();}
});
test('unsupported TTL and finite LRU byte/count bounds; response objects cannot mutate the cache',async()=>{
 let calls=0,now=1,allows=true;const repo=new ZapRepository(profile(),async()=>{calls++;return new Response(JSON.stringify(response({allowsNostr:allows})),{headers:{'content-type':'application/json'}});},()=>now);
 try{allows=false;await repo.lookup({pubkey:key},signal());await repo.lookup({pubkey:key},signal());assert.equal(calls,1);now+=ZAP_LIMITS.unsupportedTtl+1;allows=true;const result=await repo.lookup({pubkey:key},signal());assert.equal(calls,2);if(result.state==='supported')result.info.callback='https://changed.example/';const again=await repo.lookup({pubkey:key},signal());assert.equal(again.state==='supported'&&again.info.callback,'https://wallet.example/callback');for(let i=0;i<300;i++)await repo.lookup({pubkey:i.toString(16).padStart(64,'0')},signal());const internal=repo as unknown as {cache:Map<string,unknown>;bytes:number};assert.ok(internal.cache.size<=ZAP_LIMITS.cacheCount);assert.ok(internal.bytes<=ZAP_LIMITS.cacheBytes);}finally{repo.dispose();}
});
test('actual local mock HTTP receives only the initial GET, never invoice parameters or callback',async()=>{
 const {createServer}=await import('node:http');const seen:string[]=[];const server=createServer((req,res)=>{seen.push(req.url!);assert.equal(req.method,'GET');assert.equal(req.headers.authorization,undefined);res.setHeader('content-type','application/json');res.end(JSON.stringify(response()));});await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const port=(server.address() as {port:number}).port;
 try{const fetcher=((input,init)=>{const u=new URL(String(input));return fetch(`http://127.0.0.1:${port}`+u.pathname+u.search,init);}) as typeof fetch;assert.equal((await fetchZap('https://wallet.example/.well-known/lnurlp/alice',signal(),fetcher)).state,'supported');assert.deepEqual(seen,['/.well-known/lnurlp/alice']);}finally{await new Promise<void>(r=>server.close(()=>r()));}
});
