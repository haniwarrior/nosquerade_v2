import {aroundFixtures,checkAround} from './around.mjs';
import {articleFixtures,checkArticles} from './article-actions.mjs';
// Optional Playwright integration. Only the app's relay endpoints and Signer are mocked.
import {headerFixtures,checkHeaders} from './award-headers.mjs';
import assert from 'node:assert/strict';
import {WebSocketServer} from 'ws';
import {seckeySigner} from '@rx-nostr/crypto';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const app='http://127.0.0.1:5129';
const me=seckeySigner('1'.repeat(64)),by=seckeySigner('2'.repeat(64));
const owner=await me.getPublicKey(),author=await by.getPublicKey(),coord='30009:'+author+':sample';
const sign=(s,kind,tags,content='',created_at=Math.floor(Date.now()/1000)-120)=>s.signEvent({kind,tags,content,created_at});
const award=await sign(by,8,[['a',coord],['p',author],['p',owner]]);
const def=await sign(by,30009,[['d','sample'],['name','Sample'],['image','https://example.org/award.svg']]);
const list=await sign(me,10008,[['a',coord],['e',award.id]]);
const follow=await sign(me,3,[['p',author]]);
const history=await Promise.all(Array.from({length:16},(_,i)=>sign(by,1,[],'relay history '+i)));
const browser=await chromium.launch();
async function run(mode){
 const ws=new WebSocketServer({host:'127.0.0.1',port:0});
 await new Promise(r=>ws.once('listening',r));
 const headers=mode.includes('headers'),guest=mode.startsWith('guest');
 const page=await browser.newPage({viewport:{width:mode.includes('narrow')?375:1200,height:850}});
 page.setDefaultTimeout(3500);
 let pendingRequests=0;
 const diagnostics=[];
 page.on('console',msg=>{
  if(msg.text().startsWith('[nosquerade] {')){
   const record=JSON.parse(msg.text().slice('[nosquerade] '.length));
   if(record.phase.startsWith('awards.pending'))diagnostics.push(record);
  }
 });
 const awards=new Map(),streams=new Map(),errors=[];
 const unclaimed=mode==='open'||mode==='open-warm';
 const events=[follow,...history,def,...(unclaimed||mode==='received'?[award]:[]),...(mode==='received'?[list]:[])];
 const around=mode.startsWith('around')?await aroundFixtures(by,sign):undefined;
 if(around)events.push(...around.rows);
 const fixture=headers?await headerFixtures({sign,by,author,owner,coord,me}):undefined;
 const articles=mode.startsWith('articles')?await articleFixtures({me,owner,by,sign}):undefined;
 const sent=new Map();
 if(articles){
  events.push(...articles.events);
  await page.exposeFunction('mockSign',draft=>me.signEvent(draft));
 }
 if(fixture)events.push(...fixture.events);
 ws.on('connection',socket=>socket.on('message',raw=>{
  const [op,id,...filters]=JSON.parse(raw);
  if(op==='CLOSE'){if(streams.get(socket)===id)streams.delete(socket);return;}
  if(articles&&op==='EVENT'){
   sent.set(id.id,id);socket.send(JSON.stringify(['OK',id.id,true,'']));return;
  }
  if(op!=='REQ')return;
  if(around?.direct&&filters.some(f=>f.kinds?.includes(1)&&f.kinds.includes(6)&&!f.ids&&!f['#p'])){
   around.order.push(filters[0].since===undefined?'home':'around');
   if(around.block&&filters[0].since!==undefined)return;
  }
  if(around)for(const outer of around.outer){
   if(filters.some(f=>f.ids?.includes(outer.id)))socket.send(JSON.stringify(['EVENT',id,outer]));
  }
  if(around&&filters.some(f=>f.ids?.includes(around.origin.id)))around.lookups++;
  if(around&&filters[0].since!==undefined&&filters[0].kinds?.includes(1))around.requests.push(filters[0]);
  if(articles)for(const f of filters)if(f.kinds?.includes(30023))assert.ok(f.ids||f['#d']);
  if(fixture&&filters.some(f=>f.kinds?.includes(1)&&!f.ids))socket.send(JSON.stringify(['EVENT',id,fixture.foreign]));
  if(filters.some(f=>f.kinds?.includes(8))){
   awards.set(socket,id);
   if(fixture&&filters.some(f=>f.kinds?.includes(8)&&!f.ids)){
    assert.ok(filters.some(f=>f.kinds?.includes(8)&&f['#p']?.includes(owner)));
    socket.send(JSON.stringify(['EVENT',id,fixture.foreign]));
   }
  }
  if(filters.some(f=>f.kinds?.includes(1)&&f.authors?.includes(author)))streams.set(socket,id);
  if(filters.some(f=>f.kinds?.includes(10008)||f['#d']?.includes('nosquerade_pending_badge_awards'))){
   if(filters.some(f=>f['#d']?.includes('nosquerade_pending_badge_awards'))){
    pendingRequests++;
    if(mode==='mixed'){
     if(pendingRequests===2)return;
     if(pendingRequests===3){socket.send(JSON.stringify(['AUTH','test']));return;}
     if(pendingRequests===4){socket.send(JSON.stringify(['CLOSED',id,'auth-required']));return;}
    }
   }
   if(mode==='silent')return;
   if(mode==='failed'){socket.send(JSON.stringify(['CLOSED',id,'error']));return;}
  }
  for(const e of events)if(!(around?.direct&&e.id===around.origin.id&&(around.fail||!filters.some(f=>f.ids)))&&filters.some(f=>(!around||e.created_at>=(f.since??0)&&e.created_at<=(f.until??Infinity))&&(!f.kinds||f.kinds.includes(e.kind))&&(!f.authors||f.authors.includes(e.pubkey))&&(!f.ids||f.ids.includes(e.id))&&
    Object.keys(f).filter(k=>k.startsWith('#')).every(k=>e.tags.some(t=>t[0]===k.slice(1)&&f[k].includes(t[1])))))socket.send(JSON.stringify(['EVENT',id,e]));
  socket.send(JSON.stringify(['EOSE',id]));
 }));
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.text().startsWith('cycle'))console.log(mode,m.text());if(['warning','error'].includes(m.type()))errors.push(m.text().slice(0,200));});
 async function setupPage(page){
 await page.addInitScript(({owner,port,mode})=>{
  if(!mode.startsWith('guest')){
   localStorage.setItem('nosquerade:yaminabe:'+owner,JSON.stringify(mode.includes('yaminabe')));
   localStorage.setItem('nosquerade:kotatsu:'+owner,JSON.stringify(mode.includes('warm')));
   const unexpected=async()=>{window.unexpectedCalls++;throw Error();};
   window.unexpectedCalls=0;
   window.nostr={getPublicKey:async()=>owner,nip44:{encrypt:unexpected,decrypt:unexpected},signEvent:mode.startsWith('articles')?window.mockSign:unexpected};
   localStorage.setItem('nosquerade:session',JSON.stringify({pubkey:owner,continueLogin:true,method:'nip07'}));
  }
  const h=window.homeTrace={updates:0,checks:0,render:0,created:0,sub:0,emit:0,frames:0,log:[],long:[],live:[]};
  new PerformanceObserver(l=>h.long.push(...l.getEntries().map(e=>Math.round(e.duration)))).observe({type:'longtask'});
  requestAnimationFrame(function frame(){h.frames++;requestAnimationFrame(frame);});
  const label=e=>e?.getAttribute?.('aria-label')||e?.tagName;
  for(const name of ['pointerdown','click','focusin','focusout','keydown','input'])document.addEventListener(name,e=>{
   const item=[name,label(e.target),label(document.activeElement)];h.log.push(item);queueMicrotask(()=>item.push(e.defaultPrevented));
  },true);
  window.addEventListener('unhandledrejection',e=>console.error('unhandled',String(e.reason)));
  window.WebSocket=class extends WebSocket{
   constructor(url,...rest){super(String(url).startsWith('ws://127.0.0.1:5129')?url:'ws://127.0.0.1:'+port,...rest);
    this.addEventListener('message',e=>{if(e.data.includes('probe-live'))h.live.push('socket');});}
  };
 },{owner,port:ws.address().port,mode});
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.href==='https://example.org/award.svg')return route.fulfill({path:'tests/badge.svg',contentType:'image/svg+xml'});
  if(url.origin!==app)return route.fulfill({json:{}});
  if(!process.env.HOME_TRACE||!/^\/src\/(main.tsx|App.tsx|user\/awards.ts|timeline\/store.ts|nostr\/validation.ts)$/.test(url.pathname))return route.continue();
  const response=await route.fetch();
  let body=await response.text();
  const count=(key,field)=>body=body.replace(key,key+'window.homeTrace.'+field+'++;');
  if(url.pathname.endsWith('/main.tsx'))body=body.replace('const store = new TimelineStore','const store = window.homeStore = new TimelineStore').replace('awards = new Awards','awards = (window.homeTrace.created++,new Awards').replace(/(new Awards\(.*?);\n/,'$1);\n');
  if(url.pathname.endsWith('App.tsx'))body=body.replace(/(export function App\(.*\) \{)/,'$1 window.homeTrace.render++;');
  if(url.pathname.endsWith('awards.ts')){count('emit = () => {','emit');count('subscribe = (fn) => {','sub');}
  if(url.pathname.endsWith('validation.ts'))body=body.replace('function verifiedEvent(value) {','function verifiedEvent(value) {if(value?.content?.startsWith("probe-live"))window.homeTrace.live.push("validation");');
  if(url.pathname.endsWith('store.ts')){
   count('publish(update) {','updates');
   body=body.replace('refreshReplyView = () => {',`refreshReplyView = () => {
    const h=window.homeTrace;
    if(++h.checks===500||h.checks===5000)console.log('cycle',JSON.stringify({...h,visible:this.snapshot.visibleNotes?.length,base:this.snapshot.notes.length,awards:this.awards.length,stack:new Error().stack.slice(0,300)}));`);
  }
  await route.fulfill({response,body});
 });
 }
 await setupPage(page);
 const trace=()=>page.evaluate(()=>({...homeTrace,log:homeTrace.log.filter(e=>e[0]!=='input'&&e[0]!=='keydown').slice(0,18),top:scrollY,rows:window.homeStore?.getSnapshot().notes.length}));
 const box=page.locator('textarea:visible').first(),gear=page.getByRole('button',{name:'設定',exact:true});
 const button=name=>page.getByRole('button',{name,exact:true});
 try{
  if(around){
   await checkAround(page,app,around,mode,async()=>{
    const tab=await browser.newPage({viewport:page.viewportSize()});
    tab.setDefaultTimeout(8000);
    await setupPage(tab);
    return tab;
   });
   assert.deepEqual(errors,[]);return;
  }
  if(articles){
   await checkArticles(page,app,articles,sent,mode);
   assert.deepEqual(errors,[]);return;
  }
  if(fixture){
   await checkHeaders(page,fixture,app,guest,mode);
   assert.deepEqual(errors,[]);return;
  }
  await page.goto(app+'/?diagnostics=1',{waitUntil:'domcontentloaded'});
  await gear.waitFor();
  if(mode!=='guest')await page.locator('#home-feed [data-event-id="'+history[0].id+'"]').waitFor();
  const hit=el=>{const r=el.getBoundingClientRect();return {hit:document.elementsFromPoint(r.x+r.width/2,r.y+r.height/2).map(n=>n.tagName+'.'+n.className).slice(0,5),pointer:getComputedStyle(el).pointerEvents,disabled:el.disabled,inert:!!el.closest('[inert]'),modal:!!document.querySelector(':modal')};};
  const gearHit=await gear.evaluate(hit);
  console.log(mode,gearHit);
  assert.ok(gearHit.hit[0].startsWith('BUTTON.'));
  if(mode!=='guest'){
   const target=await box.evaluate(hit);console.log(target);assert.ok(target.hit[0].startsWith('TEXTAREA.'));
   if(mode==='late'){
    for(const [s,id] of awards)if(s.readyState===1)s.send(JSON.stringify(['EVENT',id,award]));
    await page.locator('#home-feed [data-event-id="'+award.id+'"]').waitFor();
   }
   if(mode==='received')await page.getByText('受け取り済み',{exact:true}).first().waitFor();
   if(unclaimed||mode==='late')await page.locator('.award-notice').waitFor();
   await box.click();assert.ok(await box.evaluate(el=>el===document.activeElement));
   await page.keyboard.type('draft');await box.evaluate(el=>window.originalBox=el);
   await page.keyboard.press('Shift+Tab');await page.keyboard.press('Tab');
   assert.ok(await box.evaluate(el=>el===document.activeElement));
   await page.keyboard.type('123');
  }
  await gear.click();await page.locator('[aria-label="設定トップ"] button').filter({hasText:'戻る'}).first().click();
  if(mode==='guest')return;
  if(unclaimed||mode==='late'){
   const label=page.locator('#home-feed .award-badge');
   await label.click();
   const dialog=page.locator('dialog.badge-detail[open]');
   await dialog.getByText('受け取る',{exact:true}).waitFor();
   assert.equal(await dialog.count(),1);
   await dialog.locator('button').first().click();
   await dialog.waitFor({state:'hidden'});
  }
  await button('投稿メニューを開く').click();await page.locator('.composer-menu:visible').first().waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('tab',{name:'自分宛て'}).click();await page.getByRole('tab',{name:'タイムライン'}).click();
  await box.waitFor();assert.equal(await box.inputValue(),'draft123');
  await page.mouse.move(450,600);await page.mouse.wheel(0,380);await page.waitForFunction(()=>scrollY>50);
  const queued=await sign(by,1,[],'probe-queued '+mode,Math.floor(Date.now()/1000));
  for(const [s,id] of streams)if(s.readyState===1)s.send(JSON.stringify(['EVENT',id,queued]));
  await page.locator('.new-posts__button').waitFor();
  assert.equal(await page.locator('#home-feed [data-event-id="'+queued.id+'"]').count(),0);
  await page.mouse.wheel(0,-1200);await page.waitForFunction(()=>scrollY===0&&!document.querySelector('dialog[open]'));
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  await page.locator('#home-feed [data-event-id="'+queued.id+'"]').waitFor();
  const live=await sign(by,1,[],'probe-live '+mode,Math.floor(Date.now()/1000)+1);
  assert.ok(streams.size);
  for(const [s,id] of streams)if(s.readyState===1)s.send(JSON.stringify(['EVENT',id,live]));
  if(process.env.HOME_TRACE)await page.waitForFunction(id=>homeStore.getSnapshot().notes.some(n=>n.id===id),live.id);
  await page.locator('#home-feed [data-event-id="'+live.id+'"]').waitFor();
  assert.ok(await box.evaluate(el=>window.originalBox===el&&el.value==='draft123'));
  assert.equal(await page.locator('.award-notice').count(),(unclaimed||mode==='late')?1:0);
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  if(['silent','mixed','failed'].includes(mode)){
   const until=Date.now()+10500;
   while(!diagnostics.some(d=>d.phase==='awards.pending.failure')&&Date.now()<until)await page.waitForTimeout(50);
   assert.deepEqual(diagnostics.filter(d=>d.phase==='awards.pending.failure').map(d=>d.reason),[mode==='mixed'?'partial':'offline']);
  }
  assert.equal(diagnostics.filter(d=>d.phase==='awards.pending.start').length,1);
  assert.equal(pendingRequests,4);
  assert.equal(await page.evaluate(()=>window.unexpectedCalls),0);
  assert.equal(errors.length,0,errors.join('\n'));
 }finally{
  console.log(mode,errors.slice(0,3),await Promise.race([trace().catch(()=>null),new Promise(r=>setTimeout(()=>r('blocked'),700))]));
  ws.clients.forEach(s=>s.terminate());ws.close();await page.close();
 }
}
try{for(const mode of (process.argv.length>2?process.argv.slice(2):['guest','empty','received','open','late','silent','failed','mixed']))await run(mode);}finally{await browser.close();}
