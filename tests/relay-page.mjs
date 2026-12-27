// Run with the development server on 5129. No external traffic or real Signer.
import assert from 'node:assert/strict';
import {WebSocketServer} from 'ws';
import {seckeySigner} from '@rx-nostr/crypto';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch();
const signer=seckeySigner('3'.repeat(64)),owner=await signer.getPublicKey();
const base='http://127.0.0.1:5129',first='/relay/feed.example.com:8443/nostr';
const now=Math.floor(Date.now()/1000);
const sign=(content,created_at)=>signer.signEvent({kind:1,tags:[],content,created_at});
const posts=await Promise.all(Array.from({length:18},(_,i)=>sign(i?'entry '+i:'こちら（wss://next.example.com/chat）。 #relay https://example.com/info https://example.com/photo.png',now-i-100)));
const other=await sign('other relay',now-200),older=await sign('older row',now-400),live=await sign('live row',now+5);
async function run(width,warm){
 const ws=new WebSocketServer({host:'127.0.0.1',port:0});
 await new Promise(r=>ws.once('listening',r));
 const errors=[],requests=[],sent=[];
 let active,closed=0;
 ws.on('connection',(socket,req)=>{
  const url=decodeURIComponent(req.url.slice(1));
  socket.on('message',data=>{
   const [op,id,...filters]=JSON.parse(String(data));
   if(op==='CLOSE'){closed++;return;}
   if(op!=='REQ'){sent.push(op);return;}
   const send=e=>socket.send(JSON.stringify(['EVENT',id,e]));
   if(filters.some(f=>f.kinds?.includes(1)&&!f.authors&&!f.ids&&!f['#p'])){
    requests.push({url,filters});
    if(url.includes('auth.example')||url.includes('empty.example'))socket.send(JSON.stringify(['AUTH','challenge']));
    if(url.includes('auth.example')){socket.send(JSON.stringify(['CLOSED',id,'auth-required: private']));return;}
    if(url.includes('next.example'))send(other);
    if(url.includes('feed.example')){
     if(filters[0].until)send(older);
     else {active=send;for(const e of posts)send(e);send(posts[0]);}
    }
   }
   socket.send(JSON.stringify(['EOSE',id]));
  });
 });
 const page=await browser.newPage({viewport:{width,height:800},hasTouch:true});
 page.setDefaultTimeout(5500);
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,160));});
 await page.addInitScript(({port,warm,owner})=>{
  window.WebSocket=class extends WebSocket{
   constructor(url,...args){super(String(url).startsWith('ws://127.0.0.1:5129')?url:'ws://127.0.0.1:'+port+'/'+encodeURIComponent(url),...args);}
  };
  if(warm){
   window.nostr={getPublicKey:async()=>owner,signEvent:async()=>{throw Error('unexpected signature');}};
   localStorage.setItem('nosquerade:session',JSON.stringify({pubkey:owner,continueLogin:true,method:'nip07'}));
   localStorage.setItem('nosquerade:kotatsu:'+owner,'true');
   localStorage.setItem('nosquerade:yaminabe:'+owner,'true');
  }
 },{port:ws.address().port,owner,warm});
 await page.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.fulfill({json:{}}));
 const root=page.locator('[data-relay-stream]');
 const link=root.locator('a[href="/relay/next.example.com/chat"]');
 try{
  await page.goto(base+first);
  if(warm)await page.waitForSelector('html[data-kotatsu="on"]');
  await link.waitFor();
  assert.equal(await link.count(),1);
  assert.ok(requests.filter(r=>r.url.includes('feed.example')).every(r=>r.filters.every(f=>!f.authors&&!f.kinds.includes(7)&&!f.kinds.includes(8))));
  assert.equal(requests.some(r=>r.url.includes('next.example')),false);
  console.log(await root.evaluate(el=>[el.scrollWidth,el.clientWidth,innerWidth,document.documentElement.scrollWidth]));assert.ok(await root.evaluate(el=>el.getBoundingClientRect().right<=innerWidth&&el.querySelector('h2').scrollWidth<=el.querySelector('h2').clientWidth));
  const color=await link.evaluate(el=>getComputedStyle(el).color);
  const urlColors=await root.locator('.post-url').evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el).color));
  assert.ok(urlColors.length>=3);
  assert.ok(urlColors.every(value=>value===color));
  console.log(width,warm,urlColors);
  await link.click();await root.getByText('other relay').waitFor();
  assert.equal(await link.count(),0);
  await page.goBack();await link.waitFor();
  await root.getByText('さらに読み込む').click();
  await root.getByText('older row').waitFor();
  active(live);
  const notice=page.locator('.new-posts__button:visible');
  await notice.waitFor();
  assert.ok(await notice.evaluate(el=>el.getBoundingClientRect().top>innerHeight/2&&el.getBoundingClientRect().bottom<=innerHeight));
  await notice.click();
  await root.getByText('live row').waitFor();
  const before=requests.length;
  await root.evaluate(el=>{
   for(const [type,y] of [['touchstart',20],['touchmove',150],['touchend',150]]){
    const point=new Touch({identifier:1,target:el,clientX:80,clientY:y});
    el.dispatchEvent(new TouchEvent(type,{bubbles:true,cancelable:true,touches:type==='touchend'?[]:[point],changedTouches:[point]}));
   }
  });
  await root.getByText('older row').waitFor({state:'detached'});
  assert.ok(requests.length>before);
  await page.reload();await link.waitFor();
  await page.goto(base+'/relay/localhost');
  await page.getByText('不正または対応対象外のリレーURLです。').waitFor();
  await page.goto(base+'/relay/empty.example.com/nostr/');
  await page.getByText('投稿が見つかりませんでした。').waitFor();
  assert.ok(requests.some(r=>r.url==='wss://empty.example.com/nostr/'));
  await page.goto(base+'/relay/auth.example.com');
  await page.getByText('認証が必要なリレーのため閲覧できません。').waitFor();
  assert.deepEqual(sent,[]);assert.deepEqual(errors,[]);assert.ok(closed>0);
  return color;
 }catch(e){console.log((await page.locator('body').innerText()).slice(0,230),errors,requests.map(r=>r.url));throw e;}
 finally{await page.close();for(const s of ws.clients)s.terminate();ws.close();}
}
try{assert.notEqual(await run(1200,false),await run(375,true));}finally{await browser.close();}
