import test from 'node:test';
import assert from 'node:assert/strict';
import {Nip11Registry} from 'rx-nostr';
import {parseRelayInfo,RelayProfiles} from '../src/nostr/relayProfile';
const key='79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798';
const url='wss://relay.example.org:8443/abc';
const signal=new AbortController().signal;
test('profile fields are independent and only an administrator pubkey is eligible',()=>{
 const data={name:'Relay',description:'one\ntwo',icon:'https://cdn.example.org/icon.png',pubkey:key};
 assert.deepEqual(parseRelayInfo({...data,banner:'ignored'}),data);
 for(const name of Object.keys(data) as (keyof typeof data)[]){
  assert.equal(parseRelayInfo({[name]:data[name]})[name],data[name]);
 }
 for(const pubkey of [null,{},'wrong','0'.repeat(64),'f'.repeat(64),undefined]){
  assert.equal(parseRelayInfo({pubkey,self:key,contact:key}).pubkey,undefined);
 }
 for(const icon of ['http://a.org/a','https://127.0.0.1/x','https://host.local/x','javascript:alert(1)','https://user:pass@a.org/']){
  assert.equal(parseRelayInfo({icon}).icon,undefined);
 }
 assert.equal(parseRelayInfo({name:'n'.repeat(200)}).name?.length,128);
 assert.equal(parseRelayInfo({description:'d'.repeat(12000)}).description?.length,8192);
 assert.equal(parseRelayInfo({name:1,description:[],icon:false}).description,undefined);
});
test('bounded GET preserves path, shares in-flight work and expires positive results',async()=>{
 let requests=0,now=0;
 const cache=new RelayProfiles(async(input,init)=>{
  requests++;assert.equal(input,'https://relay.example.org:8443/abc');
  assert.equal(new Headers(init?.headers).get('Accept'),'application/nostr+json');
  assert.equal(init?.credentials,'omit');assert.equal(init?.redirect,'error');
  assert.equal(init?.referrerPolicy,'no-referrer');return Response.json({name:'ok'});
 },500,()=>now);
 const cancel=new AbortController();
 const first=cache.load(url,cancel.signal),second=cache.load(url,signal);
 cancel.abort();assert.deepEqual(await first,{});
 assert.equal((await second).name,'ok');
 assert.equal((await cache.load(url,signal)).name,'ok');
 await cache.load('wss://localhost',signal);
 assert.equal(requests,1);now+=300001;await cache.load(url,signal);assert.equal(requests,2);
});
test('registered NIP11 cache is reused and normalized paths cannot borrow another profile',async()=>{
 Nip11Registry.set(url,{name:'existing'});
 try{
  let calls=0;
  const cache=new RelayProfiles(async()=>{calls++;return Response.json({name:'slash'});});
  assert.equal((await cache.load(url,signal)).name,'existing');assert.equal(calls,0);
  assert.equal((await cache.load(url+'/',signal)).name,'slash');assert.equal(calls,1);
 }finally{Nip11Registry.forget(url);}
});
test('CORS, timeout, HTTP errors, invalid and oversized documents fall back silently',async()=>{
 for(const fetcher of [
  async()=>{throw TypeError('CORS');},async()=>new Response('',{status:404}),
  async()=>new Response('{'),async()=>Response.json(null),async()=>Response.json([]),
  async()=>Response.json({name:'bad'},{headers:{'content-length':'65537'}}),
  async()=>Response.json({name:'bad',banner:'x'.repeat(65537)}),
  ()=>new Promise<Response>(()=>{})
 ]){
  const cache=new RelayProfiles(fetcher,50);
  assert.deepEqual(await cache.load(url,signal),{});
 }
});
test('leaving cancels the last consumer and ignores stale responses; cache has 32 slots',async()=>{
 let release!:(response:Response)=>void;
 let aborted=false;
 const cache=new RelayProfiles(async(input,init)=>{
  if(input==='https://relay.example.org:8443/abc'){
   init?.signal?.addEventListener('abort',()=>{aborted=true;});
   return new Promise<Response>(resolve=>{release=resolve;});
  }
  return Response.json({name:'other'});
 });
 const c=new AbortController(),pending=cache.load(url,c.signal);
 await new Promise(r=>setImmediate(r));c.abort();await pending;
 assert.ok(aborted);release(Response.json({name:'stale'}));
 for(let i=0;i<33;i++)await cache.load(url+i,signal);
 assert.equal(cache.peek(url),undefined);assert.equal(cache.peek(url+0),undefined);
 assert.equal(cache.peek(url+32)?.name,'other');
});
