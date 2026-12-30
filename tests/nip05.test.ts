import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nip05Route,canonicalAddress,Nip05Verifier,NIP05_LIMITS,nip05Label,nip05Target,verifyNip05,validPublicKey} from '../src/profile/nip05';
const key='79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798';
const other='c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5';
const signal=()=>new AbortController().signal,tick=()=>new Promise<void>(r=>setImmediate(r));
const mock=(value:unknown,status=200)=>(async()=>new Response(JSON.stringify(value),{status})) as typeof fetch;
test('NIP05 exact original identifier, root display and strict HTTPS domain parsing',()=>{
 for(const [raw,label] of [['_@bbb.com','bbb.com'],['_@sub.example.com','sub.example.com'],['user@sub.example.com','user@sub.example.com'],['aaa@bbb.com','aaa@bbb.com'],['x_@bbb.com','x_@bbb.com']])assert.equal(nip05Label(raw),label);
 assert.deepEqual(nip05Target('_@bbb.com'),{name:'_',url:'https://bbb.com/.well-known/nostr.json?name=_'});
 for(const raw of ['a@https://bbb.com','a@user:pw@bbb.com','a@bbb.com:443','a@bbb.com/path','a@bbb.com?x','a@bbb.com#x','a@127.0.0.1','a@localhost','a@x.local','a@-x.com','a@bbb.com\n','a@bbb.com\\x','a@bbb.com.','a@%62bb.com','a@bbb..com','A@bbb.com','a@'+ 'b'.repeat(510)])assert.equal(nip05Target(raw),undefined,raw);
 assert.equal(validPublicKey(key),true);for(const raw of ['f'.repeat(64),'0'.repeat(64),'x'.repeat(64),'npub1abc',key.toUpperCase()])assert.equal(validPublicKey(raw),false);
});
test('JSON shape, own name, valid matching key and fetch security options',async()=>{
 let url='',options:RequestInit|undefined;
 assert.equal(await verifyNip05(key,'_@bbb.com',signal(),async(input,init)=>{url=String(input);options=init;return new Response(JSON.stringify({names:{_:key}}));}),true);
 assert.equal(url,'https://bbb.com/.well-known/nostr.json?name=_');assert.equal(options?.redirect,'error');assert.equal(options?.credentials,'omit');assert.equal(options?.mode,'cors');
 for(const body of [{names:{aaa:other}},{},{names:[]},{names:{aaa:'npub1abc'}},{names:{aaa:'f'.repeat(64)}},{names:{aaa:key.toUpperCase()}},[],null])assert.equal(await verifyNip05(key,'aaa@bbb.com',signal(),mock(body)),false);
 assert.equal(await verifyNip05(key,'constructor@bbb.com',signal(),mock({names:{}})),false);
 for(const fetcher of [mock({},500),(async()=>new Response('{')) as typeof fetch,(async()=>{throw new TypeError('CORS');}) as typeof fetch])await assert.rejects(verifyNip05(key,'aaa@bbb.com',signal(),fetcher));
});
test('bounded streaming body, declared size and malformed UTF8',async()=>{
 let cancelled=false;const oversized=new ReadableStream<Uint8Array>({pull(c){c.enqueue(new Uint8Array(40000));},cancel(){cancelled=true;}});
 await assert.rejects(verifyNip05(key,'a@bbb.com',signal(),async()=>new Response(oversized)));assert.equal(cancelled,true);
 await assert.rejects(verifyNip05(key,'a@bbb.com',signal(),async()=>new Response('{}',{headers:{'content-length':'999999'}})));
 await assert.rejects(verifyNip05(key,'a@bbb.com',signal(),async()=>new Response(new Uint8Array([255]))));
});
test('shared consumer cancellation, changed nip05, late result exclusion, positive/negative expiry',async()=>{
 const pending:{signal:AbortSignal;resolve:(r:Response)=>void}[]=[];let now=100;
 const verifier=new Nip05Verifier(async(_u,o)=>new Promise(r=>pending.push({signal:o!.signal!,resolve:r})),()=>now);
 const a=new AbortController(),b=new AbortController();const one=verifier.request(key,'a@bbb.com',a.signal),two=verifier.request(key,'a@bbb.com',b.signal);assert.equal(pending.length,1);a.abort();assert.equal(await one,'unverified');assert.equal(pending[0].signal.aborted,false);
 pending[0].resolve(new Response(JSON.stringify({names:{a:key}})));assert.equal(await two,'success');assert.equal(verifier.peek(key,'a@bbb.com'),'success');assert.equal(verifier.peek(key,'b@bbb.com'),'unverified');
 now+=NIP05_LIMITS.successTtl;assert.equal(verifier.peek(key,'a@bbb.com'),'unverified');
 const c=new AbortController(),old=verifier.request(key,'a@bbb.com',c.signal);c.abort();assert.equal(await old,'unverified');assert.equal(pending[1].signal.aborted,true);pending[1].resolve(new Response(JSON.stringify({names:{a:key}})));await tick();assert.equal(verifier.peek(key,'a@bbb.com'),'unverified');
 const failed=verifier.request(key,'b@bbb.com',signal());pending[2].resolve(new Response('{}'));assert.equal(await failed,'failed');now+=NIP05_LIMITS.failureTtl;assert.equal(verifier.peek(key,'b@bbb.com'),'unverified');
});
test('15 current-page requests: two active, priority modal, queue bound and page cancellation',async()=>{
 const pending:{signal:AbortSignal;url:string}[]=[];
 const verifier=new Nip05Verifier(async(u,o)=>new Promise(()=>pending.push({signal:o!.signal!,url:String(u)})));
 const controllers=Array.from({length:15},()=>new AbortController()),requests=controllers.map((c,i)=>verifier.request(key,`a${i}@bbb.com`,c.signal));assert.equal(pending.length,2);
 const modal=new AbortController(),foreground=verifier.request(other,'modal@bbb.com',modal.signal,0);assert.equal(pending[0].signal.aborted,true);assert.equal(pending.at(-1)?.url.includes('name=modal'),true);
 controllers.forEach(c=>c.abort());modal.abort();await Promise.all([...requests,foreground]);assert.equal(pending.every(p=>p.signal.aborted),true);
 const more=Array.from({length:33},()=>new AbortController()),jobs=more.map((c,i)=>verifier.request(key,`x${i}@bbb.com`,c.signal));assert.equal(await jobs[32],'unverified');more.forEach(c=>c.abort());await Promise.all(jobs);
});
test('transport and queue deadlines settle and abort, cache count/bytes remain finite',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const pending:AbortSignal[]=[];
 const verifier=new Nip05Verifier(async(_u,o)=>new Promise(()=>pending.push(o!.signal!)));
 const jobs=Array.from({length:15},(_,i)=>verifier.request(key,`x${i}@bbb.com`,signal()));for(let i=0;i<20;i++)t.mock.timers.tick(NIP05_LIMITS.timeout);await Promise.all(jobs);assert.equal(pending.every(s=>s.aborted),true);
 t.mock.timers.reset();let calls=0;const bounded=new Nip05Verifier(async()=>{calls++;return new Response('{}');});
 for(let i=0;i<270;i++)await bounded.request(key,`a${i}@bbb.com`,signal());assert.equal(bounded.peek(key,'a0@bbb.com'),'unverified');assert.equal(bounded.peek(key,'a269@bbb.com'),'failed');assert.equal(calls,270);
});
test('foreground preemption resumes the background consumer and ignores the aborted attempt',async()=>{
 const pending:{signal:AbortSignal;url:string;resolve:(r:Response)=>void}[]=[];
 const verifier=new Nip05Verifier(async(u,o)=>new Promise(resolve=>pending.push({signal:o!.signal!,url:String(u),resolve})));
 const controls=Array.from({length:3},()=>new AbortController());
 const a=verifier.request(key,'a@bbb.com',controls[0].signal),b=verifier.request(key,'b@bbb.com',controls[1].signal);
 const modal=verifier.request(key,'modal@bbb.com',controls[2].signal,0);assert.equal(pending[0].signal.aborted,true);assert.match(pending[2].url,/name=modal/);
 const same=verifier.request(key,'modal@bbb.com',controls[2].signal,0);assert.equal(pending.length,3,'duplicate foreground must not preempt again');
 pending[0].resolve(new Response(JSON.stringify({names:{a:key}})));await tick();assert.equal(verifier.peek(key,'a@bbb.com'),'unverified');
 pending[2].resolve(new Response(JSON.stringify({names:{modal:key}})));assert.equal(await modal,'success');assert.equal(await same,'success');await tick();assert.equal(pending.length,4);assert.match(pending[3].url,/name=a/);
 pending[3].resolve(new Response('{}'));assert.equal(await a,'failed');controls[1].abort();assert.equal(await b,'unverified');
});

test('address paths are strict single segments, not assets, local hosts or existing routes',()=>{
 for(const path of ['/','/settings','/npub1abc','/note1abc','/around/foo','/relay/example.com','/#tag','/icons/a.png','/index.html','/app.js','/robots.txt','/favicon.ico','/a@127.1','/0x7f000001','/localhost','/x.internal','/x.home.arpa','/x.localdomain','/a@x.local','/x.sslip.io','/alice@user@example.com','/a@foo.com:443','/foo.com/','/foo.com/a','/a%2540foo.com','/a%40foo%2ecom','/a%40foo%40example.com','/x%ZZ.com','/A@foo.com','/@foo.com','/a@foo.com?x'])assert.equal(nip05Route(path),undefined,path);
 assert.equal(nip05Route('/alice%40example.com'),'alice@example.com');
 assert.equal(nip05Route('/alice@example.com'),'alice@example.com');
 assert.equal(nip05Route('/a.b-c_1@Nostr.Example.COM'),'a.b-c_1@nostr.example.com');
 assert.equal(nip05Route('/nostr.example.com'),'_@nostr.example.com');
 assert.equal(nip05Route('/example.com'),nip05Route('/_@EXAMPLE.COM'));
 assert.notEqual(nip05Route('/example.com'),nip05Route('/alice@example.com'));
 assert.equal(canonicalAddress('example.com'),undefined);
});
test('address lookup shares jobs and bounded results with profile verification, retry bypasses cache',async()=>{
 let requests=0;
 const v=new Nip05Verifier(async url=>{
  requests++;assert.equal(url,'https://example.com/.well-known/nostr.json?name=_');
  return mock({names:{_:requests===1?key:other}})(url);
 });
 const [result,match]=await Promise.all([v.resolve(nip05Route('/example.com')!,signal()),v.request(key,'_@EXAMPLE.COM',signal())]);
 assert.deepEqual(result,{status:'found',pubkey:key});assert.equal(match,'success');
 assert.equal(await v.request(other,'_@example.com',signal()),'failed');assert.equal(requests,1);
 assert.deepEqual(await v.resolve('_@example.com',signal(),0,true),{status:'found',pubkey:other});
 assert.equal(v.peek(key,'_@example.com'),'failed');assert.equal(requests,2);
});
test('address transport, missing name, malformed response and cancellation are distinct',async()=>{
 for(const [fetcher,status] of [[mock({},503),'offline'],[mock({names:{}}),'missing'],[mock({names:{alice:key.toUpperCase()}}),'invalid'],[mock({}),'invalid'],[async()=>new Response('{'),'invalid']] as const){
  assert.equal((await new Nip05Verifier(fetcher).resolve('alice@example.com',signal())).status,status);
 }
 const ctrl=new AbortController();ctrl.abort();
 assert.equal((await new Nip05Verifier(mock({})).resolve('alice@example.com',ctrl.signal)).status,'cancelled');
});
