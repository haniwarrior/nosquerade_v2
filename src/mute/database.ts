import {MUTE_LIMITS,readDecryptedMuteCache,type DecryptedMuteCache} from './data';
import type {Note} from '../timeline/store';
export interface MuteCache {version:1;owner:string;event:Note;savedAt:number;decrypted?:DecryptedMuteCache}
export interface MuteStorage {read(owner:string,signal:AbortSignal):Promise<unknown>;write(cache:MuteCache):Promise<void>;close():void}
/** Independent bounded IDB: one signed original and optional bounded, account-bound plaintext cache. */
export class MuteDatabase implements MuteStorage{
 private opening?:Promise<IDBDatabase>;private ended=false;
 constructor(private factory:()=>IDBFactory|undefined=()=>globalThis.indexedDB,private name='nosquerade-mutes',private timeoutMs=500,private kind=10000){}
 private open(){return this.opening??=new Promise<IDBDatabase>((resolve,reject)=>{
  let done=false;const timer=setTimeout(()=>finish(undefined,Error('mute storage timeout')),this.timeoutMs);
  const finish=(db?:IDBDatabase,error?:Error)=>{if(done){db?.close();return;}done=true;clearTimeout(timer);if(db&&!this.ended)resolve(db);else{db?.close();reject(error??Error('mute storage unavailable'));}};
  try{const f=this.factory();if(!f||this.ended){finish();return;}const req=f.open(this.name,1);
   req.onupgradeneeded=()=>{const s=req.result.createObjectStore('accounts',{keyPath:'owner'});s.createIndex('savedAt','savedAt');};
   req.onerror=()=>finish();req.onblocked=()=>finish();req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();this.opening=undefined;};finish(db);};
  }catch{finish();}
 }).catch(error=>{this.opening=undefined;throw error;});}
 private async transaction<T>(mode:IDBTransactionMode,run:(store:IDBObjectStore,set:(value:T)=>void)=>void,signal?:AbortSignal):Promise<T>{
  const db=await this.open();signal?.throwIfAborted();if(this.ended)throw Error('mute storage closed');
  return new Promise((resolve,reject)=>{let value:T,done=false;const tx=db.transaction('accounts',mode),finish=(error?:unknown)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);error?reject(error):resolve(value);},cancel=()=>{try{tx.abort();}catch{}finish(new DOMException('Aborted','AbortError'));},timer=setTimeout(cancel,this.timeoutMs);
   signal?.addEventListener('abort',cancel,{once:true});tx.oncomplete=()=>finish();tx.onerror=()=>finish(Error('mute storage failure'));tx.onabort=()=>finish(Error('mute storage aborted'));try{run(tx.objectStore('accounts'),v=>{value=v;});}catch(e){try{tx.abort();}catch{}finish(e);}
  });
 }
 read=(owner:string,signal:AbortSignal)=>this.transaction<unknown>('readonly',(store,set)=>{const r=store.get(owner);r.onsuccess=()=>set(r.result);},signal);
 write=async(cache:MuteCache)=>{
  if(cache.version!==1||cache.owner!==cache.event?.pubkey||!Number.isFinite(cache.savedAt))throw Error('mute storage invalid');
  if(new TextEncoder().encode(JSON.stringify(cache.event)).length>MUTE_LIMITS.bytes||cache.event.tags.length>MUTE_LIMITS.tags||new TextEncoder().encode(JSON.stringify({...cache,decrypted:undefined})).length>MUTE_LIMITS.bytes+1024)throw Error('mute storage bounds');
  if(cache.decrypted!==undefined)readDecryptedMuteCache(cache.decrypted,cache.event,this.kind);
  if(new TextEncoder().encode(JSON.stringify(cache)).length>2*MUTE_LIMITS.bytes+2048)throw Error('mute storage bounds');
  await this.transaction<void>('readwrite',store=>{store.put(cache);let count=0;const r=store.index('savedAt').openKeyCursor(null,'prev');r.onsuccess=()=>{const c=r.result;if(!c)return;if(++count>MUTE_LIMITS.accounts)store.delete(c.primaryKey);c.continue();};});
 };
 close=()=>{this.ended=true;void this.opening?.then(db=>db.close(),()=>{});};
}
