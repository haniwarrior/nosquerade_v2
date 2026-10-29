import {test} from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {createServer} from 'node:http';import {seckeySigner} from '@rx-nostr/crypto';
import {prepareMedia,prepareVideo,MAX_VIDEO_BYTES,MEDIA_ACCEPT} from '../src/upload/media';import {HASH_CHUNK_BYTES,blobHash} from '../src/upload/hash';
import {blossomUploader,IMAGE_UPLOAD_TIMEOUT,VIDEO_UPLOAD_TIMEOUT} from '../src/upload/blossom';import {IMAGE_SERVERS} from '../src/upload/settings';import {bodyTokens} from '../src/post/body';
import {ComposerController} from '../src/compose/controller';import type {AccountState} from '../src/account/controller';import {verifiedEvent} from '../src/nostr/validation';
const signal=()=>new AbortController().signal;
const movie=(name:string,type:string)=>{
 const bytes=type==='video/webm'?Uint8Array.from([0x1a,0x45,0xdf,0xa3,0x87,0x42,0x82,0x84,119,101,98,109]):Uint8Array.from([0,0,0,24,102,116,121,112,...new TextEncoder().encode(type==='video/quicktime'?'qt  ':'isom'),0,0,0,0,105,115,111,109,109,112,52,50]);
 return new File([bytes],name,{type});
};
test('MP4/WebM/MOV MIME, extension and container agree; videos stay byte-identical and never enter image resizing',async()=>{
 let imageCalls=0;for(const [name,type]of [['movie.mp4','video/mp4'],['movie.webm','video/webm'],['movie.MOV','video/quicktime']]){const file=movie(name,type);assert.equal(await prepareMedia(file,1,signal(),async()=>{imageCalls++;throw Error();}),file);assert.ok(MEDIA_ACCEPT.includes(type));}
 assert.equal(imageCalls,0);
 for(const file of [movie('wrong.mov','video/mp4'),movie('wrong.jpg','video/webm'),movie('wrong.mp4','image/jpeg'),new File(['not video'],'wrong.mp4',{type:'video/mp4'}),new File(['x'],'empty.mp4',{type:''})])await assert.rejects(prepareMedia(file,2,signal()));
 const huge={name:'huge.mp4',type:'video/mp4',size:MAX_VIDEO_BYTES+1,slice:()=>{throw Error('must reject before reading');}}as unknown as File;await assert.rejects(prepareVideo(huge,signal()),/200MiB/);
 const exact={...huge,size:MAX_VIDEO_BYTES,slice:()=>movie('file.mp4','video/mp4')}as unknown as File;assert.equal(await prepareVideo(exact,signal()),exact);
});
test('SHA256 reads bounded slices, equals a native digest and cancels before retaining more chunks',async()=>{
 const raw=new Uint8Array(3*HASH_CHUNK_BYTES+17);raw.fill(91);const reads:number[]=[];
 class Sliced extends Blob{override arrayBuffer():Promise<ArrayBuffer>{throw Error('full buffer forbidden');}override slice(start?:number,end?:number,type?:string){const part=super.slice(start,end,type);reads.push(part.size);return part;}}
 assert.equal(await blobHash(new Sliced([raw])),createHash('sha256').update(raw).digest('hex'));assert.equal(reads.length,4);assert.ok(reads.every(n=>n<=HASH_CHUNK_BYTES));
 const c=new AbortController();class Cancelled extends Blob{override slice(start?:number,end?:number){const part=super.slice(start,end),read=part.arrayBuffer.bind(part);part.arrayBuffer=async()=>{const buffer=await read();c.abort();return buffer;};return part;}}
 await assert.rejects(blobHash(new Cancelled([raw]),c.signal),{name:'AbortError'});
});
test('local HTTP receives original video bytes, hash, scoped signed auth and exact MIME for all three servers',async()=>{
 const signer=seckeySigner('7'.repeat(64)),owner=await signer.getPublicKey();let current:File,calls=0,destination:typeof IMAGE_SERVERS[number]=IMAGE_SERVERS[0];
 const server=createServer(async(req,res)=>{calls++;const chunks:Buffer[]=[];for await(const raw of req)chunks.push(Buffer.from(raw));const body=Buffer.concat(chunks),hash=createHash('sha256').update(body).digest('hex');assert.deepEqual(body,Buffer.from(await current.arrayBuffer()));assert.equal(req.headers['content-type'],current.type);assert.equal(req.headers['x-sha-256'],hash);
  const token=String(req.headers.authorization).slice(6),event=JSON.parse(Buffer.from(token,'base64').toString());assert.equal(await verifiedEvent(event),true);assert.equal(event.kind,24242);assert.equal(event.pubkey,owner);assert.ok(event.tags.some((t:string[])=>t[0]==='x'&&t[1]===hash));assert.ok(event.tags.some((t:string[])=>t[0]==='server'&&t[1]===new URL(destination).hostname));
  if(destination===IMAGE_SERVERS[0])assert.ok(!/[+=/]/.test(token));else assert.equal(token,Buffer.from(JSON.stringify(event)).toString('base64'));
  res.setHeader('Content-Type','application/json');res.writeHead(201);res.end(JSON.stringify({url:'https://cdn.example/'+hash,sha256:hash,size:body.length,type:current.type}));
 });await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const local=`http://127.0.0.1:${(server.address()as {port:number}).port}/upload`,upload=blossomUploader((_u,init)=>fetch(local,init),500);
 try{for(const [index,type]of ['video/mp4','video/webm','video/quicktime'].entries()){current=movie('video.'+['mp4','webm','mov'][index],type);destination=IMAGE_SERVERS[index];const result=await upload(current,destination,owner,t=>signer.signEvent(t),signal());assert.equal(result.type,type);assert.equal(result.hash,await blobHash(current));const tokens=bodyTokens({content:result.url,tags:[['imeta','url '+result.url,'m '+result.type,'x '+result.hash]]});assert.equal(tokens[0].type,'url');assert.equal((tokens[0]as {category:string}).category,'video');}
 assert.equal(calls,3);assert.equal(IMAGE_UPLOAD_TIMEOUT,60000);assert.equal(VIDEO_UPLOAD_TIMEOUT,180000);
 const never:typeof fetch=(_u,init)=>new Promise((_resolve,reject)=>init!.signal!.addEventListener('abort',()=>reject(new DOMException('aborted','AbortError')),{once:true}));await assert.rejects(blossomUploader(never,15)(movie('file.mp4','video/mp4'),IMAGE_SERVERS[0],owner,t=>signer.signEvent(t),signal()),/タイムアウト/);
 }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});
test('one mixed queue preserves selection/draft order, skips rejection, never resizes videos or auto-publishes; removed media imeta is absent',async()=>{
 const signer=seckeySigner('8'.repeat(64)),owner=await signer.getPublicKey(),signed:number[]=[],converted:string[]=[],uploads:string[]=[],kept:Blob[]=[];let active=0,peak=0,release!:()=>void;const posted:unknown[]=[];
 const state:AccountState={pubkey:owner,busy:false,source:'manual',relays:[{url:'wss://one.example',read:true,write:true}],follow:{status:'ready',keys:[]},server:{status:'idle'}};
 const uploader=blossomUploader(async(_url,init)=>{active++;peak=Math.max(peak,active);const blob=init!.body as Blob;uploads.push(blob.type);kept.push(blob);try{if(uploads.length===1)await new Promise<void>(r=>{release=r;});if(blob.type==='video/webm')return new Response('denied',{status:403});const hash=await blobHash(blob);return new Response(JSON.stringify({url:'https://cdn.example/'+hash,sha256:hash,size:blob.size,type:blob.type}),{status:201});}finally{active--;}});
 const extension={getPublicKey:async()=>owner,signEvent:async(t:{kind:number;content:string;tags:string[][];created_at:number})=>{signed.push(t.kind);return signer.signEvent(t);}};
 const controller=new ComposerController({getSnapshot:()=>state,subscribe:()=>()=>{}},()=>extension,async event=>{posted.push(event);return {accepted:true,relays:[]};},{prepare:async file=>{converted.push((file as File).name);return file;},upload:uploader});
 const mp4=movie('movie.mp4','video/mp4'),mov=movie('movie.mov','video/quicktime');const files=[new File(['photo1'],'photo.jpg',{type:'image/jpeg'}),mp4,movie('denied.webm','video/webm'),new File(['photo2'],'photo.png',{type:'image/png'}),mov];
 controller.setDraft('old');const job=controller.uploadFiles(files);for(let i=0;i<100&&!release;i++)await new Promise(r=>setTimeout(r,2));assert.ok(release);controller.setDraft('edited\n');await controller.send();assert.equal(posted.length,0);release();await job;
 assert.equal(peak,1);assert.deepEqual(uploads,['image/jpeg','video/mp4','video/webm','image/png','video/quicktime']);assert.deepEqual(converted,['photo.jpg','photo.png']);assert.equal(kept[1],mp4);assert.equal(kept[4],mov);assert.deepEqual(signed,[24242,24242,24242,24242,24242]);assert.equal(posted.length,0);assert.equal(controller.getSnapshot().draft.split('\n').length,5);assert.match(controller.getSnapshot().uploadErrors![0],/denied.webm.*403/);
 const lines=controller.getSnapshot().draft.split('\n'),removed=lines[2];controller.setDraft(lines.filter(v=>v!==removed).join('\n'));await controller.send();const post=posted[0]as {content:string;tags:string[][]};assert.equal(post.tags.filter(t=>t[0]==='imeta').length,3);assert.equal(post.tags.filter(t=>t[0]==='client').length,1);assert.ok(!post.tags.some(t=>t.includes('url '+removed)));assert.ok(post.tags.some(t=>t.includes('m video/quicktime')));controller.dispose();
});
test('imeta classification requires exact valid URL and MIME, never fetches metadata and preserves source content',()=>{
 const url='https://cdn.example/extensionless',content=url+' '+url+'/different https://example.com/site',event={content,tags:[['imeta','url '+url,'m video/mp4']]},before=JSON.stringify(event),tokens=bodyTokens(event).filter(t=>t.type==='url');assert.deepEqual(tokens.map(t=>t.category),['video','web','web']);assert.equal(tokens[0].text.startsWith('🎥'),true);assert.equal(JSON.stringify(event),before);
 for(const tags of [[['imeta','url '+url,'m video/unknown']],[['imeta','url '+url,'m video/mp4'],['imeta','url '+url,'m image/jpeg']],[['imeta','url '+url,'url '+url+'/other','m video/mp4']]])assert.equal((bodyTokens({content:url,tags})[0]as {category:string}).category,'web');
});
