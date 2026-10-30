/** Public metadata only, independently bounded from account timeline snapshots. */
export interface ProfileStorage {read():Promise<unknown>;write(value:unknown):Promise<void>;close():void}
export class ProfileDatabase implements ProfileStorage{
 private opening?:Promise<IDBDatabase|undefined>;private ended=false;
 constructor(private factory:()=>IDBFactory|undefined=()=>globalThis.indexedDB,private timeout=500,private name='nosquerade-profiles'){}
 private open(){return this.opening??=new Promise<IDBDatabase|undefined>(resolve=>{
  let done=false;const finish=(db?:IDBDatabase)=>{if(done){db?.close();return;}done=true;clearTimeout(timer);resolve(db);};const timer=setTimeout(()=>finish(),this.timeout);
  try{const request=this.factory()?.open(this.name,1);if(!request){finish();return;}request.onupgradeneeded=()=>request.result.createObjectStore('profiles');request.onerror=()=>finish();request.onblocked=()=>finish();request.onsuccess=()=>{const db=request.result;if(this.ended){db.close();finish();return;}db.onversionchange=()=>{db.close();this.opening=undefined;};finish(db);};}catch{finish();}
 });}
 private async run(write:boolean,value?:unknown){const db=await this.open();if(!db||this.ended)return;
  return new Promise<unknown>(resolve=>{let tx:IDBTransaction|undefined,result:unknown,done=false;const end=()=>{if(done)return;done=true;clearTimeout(timer);resolve(result);};const timer=setTimeout(()=>{try{tx?.abort();}catch{}end();},this.timeout);
   try{tx=db.transaction('profiles',write?'readwrite':'readonly');tx.oncomplete=end;tx.onabort=()=>{result=undefined;end();};tx.onerror=()=>{result=undefined;end();};const store=tx.objectStore('profiles');if(write)store.put(value,'cache');else {const req=store.get('cache');req.onsuccess=()=>{result=req.result;};}}catch{end();}
  });
 }
 read=()=>this.run(false);
 write=async(value:unknown)=>{await this.run(true,value);};
 close=()=>{this.ended=true;void this.opening?.then(db=>db?.close());};
}
