import {bech32} from '@scure/base';
// Run against Vite preview on 5129. HTTPS and relay traffic stay mocked.
import assert from 'node:assert/strict';
import {WebSocketServer} from 'ws';
import {seckeySigner} from '@rx-nostr/crypto';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch();
const base='http://127.0.0.1:5129';
const owner=await seckeySigner('3'.repeat(64)).getPublicKey();
const signer=seckeySigner('5'.repeat(64)),pubkey=await signer.getPublicKey();
const now=Math.floor(Date.now()/1000);
const ws=new WebSocketServer({host:'127.0.0.1',port:0});
await new Promise(r=>ws.once('listening',r));
let releaseLogin,profile,posts=0,startup=false,profileRequests=0;
const post=await signer.signEvent({kind:1,created_at:now-5,tags:[],content:'fixture post'});
const list=await signer.signEvent({kind:10002,created_at:now-15,tags:[['r','wss://extra.example.com','write']],content:''});
let timing,sequence;
const metadata=(name,nip05,age)=>signer.signEvent({kind:0,created_at:now-age,tags:[],content:JSON.stringify({name,nip05})});
const oldMismatch=await metadata('Old','other@example.com',20);
const updated=await metadata('Updated','alice@example.com',5);
const removed=await metadata('Removed',undefined,2);
ws.on('connection',(socket,req)=>socket.on('message',data=>{
 const [op,id,...filters]=JSON.parse(String(data));
 if(op!=='REQ')return;
 if(sequence&&filters.some(f=>f.authors?.includes(pubkey)&&f.kinds?.includes(0))){
  const batch=sequence;
  const send=e=>socket.send(JSON.stringify(['EVENT',id,e]));
  if(decodeURIComponent(req.url).includes('yabu.me')){
   send(batch.first);
   batch.release=()=>{
    for(const event of batch.rest)send(event);
    socket.send(JSON.stringify(['EOSE',id]));
   };
   batch.started();
  }else socket.send(JSON.stringify(['EOSE',id]));
  return;
 }
 if(timing&&filters.some(f=>f.authors?.includes(pubkey))){
  for(const kind of [10002,0])if(filters.some(f=>f.kinds.includes(kind))){
   timing[kind]??=Date.now()-timing.start;
   const url=decodeURIComponent(req.url);
   if(timing.silent){
    if(kind===0&&url.includes('yabu.me'))socket.send(JSON.stringify(['EVENT',id,profile]));
    return;
   }
   if(url.includes('nos.lol'))return;
   if(timing.extra){
    if(kind===10002)socket.send(JSON.stringify(['EVENT',id,list]));
    if(kind===0&&!url.includes('extra.example.com')){
     socket.send(JSON.stringify(['EOSE',id]));return;
    }
   }
  }
 }
 if(startup&&filters.some(f=>f.authors?.includes(pubkey)&&f.kinds?.includes(0))){
  profileRequests++;
  releaseLogin();
  setTimeout(()=>{
   if(socket.readyState!==1)return;
   socket.send(JSON.stringify(['EVENT',id,profile]));
   socket.send(JSON.stringify(['EOSE',id]));
  },400);
  return;
 }
 for(const f of filters)if(f.authors?.includes(pubkey)){
  if(profile&&f.kinds?.includes(0))socket.send(JSON.stringify(['EVENT',id,profile]));
  if(f.kinds?.includes(1)){posts++;socket.send(JSON.stringify(['EVENT',id,post]));}
 }
 socket.send(JSON.stringify(['EOSE',id]));
}));
async function run(width,warm,address,mode){
 const page=await browser.newPage({viewport:{width,height:800}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 page.setDefaultTimeout(12000);
 const login=new Promise(resolve=>{releaseLogin=resolve;});
 await page.exposeFunction('loginReady',()=>mode==='startup'&&startup?login:Promise.resolve());
 await page.addInitScript(({port,warm,owner})=>{
  const seen=new Set();
  new MutationObserver(()=>{
   for(const [key,selector] of [['card','.user-page__profile'],['post','.user-page [data-event-id]']]){
    if(!document.querySelector(selector))seen.delete(key);else if(!seen.has(key)){performance.mark(key);seen.add(key);}
   }
  }).observe(document,{childList:true,subtree:true});
  window.WebSocket=class extends WebSocket{
   constructor(url,...args){super(String(url).startsWith('ws://127.0.0.1:5129')?url:'ws://127.0.0.1:'+port+'/'+encodeURIComponent(url),...args);}
  };
  if(warm){
   window.nostr={getPublicKey:async()=>{await window.loginReady();return owner;},signEvent:async()=>{throw Error('unexpected signature');}};
   localStorage.setItem('nosquerade:session',JSON.stringify({pubkey:owner,continueLogin:true,method:'nip07'}));
   localStorage.setItem('nosquerade:kotatsu:'+owner,'true');
   localStorage.setItem('nosquerade:yaminabe:'+owner,'true');
  }
 },{port:ws.address().port,owner,warm});

 let count=0;
 const local=address.includes('@')?address.split('@')[0]:'_';
 profile=mode==='absent'?undefined:await signer.signEvent({kind:0,created_at:now-10,tags:[],content:JSON.stringify({name:'Fixture',nip05:mode==='unset'?undefined:mode==='wrong'?'other@example.com':local+'@'+address.split('@').at(-1)})});
 await page.route('**/*',async r=>{
  const url=r.request().url();
  if(url.startsWith(base+'/'))return r.continue();
  if(url.includes('/.well-known/nostr.json')){
   count++;
   if(mode==='slow')await new Promise(resolve=>setTimeout(resolve,600));
   if(['partial','extra','silent','disk'].includes(mode))timing={silent:mode==='silent',start:Date.now(),extra:mode==='extra'};
   if(mode==='offline'&&count===1)return r.abort();
   return r.fulfill({json:{names:mode==='missing'?{}:{[local]:mode==='invalid'?'0'.repeat(64):pubkey}},headers:{'Access-Control-Allow-Origin':'*'}});
  }
  return r.abort();
 });
 startup=mode==='startup';
 const before=posts;
 const print=async label=>console.log(label,await page.evaluate(()=>{
  const times={};
  for(const m of performance.getEntriesByType('mark'))times[m.name]??=Math.round(m.startTime);
  return JSON.stringify(times);
 }));
 const npub=bech32.encode('npub',bech32.toWords(Buffer.from(pubkey,'hex')));
 if(mode==='npub'){
  await page.goto(base+'/'+npub);await page.getByText('fixture post').first().waitFor();
  await print(mode);await page.close();return;
 }
 if(mode==='disk'){
  await page.goto(base+'/');
  await page.evaluate(({pubkey,profile})=>new Promise((resolve,reject)=>{
   const req=indexedDB.open('nosquerade-profiles',1);
   req.onupgradeneeded=()=>req.result.createObjectStore('profiles');
   req.onsuccess=()=>{
    const tx=req.result.transaction('profiles','readwrite');
    tx.objectStore('profiles').put({version:1,entries:[{event:profile,pubkey,checkedAt:Date.now()-60000,usedAt:Date.now()}]},'cache');
    tx.oncomplete=()=>{req.result.close();resolve();};tx.onerror=reject;
   };
  }),{pubkey,profile});
 }
 if(['remove','update','late','leave'].includes(mode)){
  const started=new Promise(resolve=>{
   sequence={started:resolve,first:mode==='late'?oldMismatch:profile,rest:mode==='remove'?[removed]:[updated,oldMismatch]};
  });
  await page.goto(base+'/'+address);
  await started;
  if(mode==='late'){
   assert.equal(await page.locator('.user-page, [role=alert]').count(),0);
  }else{
   await page.locator('.user-page').waitFor({timeout:1100});
  }
  if(mode==='leave'){
   await page.locator('.page-navigation button:visible').first().click();
   await page.waitForURL(base+'/');
  }
  sequence.release();sequence=undefined;
  if(mode==='remove'){
   await page.getByText('NIP-05アドレスが一致しません').waitFor();
   assert.equal(await page.locator('.user-page').count(),0);
   await page.getByText('公開鍵で開く').waitFor();
  }else if(mode==='leave'){
   await page.locator('.user-page').waitFor({state:'detached'});
  }else{
   await page.locator('.user-page__profile').getByText('Updated',{exact:true}).first().waitFor();
   await page.getByText('fixture post').first().waitFor();
   assert.equal(await page.locator('[data-verification="success"]').count(),1);
  }
  assert.equal(count,1);assert.deepEqual(errors,[]);
  console.log(mode,'ok');await page.close();return;
 }
 await page.goto(base+'/'+(mode==='encoded'?address.replace('@','%40'):address));
 if(['partial','extra','silent','disk'].includes(mode)){
  await page.locator('.user-page').waitFor();
  const elapsed=Date.now()-timing.start;
  console.log(mode,'discovery',timing[10002],'profile',timing[0],'visible',elapsed);
  await page.getByText('fixture post').first().waitFor();
  await print(mode);
  assert.ok(elapsed<(mode==='extra'?5000:1100));
  assert.equal(count,1);
  timing=undefined;
  await page.close();return;
 }
 if(startup){
  await page.locator('.user-page, [role=alert]').first().waitFor();
  // ProfileRepository resets when the session is restored during kind:0 retrieval.
  assert.ok(profileRequests>0&&profileRequests<=12);
  assert.equal(await page.locator('.user-page').count(),1);
  startup=false;
 }
 if(mode==='offline'){
  await page.getByText('NIP-05情報を取得できませんでした').waitFor();
  await page.getByRole('button',{name:'再試行',exact:true}).click();
 }
 if(mode==='missing'||mode==='invalid'){
  await page.getByText(mode==='missing'?'指定されたNIP-05アドレスが見つかりませんでした':'NIP-05情報が正しくありません').waitFor();
  assert.equal(await page.getByText('公開鍵で開く').count(),0);
  assert.equal(posts,before);
  await page.locator('.page-navigation button:visible').first().click();await page.waitForURL(base+'/');
 }else if(['absent','wrong','unset'].includes(mode)){
  await page.getByText(mode==='absent'?'プロフィールを確認できませんでした':'NIP-05アドレスが一致しません').waitFor();
  assert.equal(posts,before);
  await page.getByText('公開鍵で開く').click();
  await page.locator('.user-page').waitFor();
  assert.match(page.url(),/\/npub1/);
  await page.goBack();await page.getByText('公開鍵で開く').waitFor();
  if(mode==='absent')assert.equal(count,1,'NIP-05 hit even with no kind:0');
  await page.goForward();await page.locator('.user-page').waitFor();
 }else{
  await page.getByText('fixture post').first().waitFor();
  await page.locator('[data-verification="success"]').waitFor();
  assert.equal(page.url(),base+'/'+address);
  assert.equal(count,mode==='offline'?2:1);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await print(mode);
  if(mode==='match'&&!warm){
   await page.evaluate(()=>{
    history.pushState({nosqueradeEntry:crypto.randomUUID()},'','/');
    dispatchEvent(new PopStateEvent('popstate'));
   });
   await page.locator('.user-page').waitFor({state:'detached'});
   await page.evaluate(()=>{performance.clearMarks();performance.mark('back');});
   await page.goBack();await page.locator('.user-page').waitFor();await print('both');
   assert.equal(count,1);
  }
  await page.reload();await page.locator('.user-page').waitFor();await print(mode+' reload');
  await page.locator('.page-navigation button:visible').first().click();await page.waitForURL(base+'/');
 }
 assert.deepEqual(errors,[]);
 console.log(width,warm,address,mode,'ok');await page.close();
}
try{
 for(const mode of ['remove','update','late','leave'])await run(1200,false,'alice@example.com',mode);
 await run(1200,false,'alice@example.com','disk');
 await run(1200,false,'alice@example.com','silent');
 await run(1200,false,'alice@example.com','npub');
 await run(1200,false,'alice@example.com','slow');
 await run(1200,false,'alice@example.com','partial');
 await run(375,false,'alice@example.com','extra');
 await run(1200,true,'alice@example.com','startup');
 await run(1200,false,'alice@example.com','missing');
 await run(375,true,'alice@example.com','invalid');
 await run(1200,false,'alice@example.com','match');
 await run(375,true,'alice@nostr.example.com','encoded');
 await run(375,true,'example.com','match');
 await run(375,false,'_@example.com','offline');
 await run(1200,false,'alice@nostr.example.com','wrong');
 await run(375,true,'alice@example.com','unset');
 await run(375,false,'alice@example.com','absent');
}finally{await browser.close();for(const c of ws.clients)c.terminate();ws.close();}
