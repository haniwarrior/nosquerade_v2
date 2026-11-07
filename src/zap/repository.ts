import type {ProfileInfoLookup} from '../profile/query';
import type {ProfileReference} from '../post/body';
import {safeZapUrl,zapEndpoint,zapResponse,type ZapResult} from './data';
export const ZAP_LIMITS={active:2,waiting:32,timeout:5000,queueTimeout:20000,responseBytes:65536,cacheCount:256,cacheBytes:262144,successTtl:300000,unsupportedTtl:60000,errorTtl:15000};
export type ZapLookup=((ref:ProfileReference,signal:AbortSignal)=>Promise<ZapResult>) & {subscribe?:(key:string,fn:()=>void)=>()=>void};
interface Job {key:string;endpoint:string;controller:AbortController;users:Set<symbol>;timer:ReturnType<typeof setTimeout>;done:boolean;resolve:(r:ZapResult)=>void;promise:Promise<ZapResult>}
/** The only HTTP operation in stage 2 is the initial payRequest GET, never its callback. */
export async function fetchZap(endpoint:string,signal:AbortSignal,fetcher:typeof fetch=fetch):Promise<ZapResult>{
 if(!safeZapUrl(endpoint))return {state:'unsupported'};
 const info=zapResponse(await readZapJson(endpoint,signal,fetcher),endpoint);return info?{state:'supported',info,expiresAt:0}:{state:'unsupported'};
}
export async function readZapJson(endpoint:string,signal:AbortSignal,fetcher:typeof fetch=fetch):Promise<unknown>{
 const response=await fetcher(endpoint,{signal,redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'});
 if(!response.ok||response.redirected||!/^application\/(?:json|[a-z0-9.+-]+\+json)(?:;|$)/i.test(response.headers.get('content-type')??''))throw Error('invalid response');
 const length=response.headers.get('content-length');if(length&&(!/^\d+$/.test(length)||Number(length)>ZAP_LIMITS.responseBytes)){await response.body?.cancel();throw Error('response too large');}
 const reader=response.body?.getReader();if(!reader)throw Error('empty');let text='',bytes=0;const decoder=new TextDecoder('utf-8',{fatal:true});try{while(true){signal.throwIfAborted();const row=await reader.read();if(row.done)break;bytes+=row.value.byteLength;if(bytes>ZAP_LIMITS.responseBytes){await reader.cancel();throw Error('response too large');}text+=decoder.decode(row.value,{stream:true});}text+=decoder.decode();}finally{reader.releaseLock();}
 signal.throwIfAborted();return JSON.parse(text) as unknown;
}
export class ZapRepository{
 private cache=new Map<string,{result:ZapResult;expires:number;bytes:number}>();private bytes=0;private jobs=new Map<string,Job>();private waiting:Job[]=[];private active=new Set<Job>();private root=new AbortController();private ended=false;private clearing=false;private listeners=new Set<()=>void>();
 constructor(private profiles:ProfileInfoLookup,private fetcher:typeof fetch=(...args)=>fetch(...args),private now=()=>Date.now()){}
 lookup:ZapLookup=Object.assign(async(ref:ProfileReference,signal:AbortSignal):Promise<ZapResult>=>{
  if(this.ended||signal.aborted)return {state:'unknown'};const context=this.root,deadline=new AbortController(),timer=setTimeout(()=>deadline.abort(),ZAP_LIMITS.queueTimeout),combined=AbortSignal.any([signal,context.signal,deadline.signal]);
  try{const info=await this.profiles(ref,combined,{priority:2});if(combined.aborted)return {state:deadline.signal.aborted?'error':'unknown'};if(!info)return {state:'unknown'};const endpoint=zapEndpoint(info);if(!endpoint)return {state:'unsupported'};return await this.request(ref.pubkey,endpoint,combined);}catch{return {state:signal.aborted||context.signal.aborted?'unknown':'error'};}finally{clearTimeout(timer);}
 },{subscribe:(key:string,fn:()=>void)=>{this.listeners.add(fn);const off=this.profiles.subscribe?.(key,fn);return ()=>{off?.();this.listeners.delete(fn);};}});
 /** Explicit payment confirmation bypasses cached HTTP results, retaining the same bounded queue. */
 confirm=async(owner:string,endpoint:string,signal:AbortSignal):Promise<ZapResult>=>{
  if(this.ended)return {state:'unknown'};const combined=AbortSignal.any([signal,this.root.signal]);combined.throwIfAborted();
  const key=owner+'|'+endpoint,existing=this.jobs.get(key);
  if(existing)await new Promise<void>((resolve,reject)=>{const abort=()=>{combined.removeEventListener('abort',abort);reject(combined.reason);};combined.addEventListener('abort',abort,{once:true});existing.promise.then(()=>{combined.removeEventListener('abort',abort);resolve();});if(combined.aborted)abort();});
  combined.throwIfAborted();const old=this.cache.get(key);if(old){this.bytes-=old.bytes;this.cache.delete(key);}return this.request(owner,endpoint,combined);
 };

 private request(owner:string,endpoint:string,signal:AbortSignal):Promise<ZapResult>{
  const key=owner+'|'+endpoint,cached=this.cache.get(key);if(cached&&cached.expires>this.now()){this.cache.delete(key);this.cache.set(key,cached);return Promise.resolve(structuredClone(cached.result));}
  let job=this.jobs.get(key);if(!job){if(this.waiting.length>=ZAP_LIMITS.waiting)return Promise.resolve({state:'unknown'});let resolve!:(v:ZapResult)=>void;const promise=new Promise<ZapResult>(r=>resolve=r);job={key,endpoint,controller:new AbortController(),users:new Set(),done:false,promise,resolve,timer:setTimeout(()=>{if(job)this.finish(job,{state:'error'});},ZAP_LIMITS.queueTimeout)};this.jobs.set(key,job);this.waiting.push(job);}
  const current=job,token=Symbol();current.users.add(token);const result=new Promise<ZapResult>(resolve=>{let done=false;const finish=(value:ZapResult)=>{if(done)return;done=true;signal.removeEventListener('abort',cancel);current.users.delete(token);if(!current.users.size&&!current.done)this.finish(current,{state:'unknown'});resolve(value);};const cancel=()=>finish({state:'unknown'});signal.addEventListener('abort',cancel,{once:true});current.promise.then(value=>finish(signal.aborted?{state:'unknown'}:structuredClone(value)));if(signal.aborted)cancel();});this.drain();return result;
 }
 private drain(){if(this.ended||this.clearing)return;while(this.active.size<ZAP_LIMITS.active&&this.waiting.length){const job=this.waiting.shift()!;if(job.done)continue;this.active.add(job);clearTimeout(job.timer);job.timer=setTimeout(()=>this.finish(job,{state:'error'}),ZAP_LIMITS.timeout);void fetchZap(job.endpoint,job.controller.signal,this.fetcher).then(value=>this.finish(job,value),()=>this.finish(job,{state:'error'}));}}
 private finish(job:Job,result:ZapResult){if(job.done)return;job.done=true;clearTimeout(job.timer);job.controller.abort();this.jobs.delete(job.key);this.active.delete(job);this.waiting=this.waiting.filter(j=>j!==job);
  if(result.state==='supported'||result.state==='unsupported'||result.state==='error'){const expires=this.now()+(result.state==='supported'?ZAP_LIMITS.successTtl:result.state==='unsupported'?ZAP_LIMITS.unsupportedTtl:ZAP_LIMITS.errorTtl);if(result.state==='supported')result={...result,expiresAt:expires};const old=this.cache.get(job.key);if(old)this.bytes-=old.bytes;const bytes=new TextEncoder().encode(JSON.stringify([job.key,result])).length+128;this.cache.delete(job.key);this.cache.set(job.key,{result:structuredClone(result),expires,bytes});this.bytes+=bytes;while(this.cache.size>ZAP_LIMITS.cacheCount||this.bytes>ZAP_LIMITS.cacheBytes){const key=this.cache.keys().next().value!;this.bytes-=this.cache.get(key)!.bytes;this.cache.delete(key);}}
  job.resolve(result);this.drain();
 }
 clear=()=>{this.clearing=true;this.root.abort();this.root=new AbortController();this.waiting=[];for(const job of [...this.jobs.values()])this.finish(job,{state:'unknown'});this.cache.clear();this.bytes=0;this.clearing=false;this.listeners.forEach(fn=>fn());};
 dispose=()=>{this.ended=true;this.clear();this.listeners.clear();};
}
