import assert from 'node:assert/strict';
export async function aroundFixtures(by,sign){
 const t=Math.floor(Date.now()/1000)-10800;
 const parent=await sign(by,1,[],'parent',t-6000);
 const origin=await sign(by,1,[['e',parent.id,'','root',parent.pubkey],['p',parent.pubkey]],'origin',t);
 const rows=await Promise.all(Array.from({length:40},(_,i)=>sign(by,1,i===15?[['content-warning','secret']]:[],'near '+i,t+(i-20)*300)));
 const repost=await sign(by,6,[['e',parent.id,'wss://example.org'],['p',parent.pubkey]],JSON.stringify(parent),t+90);
 const quote=await sign(by,1,[['q',parent.id,'',parent.pubkey]],'quote',t-90);
 return {origin,parent,outer:[repost,quote],rows:[origin,parent,...rows],requests:[],lookups:0};
}
export async function checkAround(page,app,f,mode,newTab){
 const id=f.origin.id;
 const home=page.locator('#home-feed [data-swipe-id="'+id+'"]');
 const root=page.locator('.around-page'),row=key=>root.locator('[data-around-id="'+key+'"]');
 const button=name=>page.getByRole('button',{name,exact:true});
 const top=el=>el.evaluate(n=>n.getBoundingClientRect().top);
 const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())))));
 const open=async el=>{
  await settle();
  await el.locator('[data-swipe-edge]').press('Enter');
  await el.locator('[aria-label="移動"]').click();
  await button('前後のタイムライン').click();
  await root.locator('.around-origin').waitFor();
  await button('さらに1時間進む').waitFor();
  await settle();
 };
 await page.goto(app);
 await home.evaluate(el=>el.scrollIntoView({block:'center'}));
 await settle();const before=await top(home);
 await open(home);
 const url=page.url();
 assert.equal(url,app+'/around/'+id);
 assert.equal(f.lookups,0);
 const origin=row(id);
 const box=await origin.boundingBox();
 assert.ok(Math.abs(box.y+box.height/2-425)<90,JSON.stringify(box));
 assert.equal(await origin.count(),1);
 assert.equal(await root.getByText('near 15').count(),0);
 assert.equal(await root.locator('[data-around-id]').count(),26);
 assert.ok(f.requests.every(r=>mode.includes('yaminabe')?!r.authors:r.authors?.includes(f.origin.pubkey)));
 const count=f.requests.length;
 await page.mouse.wheel(0,-3000);await page.waitForFunction(()=>scrollY===0);
 await settle();assert.equal(f.requests.length,count);
 const first=root.locator('[data-around-id]').first(),key=await first.getAttribute('data-around-id');
 const y=await top(first);
 const next=button('さらに1時間進む');
 const style=await next.evaluate(b=>{const s=getComputedStyle(b),r=b.getBoundingClientRect();return [s.backgroundColor,s.boxShadow,r.left,innerWidth-r.right];});
 assert.ok(style[1]!=='none'&&style[2]>5&&style[3]>5);
 await next.click();
 await page.waitForFunction(()=>document.querySelectorAll('[data-around-id]').length>26);await settle();
 assert.ok(Math.abs(await top(row(key))-y)<4);
 const extended=await root.locator('[data-around-id]').count();
 await origin.locator('.reply-badge').click();
 const dialog=page.locator('dialog.post-modal[open]');
 await dialog.getByText('parent',{exact:true}).first().waitFor();
 await dialog.locator('.post-modal__close').click();await settle();
 const restored=await top(origin);
 await page.goBack();await home.waitFor();await settle();
 assert.ok(Math.abs(await top(home)-before)<5);
 const requests=f.requests.length;
 await page.goForward();await origin.waitFor();await settle();
 assert.equal(await root.locator('[data-around-id]').count(),extended);
 assert.ok(Math.abs(await top(origin)-restored)<5);
 assert.equal(f.requests.length,requests);
 await button('さらに1時間遡る').click();
 await page.waitForFunction(n=>document.querySelectorAll('[data-around-id]').length>n,extended);
 console.log('around result',mode,style,f.requests.length);
 await button('← 戻る').click();await home.waitFor();await settle();
 if(mode==='around'){
  const count=f.requests.length;
  await page.evaluate(()=>{const now=Date.now;Date.now=()=>now()+16*60*1000;});
  await page.goForward();await origin.waitFor();await button('さらに1時間進む').waitFor();
  assert.equal(await root.locator('[data-around-id]').count(),26);
  assert.ok(f.requests.length>count);
  await page.goBack();await home.waitFor();
 }
 await home.locator('.reply-badge').click();
 await dialog.getByText('parent',{exact:true}).first().waitFor();
 await open(dialog);
 await row(f.parent.id).locator('.around-origin').waitFor();
 await page.goBack();await dialog.getByText('parent',{exact:true}).first().waitFor();
 await dialog.locator('.post-modal__close').click();
 await home.waitFor();

 // New browser context with no storage, history or cached posts. Only ID queries return the anchor.
 f.order=[];
 f.direct=true;
 const homeStarted=async()=>{
  for(let i=0;i<100&&!f.order.includes('home');i++)await new Promise(resolve=>setTimeout(resolve,20));
  assert.ok(f.order.includes('home'),JSON.stringify(f.order));
 };
 const tab=await newTab();
 try{
  const marker=tab.locator('[data-around-id="'+id+'"] .around-origin');
  const loaded=async()=>{
   await marker.waitFor();
   await tab.getByRole('button',{name:'さらに1時間進む'}).waitFor();
   assert.equal(await tab.locator('[data-around-id]').count(),26);
   assert.equal(tab.url(),url);
  };
  f.fail=true;
  await tab.goto(url);
  await tab.getByText('起点の投稿を取得できませんでした。').waitFor();
  assert.ok(f.lookups>0);
  await homeStarted();
  f.fail=false;
  await tab.getByRole('button',{name:'再試行',exact:true}).click();
  await loaded();
  const beforeReload=f.lookups;
  f.order=[];
  await tab.reload();await loaded();
  await homeStarted();
  assert.equal(f.order[0],'around');
  assert.ok(f.lookups>beforeReload);
  for(const outer of f.outer){
   const start=f.requests.length;
   await tab.goto(app+'/around/'+outer.id);
   await tab.locator('[data-around-id="'+outer.id+'"] .around-origin').waitFor();
   await tab.getByRole('button',{name:'さらに1時間進む'}).waitFor();
   const spans=f.requests.slice(start);
   assert.ok(spans.some(r=>r.since===outer.created_at-3600&&r.until===outer.created_at));
   assert.ok(spans.some(r=>r.since===outer.created_at+1&&r.until===outer.created_at+3600));
  }
  f.order=[];
  f.block=true;
  await tab.goto(url);
  await tab.locator('.around-origin').waitFor();
  await tab.getByRole('button',{name:'← 戻る',exact:true}).click();
  await homeStarted();
  f.block=false;
  const beforeInvalid=f.lookups;
  await tab.goto(app+'/around/bad');
  await tab.getByText('前後のタイムラインのURLが正しくありません。').waitFor();
  assert.equal(f.lookups,beforeInvalid);
 }finally{await tab.close();}
}
