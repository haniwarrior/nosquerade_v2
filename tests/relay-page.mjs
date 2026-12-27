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
const source=await sign('cached original',now-900);
for(const i of [1,2])posts[i]=await signer.signEvent({kind:6,created_at:now-100-i,content:'',tags:[['e',source.id],['p',owner]]});
const admin=seckeySigner('5'.repeat(64)),pubkey=await admin.getPublicKey();
const metadata=await admin.signEvent({kind:0,created_at:now-15,tags:[],content:JSON.stringify({display_name:'管理担当',name:'secondary'})});
const other=await sign('other relay',now-200),older=await sign('older row',now-400),live=await sign('live row',now+5);
async function run(width,warm){
 const ws=new WebSocketServer({host:'127.0.0.1',port:0});
 await new Promise(r=>ws.once('listening',r));
 const errors=[],requests=[],sent=[];
 let active,closed=0,lookups=0;
 ws.on('connection',(socket,req)=>{
  const url=decodeURIComponent(req.url.slice(1));
  socket.on('message',data=>{
   const [op,id,...filters]=JSON.parse(String(data));
   if(op==='CLOSE'){closed++;return;}
   if(op!=='REQ'){sent.push(op);return;}
   const send=e=>socket.send(JSON.stringify(['EVENT',id,e]));
   if(filters.some(f=>f.ids?.includes(source.id))){lookups++;send(source);}
   if(warm&&filters.some(f=>f.kinds?.includes(0)&&f.authors?.includes(pubkey)))send(metadata);
   if(filters.some(f=>f.kinds?.includes(1)&&!f.authors&&!f.ids&&!f['#p'])){
    requests.push({url,filters});
    if(url.includes('auth.example')||url.includes('empty.example'))socket.send(JSON.stringify(['AUTH','challenge']));
    if(url.includes('auth.example')){socket.send(JSON.stringify(['CLOSED',id,'auth-required: private']));return;}
    if(url.includes('next.example')||url.includes('long.example'))send(other);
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
 let release,reads=0;
 const gate=new Promise(r=>{release=r;});
 await page.route('**/*',async r=>{
  const u=r.request().url();
  if(u.startsWith(base+'/'))return r.continue();
  if(u.startsWith('https://long.example.com/'))return r.fulfill({status:503,body:'unavailable'});
  if(u==='https://feed.example.com:8443/nostr'){
   reads++;await gate;
   return r.fulfill({json:{name:'Example '+'N'.repeat(120),description:'案内 #example https://web.example.org wss://another.example.org\n<img src=x>\n'+'説明文\n'.repeat(60)+'最終行',icon:'https://img.example.org/relay.svg',pubkey,self:owner}});
  }
  // A normal cross-origin image is displayable even without permission to read its bytes.
  if(u==='https://img.example.org/relay.svg')return r.fulfill({
   path:'tests/badge.svg',contentType:'image/svg+xml',headers:{'Access-Control-Allow-Origin':'https://other.example.org'}
  });
  if(u==='https://next.example.com/chat')return r.fulfill({json:{self:owner,contact:pubkey,icon:'https://img.example.org/missing.png'}});
  return r.fulfill({json:{}});
 });
 const root=page.locator('[data-relay-stream]');
 const link=root.locator('a[href="/relay/next.example.com/chat"]');
 try{
  await page.goto(base+first);
  if(warm)await page.waitForSelector('html[data-kotatsu="on"]');
  await link.waitFor();
  const profile=root.locator('.relay-profile'),manager=profile.locator('.relay-manager a');
  assert.equal(await profile.locator('h2').innerText(),'wss://feed.example.com:8443/nostr');
  const reading=root.getByText('entry 8',{exact:false}).first();
  await reading.evaluate(el=>el.scrollIntoView({block:'center'}));
  const top=()=>reading.evaluate(el=>el.getBoundingClientRect().top);
  const measure=()=>profile.evaluate(el=>[scrollY,el.getBoundingClientRect().bottom,el.offsetHeight,document.querySelectorAll('[data-relay-stream] [data-event-id]').length]);
  const y=await top();const prev=await measure();release();
  await profile.locator('.post-body__toggle').waitFor();
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  console.log('position',y,prev,await top(),await measure());
  assert.ok(Math.abs(y-await top())<4,'reading position');
  await page.evaluate(()=>scrollTo(0,0));
  const icon=profile.locator('.user-info__avatar img:visible');
  await icon.waitFor();
  assert.equal(await icon.getAttribute('src'),'https://img.example.org/relay.svg');
  assert.equal(await icon.getAttribute('referrerpolicy'),'no-referrer');
  assert.ok(await icon.evaluate(img=>img.complete&&img.naturalWidth>0));
  assert.equal(await profile.locator('.user-info__avatar-fallback').count(),0);
  assert.equal(await profile.locator('.user-info__username').innerText(),'wss://feed.example.com:8443/nostr');
  assert.equal(await profile.locator('.user-info__avatar').evaluate(el=>el.offsetWidth),52);
  await profile.locator('.post-body__toggle').click();
  await profile.getByText('<img src=x>',{exact:false}).first().waitFor();
  assert.equal(await profile.locator('.user-page__about img').count(),0);
  assert.ok(await profile.locator('a.hashtag').count());
  assert.ok(await profile.locator('a[href="https://web.example.org"]').count());
  assert.ok(await profile.locator('a[href="/relay/another.example.org"]').count());
  await manager.waitFor();
  if(warm)await manager.getByText('管理担当').waitFor();
  else assert.match(await manager.innerText(),/^@npub1.*…/);
  await page.evaluate(()=>scrollTo(0,48));
  await page.waitForFunction(()=>scrollY===48);
  await manager.click();
  await page.waitForURL(/\/npub1/);
  await page.goBack();await link.waitFor();await manager.waitFor();
  await page.waitForFunction(()=>Math.abs(scrollY-48)<4);
  assert.equal(reads,1);
  assert.equal(await link.count(),1);
  assert.ok(requests.filter(r=>r.url.includes('feed.example')).every(r=>r.filters.every(f=>!f.authors&&!f.kinds.includes(7)&&!f.kinds.includes(8))));
  assert.equal(requests.some(r=>r.url.includes('next.example')),false);
  console.log(await root.evaluate(el=>[el.scrollWidth,el.clientWidth,innerWidth,document.documentElement.scrollWidth]));assert.ok(await root.evaluate(el=>el.getBoundingClientRect().right<=innerWidth&&el.querySelector('h2').scrollWidth<=el.querySelector('h2').clientWidth));
  const repost=root.locator('[data-event-id="'+posts[1].id+'"]');
  await repost.scrollIntoViewIfNeeded();
  await repost.getByText('cached original').waitFor();
  const second=root.locator('[data-event-id="'+posts[2].id+'"] .quote-card');
  await second.getByText('cached original').waitFor();
  const beforeModal=lookups;
  await repost.getByRole('button',{name:'投稿者の情報を表示'}).click();
  await page.locator('#user-info-title').waitFor();
  assert.match(await second.innerText(),/cached original/);
  assert.match(await repost.locator('.quote-card').innerText(),/cached original/);
  await page.getByRole('button',{name:'ユーザー情報を閉じる'}).click();
  await page.locator('#user-info-title').waitFor({state:'hidden'});
  assert.match(await second.innerText(),/cached original/);
  assert.match(await repost.locator('.quote-card').innerText(),/cached original/);
  assert.equal(lookups,beforeModal);
  const color=await link.evaluate(el=>getComputedStyle(el).color);
  const urlColors=await root.locator('.post-card:not(.relay-profile) .post-url').evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el).color));
  assert.ok(urlColors.length>=3);
  assert.ok(urlColors.every(value=>value===color));
  console.log(width,warm,urlColors);
  await link.click();await root.getByText('other relay').waitFor();
  assert.equal(await link.count(),0);
  assert.equal(await manager.count(),0);
  assert.equal(await profile.locator('h2').innerText(),'wss://next.example.com/chat');
  assert.equal(await profile.locator('.user-info__username').count(),0);
  await profile.locator('.user-info__avatar-fallback').waitFor();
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
  assert.equal(reads,1);
  await page.reload();await link.waitFor();
  const long='long.example.com:8443/'+'path'.repeat(100);
  await page.goto(base+'/relay/'+long);
  await root.getByText('other relay').waitFor();
  const heading=profile.locator('h2');
  assert.equal(await heading.innerText(),'wss://'+long);
  assert.ok(await heading.evaluate(el=>el.scrollWidth<=el.clientWidth&&document.documentElement.scrollWidth<=innerWidth));
  assert.equal(await profile.locator('a,.user-page__about,.user-info__username').count(),0);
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
