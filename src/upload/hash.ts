import {sha256} from '@noble/hashes/sha2.js';
export const HASH_CHUNK_BYTES=1024*1024;
/** Read one 1MiB slice at a time; never materialize/copy a full 200MiB movie. */
export async function blobHash(blob:Blob,signal?:AbortSignal):Promise<string>{
 const hash=sha256.create();
 try{
  signal?.throwIfAborted();
  for(let offset=0;offset<blob.size;offset+=HASH_CHUNK_BYTES){
   signal?.throwIfAborted();const buffer=await blob.slice(offset,offset+HASH_CHUNK_BYTES).arrayBuffer();signal?.throwIfAborted();hash.update(new Uint8Array(buffer));
   // Yield to input/abort between chunks, without keeping old chunk buffers.
   if(offset+HASH_CHUNK_BYTES<blob.size)await new Promise<void>(resolve=>setTimeout(resolve,0));
  }
  signal?.throwIfAborted();return Array.from(hash.digest(),b=>b.toString(16).padStart(2,'0')).join('');
 }finally{hash.destroy();}
}
