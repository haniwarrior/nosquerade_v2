import {safeRelayHint} from '../nostr/relayHint';
export type Nip05State='unverified'|'pending'|'success'|'failed';
export const NIP05_LIMITS={timeout:5000,queueTimeout:20000,maxBytes:65536,maxWaiting:30,maxCount:256,maxCacheBytes:262144,successTtl:300000,failureTtl:60000};
export const nip05Label=(raw:string)=>raw.startsWith('_@')?raw.slice(2):raw;
export function nip05Target(raw:string){
 if(raw.length>512)return;
 const match=/^([a-z0-9_.-]+)@([a-zA-Z0-9.-]+)$/.exec(raw);if(!match)return;
 const [,name,domain]=match;
 if(!safeRelayHint(`wss://${domain}`)||domain.endsWith('.'))return;
 return {name,url:`https://${domain}/.well-known/nostr.json?name=${encodeURIComponent(name)}`};
}
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
/** Bounded browser fetch: no proxy, credentials, redirects, or unbounded body reads. */
export async function verifyNip05(pubkey:string,raw:string,signal:AbortSignal,fetcher:typeof fetch=fetch):Promise<boolean>{
 const target=nip05Target(raw);if(!target||!validPublicKey(pubkey))return false;
 const response=await fetcher(target.url,{signal,redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',mode:'cors',cache:'no-store'});
 if(!response.ok||response.redirected)throw Error('HTTP');
 const length=response.headers.get('content-length');if(length&&(!/^\d+$/.test(length)||Number(length)>NIP05_LIMITS.maxBytes)){await response.body?.cancel();throw Error('size');}
 if(!response.body)throw Error('body');const reader=response.body.getReader();let size=0;const chunks:Uint8Array[]=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>NIP05_LIMITS.maxBytes)throw Error('size');chunks.push(value);}}catch(e){await reader.cancel().catch(()=>{});throw e;}finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 const json:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 if(!object(json)||!object(json.names)||!Object.hasOwn(json.names,target.name))return false;
 const key=json.names[target.name];return typeof key==='string'&&validPublicKey(key)&&key===pubkey;
}
// Validate an x-only secp256k1 coordinate, including that it lifts to the curve.
export function validPublicKey(key:string){
 if(!/^[0-9a-f]{64}$/.test(key))return false;
 const p=2n**256n-2n**32n-977n,x=BigInt('0x'+key);if(x>=p)return false;
 const y2=(x*x%p*x+7n)%p;let base=y2,exp=(p-1n)/2n,result=1n;
 while(exp){if(exp&1n)result=result*base%p;base=base*base%p;exp>>=1n;}return result===1n;
}
interface Job{key:string;pubkey:string;raw:string;users:Map<symbol,number>;controller:AbortController;resolve:(s:Nip05State)=>void;promise:Promise<Nip05State>;timer:ReturnType<typeof setTimeout>;attempt:number;done:boolean}
const rank=(j:Job)=>Math.min(...j.users.values());
export class Nip05Verifier{
 private cache=new Map<string,{state:Nip05State;at:number;bytes:number}>();private cacheBytes=0;private jobs=new Map<string,Job>();private active=new Set<Job>();private waiting:Job[]=[];
 constructor(private fetcher:typeof fetch=fetch,private now=Date.now){}
 private key(pubkey:string,raw:string){return JSON.stringify([pubkey,raw]);}
 peek(pubkey:string,raw:string):Nip05State{
  const key=this.key(pubkey,raw),entry=this.cache.get(key);if(!entry)return 'unverified';
  if(this.now()-entry.at>=(entry.state==='success'?NIP05_LIMITS.successTtl:NIP05_LIMITS.failureTtl)){this.cacheBytes-=entry.bytes;this.cache.delete(key);return 'unverified';}return entry.state;
 }
 request(pubkey:string,raw:string,signal:AbortSignal,priority=1):Promise<Nip05State>{
  if(signal.aborted)return Promise.resolve('unverified');const cached=this.peek(pubkey,raw);if(cached!=='unverified')return Promise.resolve(cached);
  if(raw.length>512||!nip05Target(raw)||!validPublicKey(pubkey))return Promise.resolve('failed');
  const key=this.key(pubkey,raw);let job=this.jobs.get(key);
  if(!job){
   if(this.waiting.length>=NIP05_LIMITS.maxWaiting){const worst=[...this.waiting].sort((a,b)=>rank(b)-rank(a))[0];if(rank(worst)<=priority)return Promise.resolve('unverified');this.finish(worst,'unverified');}
   let resolve!:(s:Nip05State)=>void;const promise=new Promise<Nip05State>(r=>{resolve=r;});
   job={key,pubkey,raw,users:new Map(),controller:new AbortController(),resolve,promise,timer:setTimeout(()=>{if(job)this.finish(job,'failed');},NIP05_LIMITS.queueTimeout),attempt:0,done:false};this.jobs.set(key,job);this.waiting.push(job);
  }
  const current=job,token=Symbol();current.users.set(token,priority);
  const result=new Promise<Nip05State>(resolve=>{
   const cancel=()=>{signal.removeEventListener('abort',cancel);current.users.delete(token);if(!current.users.size)this.finish(current,'unverified');resolve('unverified');};
   signal.addEventListener('abort',cancel,{once:true});current.promise.then(state=>{signal.removeEventListener('abort',cancel);current.users.delete(token);resolve(signal.aborted?'unverified':state);});
  });
  if(priority===0&&!this.active.has(current)&&this.active.size===2){const lower=[...this.active].find(j=>j!==current&&rank(j)>priority);if(lower)this.pause(lower);}
  this.drain();return result;
 }
 private pause(job:Job){
  clearTimeout(job.timer);job.attempt++;job.controller.abort();job.controller=new AbortController();this.active.delete(job);this.waiting.push(job);
  job.timer=setTimeout(()=>this.finish(job,'failed'),NIP05_LIMITS.queueTimeout);
 }
 private finish(job:Job,state:Nip05State){
  if(job.done)return;job.done=true;clearTimeout(job.timer);job.controller.abort();this.jobs.delete(job.key);this.active.delete(job);this.waiting=this.waiting.filter(j=>j!==job);
  if(state==='success'||state==='failed'){const old=this.cache.get(job.key);if(old)this.cacheBytes-=old.bytes;this.cache.delete(job.key);const bytes=new TextEncoder().encode(job.key).length+128;this.cache.set(job.key,{state,at:this.now(),bytes});this.cacheBytes+=bytes;while(this.cache.size>NIP05_LIMITS.maxCount||this.cacheBytes>NIP05_LIMITS.maxCacheBytes){const key=this.cache.keys().next().value!;this.cacheBytes-=this.cache.get(key)!.bytes;this.cache.delete(key);}}
  job.resolve(state);this.drain();
 }
 private drain(){
  while(this.active.size<2&&this.waiting.length){this.waiting.sort((a,b)=>rank(a)-rank(b));const job=this.waiting.shift()!;if(job.done)continue;this.active.add(job);const attempt=++job.attempt;clearTimeout(job.timer);job.timer=setTimeout(()=>this.finish(job,'failed'),NIP05_LIMITS.timeout);
   void verifyNip05(job.pubkey,job.raw,job.controller.signal,this.fetcher).then(ok=>{if(attempt===job.attempt)this.finish(job,ok?'success':'failed');},()=>{if(attempt===job.attempt)this.finish(job,'failed');});
  }
 }
}
export const nip05Verifier=new Nip05Verifier((...args)=>fetch(...args));
