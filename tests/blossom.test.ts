import {test} from 'node:test';import assert from 'node:assert/strict';
import {createServer} from 'node:http';import {seckeySigner} from '@rx-nostr/crypto';
import {blossomUploader,blobHash,authorization,validateUpload} from '../src/upload/blossom';
import {IMAGE_SERVERS,DEFAULT_IMAGES,imageSize,appendImageUrl,imageSettings} from '../src/upload/settings';
import {verifiedEvent} from '../src/nostr/validation';import {Preferences} from '../src/account/preferences';
import {bodyTokens} from '../src/post/body';
const signal=()=>new AbortController().signal;
test('image defaults, four dimensions, no enlargement, invalid values and account-keyed persistence',()=>{
 assert.deepEqual(imageSettings(null),DEFAULT_IMAGES);assert.deepEqual(imageSettings({server:'https://evil.example',quality:2.5}),DEFAULT_IMAGES);
 for(const [quality,edge]of [[1,960],[2,1920],[3,2560],[4,4000]]as const){assert.deepEqual(imageSize(4000,2000,quality),{width:edge,height:edge/2});assert.deepEqual(imageSize(2000,4000,quality),{width:edge/2,height:edge});assert.deepEqual(imageSize(40,20,quality),{width:40,height:20});}
 assert.throws(()=>imageSize(100000,100000,1));const values=new Map<string,string>(),prefs=new Preferences({getItem:k=>values.get(k)??null,setItem:(k,v)=>{values.set(k,v);},removeItem:k=>{values.delete(k);}}),a='a'.repeat(64),b='b'.repeat(64);
 prefs.saveImages(a,{server:IMAGE_SERVERS[2],quality:4});assert.equal(prefs.images(a).quality,4);assert.deepEqual(prefs.images(b),DEFAULT_IMAGES);values.set('nosquerade:images:'+a,'invalid');assert.deepEqual(prefs.images(a),DEFAULT_IMAGES);
 for(const [current,expected]of [['','url'],['text','text\nurl'],['text\n','text\nurl'],['text\n\n','text\n\nurl']])assert.equal(appendImageUrl(current,'url'),expected);
});
test('local HTTP: all three encodings, verified hash/auth/body, HTTP errors, invalid response, timeout and cancel; no fallback',async()=>{
 const signer=seckeySigner('5'.repeat(64)),owner=await signer.getPublicKey(),blob=new Blob(['test-image-bytes'],{type:'image/png'}),hash=await blobHash(blob);let mode='ok',calls=0;const destinations:string[]=[];
 const server=createServer(async(req,res)=>{
  calls++;const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));const bytes=Buffer.concat(chunks);assert.equal(await blobHash(new Blob([bytes])),hash);assert.equal(req.headers['x-sha-256'],hash);
  const token=String(req.headers.authorization).slice(6),event=JSON.parse(Buffer.from(token,'base64').toString('utf8'));assert.ok(await verifiedEvent(event));assert.equal(event.pubkey,owner);assert.equal(event.kind,24242);assert.equal(event.tags.find((t:string[])=>t[0]==='x')[1],hash);assert.equal(event.tags.find((t:string[])=>t[0]==='t')[1],'upload');assert.equal(event.tags.find((t:string[])=>t[0]==='server')[1],new URL(destinations.at(-1)!).hostname);assert.ok(Number(event.tags.find((t:string[])=>t[0]==='expiration')[1])>Date.now()/1000);
  if(destinations.at(-1)===IMAGE_SERVERS[0])assert.ok(!/[+=/]/.test(token));else assert.equal(token,Buffer.from(JSON.stringify(event)).toString('base64'));
  if(mode==='hang')return;if(mode==='401'||mode==='403'){res.writeHead(Number(mode));res.end('secret diagnostic never displayed');return;}
  res.setHeader('Content-Type','application/json');if(mode==='invalid'){res.end('oops');return;}
  res.writeHead(201);res.end(JSON.stringify({url:`https://cdn.example/${hash}`,sha256:mode==='hash'?'0'.repeat(64):hash,size:blob.size,type:blob.type}));
 });await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 const local=`http://127.0.0.1:${(server.address()as {port:number}).port}/upload`,fetcher:typeof fetch=(url,init)=>{destinations.push(String(url).replace(/\/upload$/,''));return fetch(local,init);};const upload=blossomUploader(fetcher,100);
 try{
  for(const dest of IMAGE_SERVERS){const result=await upload(blob,dest,owner,t=>signer.signEvent(t),signal());assert.equal(result.url,`https://cdn.example/${hash}`);}
  for(const [value,message]of [['401',/HTTP 401/],['403',/HTTP 403/],['invalid',/JSON/],['hash',/ハッシュ/],['hang',/タイムアウト/]]as const){mode=value;const before=calls;await assert.rejects(upload(blob,IMAGE_SERVERS[0],owner,t=>signer.signEvent(t),signal()),message);assert.equal(calls,before+1);}
  mode='hang';const c=new AbortController(),job=upload(blob,IMAGE_SERVERS[0],owner,t=>signer.signEvent(t),c.signal);setTimeout(()=>c.abort(),30);await assert.rejects(job,{name:'AbortError'});
  await assert.rejects(blossomUploader(async()=>{throw new TypeError('Failed to fetch');})(blob,IMAGE_SERVERS[0],owner,t=>signer.signEvent(t),signal()),/CORS/);
  const before=calls;await assert.rejects(upload(blob,IMAGE_SERVERS[0],owner,async t=>({...await signer.signEvent(t),content:'tampered'}),signal()),/一致/);assert.equal(calls,before);
  const event=await signer.signEvent({kind:24242,created_at:1,content:'日本語',tags:[]});for(const dest of IMAGE_SERVERS)assert.deepEqual(JSON.parse(Buffer.from(authorization(event,dest).slice(6),'base64').toString()),event);
 }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});
test('response URLs and descriptors are validated; extensionless image classification survives serialized NIP92',()=>{
 const blob=new Blob(['a'],{type:'image/png'}),hash='a'.repeat(64);for(const url of ['javascript:alert(1)','data:image/png,x','https://user:password@cdn.example/a','https://cdn.example/with space'])assert.throws(()=>validateUpload({url},blob,hash));
 assert.throws(()=>validateUpload({url:'https://cdn.example/'+hash,sha256:'b'.repeat(64)},blob,hash));
 assert.throws(()=>validateUpload({url:'https://cdn.example/'+hash,size:2},blob,hash));
 const url='https://cdn.example/'+hash,event=JSON.parse(JSON.stringify({content:url+' https://example.com/page',tags:[['imeta','url '+url,'m image/png','x '+hash]]}));
 assert.deepEqual(bodyTokens(event).filter(t=>t.type==='url').map(t=>t.category),['image','web']);assert.equal(bodyTokens({...event,tags:[]})[0].type,'url');assert.equal((bodyTokens({...event,tags:[]})[0]as {category:string}).category,'web');
 assert.equal((bodyTokens({...event,tags:[['imeta','url '+url,'m text/html']]})[0]as {category:string}).category,'web');
});
