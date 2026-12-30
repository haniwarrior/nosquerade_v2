import {boundedBytes} from '../communication/boundedBytes';
import {publicRelay} from '../nostr/relayRoute';
export type Nip05State='unverified'|'pending'|'success'|'failed';
export const NIP05_LIMITS={timeout:5000,queueTimeout:20000,maxBytes:65536,maxWaiting:30,maxCount:256,maxCacheBytes:262144,successTtl:300000,failureTtl:60000};
export const nip05Label=(raw:string)=>raw.startsWith('_@')?raw.slice(2):raw;
export function nip05Target(raw:string){
 if(raw.length>512)return;
 const match=/^([a-z0-9_.-]+)@([a-zA-Z0-9.-]+)$/.exec(raw);if(!match)return;
 const [,name,domain]=match;
 if(!publicRelay(`wss://${domain}`)||domain.endsWith('.'))return;
 return {name,url:`https://${domain.toLowerCase()}/.well-known/nostr.json?name=${encodeURIComponent(name)}`};
}
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
/** Bounded browser fetch: no proxy, credentials, redirects, or unbounded body reads. */
export async function verifyNip05(pubkey:string,raw:string,signal:AbortSignal,fetcher:typeof fetch=fetch):Promise<boolean>{
 if(!validPublicKey(pubkey)||!nip05Target(raw))return false;
 const result=await readAddress(raw,signal,fetcher);
 return result.status==='found'&&result.pubkey===pubkey;
}
export function canonicalAddress(raw:string){
 const target=nip05Target(raw);
 if(target)return target.name+'@'+new URL(target.url).hostname;
}
export function nip05Route(path:string){
 // Workers Static Assets encodes the separator in direct navigations.
 if(path.length>515)return;
 path=path.replace('%40','@');
 if(!/^\/[a-zA-Z0-9_.@-]+$/.test(path))return;
 const raw=path.slice(1);
 if(!raw.includes('@')&&/\.(?:html?|js|mjs|css|map|json|webmanifest|ico|png|jpe?g|svg|webp|gif|txt|xml|woff2?|wasm|pdf)$/i.test(raw))return;
 return canonicalAddress(raw.includes('@')?raw:'_@'+raw);
}
type Resolution={status:'found';pubkey:string}|{status:'missing'|'invalid'|'offline'|'cancelled'};
async function readAddress(raw:string,signal:AbortSignal,fetcher:typeof fetch):Promise<Resolution>{
 const target=nip05Target(raw)!;
 const response=await fetcher(target.url,{signal,redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',mode:'cors',cache:'no-store'});
 const bytes=await boundedBytes(response,NIP05_LIMITS.maxBytes);
 let json:unknown;
 try{json=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new SyntaxError('Invalid NIP-05 document');}
 if(!object(json)||!object(json.names))return {status:'invalid'};
 if(!Object.hasOwn(json.names,target.name))return {status:'missing'};
 const pubkey=json.names[target.name];
 return typeof pubkey==='string'&&validPublicKey(pubkey)?{status:'found',pubkey}:{status:'invalid'};
}
// Validate an x-only secp256k1 coordinate, including that it lifts to the curve.
export function validPublicKey(key:string){
 if(!/^[0-9a-f]{64}$/.test(key))return false;
 const p=2n**256n-2n**32n-977n,x=BigInt('0x'+key);if(x>=p)return false;
 const y2=(x*x%p*x+7n)%p;let base=y2,exp=(p-1n)/2n,result=1n;
 while(exp){if(exp&1n)result=result*base%p;base=base*base%p;exp>>=1n;}return result===1n;
}
interface Job{key:string;users:Map<symbol,number>;controller:AbortController;resolve:(s:Resolution)=>void;promise:Promise<Resolution>;timer:ReturnType<typeof setTimeout>;attempt:number;done:boolean}
const rank=(j:Job)=>Math.min(...j.users.values());
export class Nip05Verifier{
 private cache=new Map<string,{state:Resolution;at:number;bytes:number}>();private cacheBytes=0;private jobs=new Map<string,Job>();private active=new Set<Job>();private waiting:Job[]=[];
 constructor(private fetcher:typeof fetch=fetch,private now=Date.now){}
 private cached(key:string){
  const entry=this.cache.get(key);if(!entry)return;
  if(this.now()-entry.at<(entry.state.status==='found'?NIP05_LIMITS.successTtl:NIP05_LIMITS.failureTtl))return entry.state;
  this.cacheBytes-=entry.bytes;this.cache.delete(key);
 }
 private compare(pubkey:string,result?:Resolution):Nip05State{
  if(!result||result.status==='cancelled')return 'unverified';
  return result.status==='found'&&result.pubkey===pubkey?'success':'failed';
 }
 peek(pubkey:string,raw:string):Nip05State{
  const key=canonicalAddress(raw);
  return this.compare(pubkey,key?this.cached(key):undefined);
 }
 async request(pubkey:string,raw:string,signal:AbortSignal,priority=1):Promise<Nip05State>{
  if(!validPublicKey(pubkey))return 'failed';
  return this.compare(pubkey,await this.resolve(raw,signal,priority));
 }
 async resolve(raw:string,signal:AbortSignal,priority=0,retry=false):Promise<Resolution>{
  if(signal.aborted)return {status:'cancelled'};
  const key=canonicalAddress(raw);if(!key)return {status:'invalid'};
  const cached=this.cached(key);if(cached&&!retry)return cached;
  let job=this.jobs.get(key);
  if(!job){
   if(this.waiting.length>=NIP05_LIMITS.maxWaiting){const worst=[...this.waiting].sort((a,b)=>rank(b)-rank(a))[0];if(rank(worst)<=priority)return {status:'cancelled'};this.finish(worst,{status:'cancelled'});}
   let resolve!:(s:Resolution)=>void;const promise=new Promise<Resolution>(r=>{resolve=r;});
   job={key,users:new Map(),controller:new AbortController(),resolve,promise,timer:setTimeout(()=>{if(job)this.finish(job,{status:'offline'});},NIP05_LIMITS.queueTimeout),attempt:0,done:false};this.jobs.set(key,job);this.waiting.push(job);
  }
  const current=job,token=Symbol();current.users.set(token,priority);
  const result=new Promise<Resolution>(resolve=>{
   const cancel=()=>{signal.removeEventListener('abort',cancel);current.users.delete(token);if(!current.users.size)this.finish(current,{status:'cancelled'});resolve({status:'cancelled'});};
   signal.addEventListener('abort',cancel,{once:true});current.promise.then(state=>{signal.removeEventListener('abort',cancel);current.users.delete(token);resolve(signal.aborted?{status:'cancelled'}:state);});
  });
  if(priority===0&&!this.active.has(current)&&this.active.size===2){const lower=[...this.active].find(j=>j!==current&&rank(j)>priority);if(lower)this.pause(lower);}
  this.drain();return result;
 }
 private pause(job:Job){
  clearTimeout(job.timer);job.attempt++;job.controller.abort();job.controller=new AbortController();this.active.delete(job);this.waiting.push(job);
  job.timer=setTimeout(()=>this.finish(job,{status:'offline'}),NIP05_LIMITS.queueTimeout);
 }
 private finish(job:Job,state:Resolution){
  if(job.done)return;job.done=true;clearTimeout(job.timer);job.controller.abort();this.jobs.delete(job.key);this.active.delete(job);this.waiting=this.waiting.filter(j=>j!==job);
  if(state.status!=='cancelled'){const old=this.cache.get(job.key);if(old)this.cacheBytes-=old.bytes;this.cache.delete(job.key);const bytes=new TextEncoder().encode(job.key).length+128;this.cache.set(job.key,{state,at:this.now(),bytes});this.cacheBytes+=bytes;while(this.cache.size>NIP05_LIMITS.maxCount||this.cacheBytes>NIP05_LIMITS.maxCacheBytes){const key=this.cache.keys().next().value!;this.cacheBytes-=this.cache.get(key)!.bytes;this.cache.delete(key);}}
  job.resolve(state);this.drain();
 }
 private drain(){
  while(this.active.size<2&&this.waiting.length){this.waiting.sort((a,b)=>rank(a)-rank(b));const job=this.waiting.shift()!;if(job.done)continue;this.active.add(job);const attempt=++job.attempt;clearTimeout(job.timer);job.timer=setTimeout(()=>this.finish(job,{status:'offline'}),NIP05_LIMITS.timeout);
   void readAddress(job.key,job.controller.signal,this.fetcher).then(result=>{
    if(attempt===job.attempt)this.finish(job,result);
   },error=>{
    const invalid=error instanceof SyntaxError||['size','body'].includes(error?.message);
    if(attempt===job.attempt)this.finish(job,{status:invalid?'invalid':'offline'});
   });
  }
 }
}
export const nip05Verifier=new Nip05Verifier((...args)=>fetch(...args));
