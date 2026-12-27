import {Nip11Registry} from 'rx-nostr';
import {publicRelay} from './relayRoute';
import {safeEmojiUrl} from '../post/body';
import {validPublicKey} from '../profile/nip05';
import {boundedBytes} from '../communication/boundedBytes';

export type RelayInfo={name?:string;description?:string;icon?:string;pubkey?:string};
const maxBytes=65536;
function field(value:unknown,max:number,multiline=false){
 if(typeof value!=='string'||value.length>max*2||!value.trim()||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(value)||
    !multiline&&/[\r\n\t]/.test(value))return;
 const text=Array.from(value.trim());
 return text.length<=max?text.join(''):text.slice(0,max-1).join('')+'…';
}
export function parseRelayInfo(raw:unknown):RelayInfo{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return {};
 const {name,description,icon,pubkey}=raw as Record<string,unknown>;
 const image=safeEmojiUrl(icon);
 return {
  name:field(name,128),description:field(description,8192,true),
  icon:image&&publicRelay('wss:'+image.slice(6))?image:undefined,
  pubkey:typeof pubkey==='string'&&validPublicKey(pubkey)?pubkey:undefined
 };
}
const options:RequestInit={credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',mode:'cors'};
async function read(url:string,signal:AbortSignal,fetcher:typeof fetch){
 // The registry coalesces registered relays' in-flight reads, but normalizes
 // trailing slashes and escaped paths. Never reuse a different endpoint.
 if(!url.endsWith('/')&&!url.includes('%')){
  const cached=await Nip11Registry.getValue(url,info=>info===Nip11Registry.getDefault()?undefined:info,{skipFetch:true});
  signal.throwIfAborted();
  if(cached&&Object.keys(cached).length)return parseRelayInfo(cached);
 }
 const response=await fetcher('https:'+url.slice(4),{...options,signal,cache:'no-store',headers:{Accept:'application/nostr+json'}});
 const bytes=await boundedBytes(response,maxBytes);
 return parseRelayInfo(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
}
type Job={controller:AbortController;result:Promise<RelayInfo>;users:number};
export class RelayProfiles{
 private cache=new Map<string,{value:RelayInfo;until:number}>();
 private jobs=new Map<string,Job>();
 constructor(private fetcher:typeof fetch=fetch,private timeout=5000,private clock=Date.now){}
 peek(url:string){
  const hit=this.cache.get(url);
  if(hit&&hit.until>this.clock())return hit.value;
  this.cache.delete(url);
 }
 load(raw:string,signal:AbortSignal):Promise<RelayInfo>{
  const url=publicRelay(raw);
  if(!url||signal.aborted)return Promise.resolve({});
  const hit=this.peek(url);
  if(hit)return Promise.resolve(hit);
  let job=this.jobs.get(url);
  if(!job){
   const controller=new AbortController();
   const timer=setTimeout(()=>controller.abort(),this.timeout);
   const cancelled=new Promise<RelayInfo>(resolve=>controller.signal.addEventListener('abort',()=>resolve({}),{once:true}));
   const result=Promise.race([read(url,controller.signal,this.fetcher),cancelled]).catch(()=>({})).then(value=>{
    clearTimeout(timer);
    if(this.jobs.get(url)?.controller===controller){
     this.jobs.delete(url);
     const ttl=Object.values(value).some(Boolean)?300000:30000;
     this.cache.set(url,{value,until:this.clock()+ttl});
     while(this.cache.size>32)this.cache.delete(this.cache.keys().next().value!);
    }
    return value;
   });
   job={controller,result,users:0};this.jobs.set(url,job);
  }
  const current=job;
  current.users++;
  return new Promise(resolve=>{
   const abort=()=>{
    resolve({});
    if(!--current.users&&this.jobs.get(url)===current){
     this.jobs.delete(url);current.controller.abort();
    }
   };
   signal.addEventListener('abort',abort,{once:true});
   current.result.then(value=>{signal.removeEventListener('abort',abort);resolve(value);});
  });
 }
}
export const relayProfiles=new RelayProfiles();
