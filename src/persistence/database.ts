import type {TimelineCache} from './data';
export interface TimelineStorage {read(owner:string,signal:AbortSignal):Promise<unknown>;write(value:TimelineCache):Promise<void>;remove(owner:string):Promise<void>;close():void}
/** Best effort, bounded transactions. No localStorage fallback for event payloads. */
export class TimelineDatabase implements TimelineStorage{
 private opening?:Promise<IDBDatabase|undefined>;private ended=false;
 constructor(private factory:()=>IDBFactory|undefined=()=>globalThis.indexedDB,private timeoutMs=500,private name='nosquerade-timeline'){}
 private open(){
  return this.opening??=new Promise<IDBDatabase|undefined>(resolve=>{
   let settled=false;const finish=(db?:IDBDatabase)=>{if(settled){db?.close();return;}settled=true;clearTimeout(timer);resolve(db);};
   const timer=setTimeout(()=>finish(),this.timeoutMs);
   try{const factory=this.factory();if(!factory||this.ended){finish();return;}const request=factory.open(this.name,1);
    request.onupgradeneeded=()=>{const db=request.result;if(!db.objectStoreNames.contains('accounts')){const store=db.createObjectStore('accounts',{keyPath:'owner'});store.createIndex('savedAt','savedAt');}};
    request.onerror=()=>finish();request.onblocked=()=>finish();request.onsuccess=()=>{const db=request.result;if(this.ended){db.close();finish();return;}try{const store=db.transaction('accounts','readonly').objectStore('accounts');if(store.keyPath!=='owner'||!store.indexNames.contains('savedAt')){db.close();finish();return;}}catch{db.close();finish();return;}db.onversionchange=()=>{db.close();this.opening=undefined;};finish(db);};
   }catch{finish();}
  });
 }
 private async transaction<T>(mode:IDBTransactionMode,run:(store:IDBObjectStore,done:(value:T)=>void)=>void,signal?:AbortSignal):Promise<T|undefined>{
  const db=await this.open();if(!db||this.ended||signal?.aborted)return;
  return new Promise(resolve=>{let tx:IDBTransaction|undefined,value:T|undefined,ended=false;const end=()=>{if(ended)return;ended=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);resolve(value);};const cancel=()=>{value=undefined;try{tx?.abort();}catch{/* already closed */}end();};const timer=setTimeout(cancel,this.timeoutMs);
   signal?.addEventListener('abort',cancel,{once:true});
   try{tx=db.transaction('accounts',mode);tx.oncomplete=end;tx.onabort=()=>{value=undefined;end();};tx.onerror=()=>{value=undefined;end();};run(tx.objectStore('accounts'),v=>{value=v;});}catch{end();}
  });
 }
 read=(owner:string,signal:AbortSignal)=>this.transaction<unknown>('readonly',(store,done)=>{const req=store.get(owner);req.onsuccess=()=>done(req.result);},signal);
 write=async(value:TimelineCache)=>{await this.transaction('readwrite',(store)=>{store.put(value);let count=0;const cursor=store.index('savedAt').openKeyCursor(null,'prev');cursor.onsuccess=()=>{const row=cursor.result;if(!row)return;if(++count>3)store.delete(row.primaryKey);row.continue();};});};
 remove=async(owner:string)=>{await this.transaction('readwrite',store=>{store.delete(owner);});};
 close=()=>{this.ended=true;void this.opening?.then(db=>db?.close());};
}
