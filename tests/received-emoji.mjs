// Vite at 5129, local signed events and intercepted image requests only.
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch();
try{
 for(const width of [1200,375])for(const warm of [false,true]){
  const page=await browser.newPage({viewport:{width,height:760},hasTouch:true});
  page.setDefaultTimeout(4000);
  const errors=[];let failed=0;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>{
   if(r.request().url().startsWith('http://127.0.0.1:5129/'))return r.continue();
   const url=r.request().url();
   if(!url.startsWith('https://emoji.example/'))return r.abort();
   if(url.includes('broken')){failed++;return r.abort();}
   const w=url.includes('strip')?144:url.includes('wide')?64:8,h=url.includes('tall')?64:8;
   return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><rect width="100%" height="100%" fill="orange"/></svg>'});
  });
  await page.goto('http://127.0.0.1:5129/tests/received-emoji.html'+(warm?'?warm':''));
  const popup=page.locator('.custom-emoji-preview:popover-open');

  const show=async cell=>{
   await cell.hover();await popup.waitFor();assert.equal(await popup.count(),1);
   const r=await popup.boundingBox(),c=await cell.boundingBox();
   assert.ok(r.x>=7&&r.x+r.width<=width-7&&r.y>=7&&r.y+r.height<=753);
   assert.ok(r.y+r.height<=c.y||r.y>=c.y+c.height);
   assert.equal(await popup.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
  };
  const hide=async()=>{await page.mouse.move(1,1);await popup.waitFor({state:'detached'});};
  const original=page.locator('section .reaction-body [data-emoji-preview]').first();
  await page.waitForFunction(()=>document.querySelector('section .reaction-body img')?.naturalWidth);
  assert.deepEqual(await original.evaluate(async el=>{
   const {menuTouchStart}=await import('/src/components/SwipeMenuCard.tsx');
   const surface=el.closest('.post-swipe__surface'),r=surface.getBoundingClientRect();
   return [el,surface.querySelector('[data-swipe-edge]')].map(target=>menuTouchStart(surface,target,r.right-5,r.top+12));
  }),[false,true]);
  const before=await original.boundingBox();
  await show(original);
  assert.deepEqual(await original.boundingBox(),before);
  const paint=await popup.evaluate(el=>{
   const style=getComputedStyle(el);
   return {background:style.backgroundColor,shadow:style.boxShadow};
  });
  assert.notEqual(paint.shadow,'none');
  console.log('preview',width,warm,paint.background);
  assert.equal(await popup.locator('img').evaluate(img=>img.width),128);
  assert.equal(await popup.locator('img').getAttribute('referrerpolicy'),'no-referrer');
  await hide();
  await show(page.locator('.quote-card .reaction-body [data-emoji-preview]').first());await hide();
  await page.getByText('詳細',{exact:true}).click();
  const modal=page.locator('dialog[open] .reaction-body [data-emoji-preview]').first();
  await page.waitForFunction(()=>document.querySelector('dialog[open] .reaction-body img')?.naturalWidth);
  await show(modal);await page.keyboard.press('Escape');await popup.waitFor({state:'detached'});
  const values=page.locator('#values [data-emoji-preview]');
  assert.equal(await values.count(),4);
  for(const [i,text] of ['❤️','❤️','👎','👩🏽‍💻'].entries()){
   await show(values.nth(i));assert.equal(await popup.innerText(),text);
  }
  await hide();
  const cell=values.first();
  const pointer=(type,x=20)=>cell.dispatchEvent(type,{pointerId:11,pointerType:'touch',isPrimary:true,button:0,clientX:x,clientY:20});
  await pointer('pointerdown');await page.waitForTimeout(380);assert.equal(await popup.count(),0);
  await popup.waitFor();await pointer('pointerup');await popup.waitFor({state:'detached'});
  await cell.dispatchEvent('click',{detail:1});
  assert.equal(await page.locator('#root').getAttribute('data-clicked'),null);
  for(const type of ['pointermove','pointercancel','scroll']){
   await pointer('pointerdown');await pointer(type,32);await page.waitForTimeout(550);
   assert.equal(await popup.count(),0);
  }
  await pointer('pointerdown');await pointer('pointerup');await cell.dispatchEvent('click',{detail:1});
  assert.equal(await page.locator('#root').getAttribute('data-clicked'),'yes');
  // Pin a fixture target at each corner, inside a clipping ancestor.
  for(const [vertical,horizontal] of [['top','left'],['bottom','right']]){
   await cell.evaluate((el,[y,x])=>{
    el.parentElement.style.cssText='position:fixed;z-index:10;overflow:hidden;padding:0;'+y+':0;'+x+':0';
   },[vertical,horizontal]);
   await show(cell);
   const box=await popup.boundingBox();
   assert.equal(Math.round(box.x),horizontal==='left'?8:width-152);
   assert.equal(box.y<100,vertical==='top');
   await hide();
  }
  await cell.evaluate(el=>el.parentElement.removeAttribute('style'));
  for(const id of ['body','comment','article']){
   const el=page.locator('#'+id);
   await el.scrollIntoViewIfNeeded();
   const icons=el.locator('[data-emoji-preview]');
   await el.locator('img[src]').first().waitFor();
   assert.equal(await icons.count(),3,id);
   await show(icons.first());assert.equal(await popup.innerText(),'👩🏽‍💻');await hide();
   await show(icons.nth(1));
   const image=await popup.locator('img').boundingBox();
   assert.ok(image.width>300&&Math.abs(image.width/image.height-18)<.1,JSON.stringify(image));
   assert.ok((await popup.boundingBox()).height<90);
   await hide();
  }
  const long=page.locator('#long');
  await long.locator('[data-body-mode="collapsed"]').waitFor();
  assert.equal(await long.locator('[data-emoji-preview]').count(),2);
  await long.getByText('全文を表示').click();
  assert.equal(await long.locator('[data-emoji-preview]').count(),2);
  await page.locator('summary').last().click();
  const settings=page.locator('.custom-emoji-settings [data-emoji-key]');
  await settings.first().scrollIntoViewIfNeeded();
  for(const i of [0,1,2]){
   const item=settings.nth(i);
   await item.locator('img[src]').evaluate(img=>img.decode());await show(item);
   const image=popup.locator('img');
   const box=await image.boundingBox();
   assert.ok(Math.abs(box.width/box.height-[8,.125,1][i])<.02);
   if(i<2)assert.ok(Math.max(box.width,box.height)>128);await image.evaluate(img=>img.decode());
   assert.equal(await image.evaluate(img=>getComputedStyle(img).objectFit),'contain');
   assert.equal(await image.evaluate(img=>img.naturalWidth/img.naturalHeight),[8,.125,1][i]);
  }
  await page.locator('.custom-emoji-scroll').dispatchEvent('scroll');
  await popup.waitFor({state:'detached'});
  const touch={pointerType:'touch',pointerId:9,isPrimary:true,clientX:15,clientY:20,button:0};
  await settings.first().dispatchEvent('pointerdown',touch);await popup.waitFor();
  await settings.first().dispatchEvent('pointerup',touch);await popup.waitFor({state:'detached'});
  await settings.nth(3).hover();assert.equal(await popup.count(),0);assert.equal(failed,1);
  await show(settings.first());
  await popup.locator('img').dispatchEvent('error');await popup.waitFor({state:'detached'});
  await hide();await settings.first().hover();assert.equal(await popup.count(),0);
  await page.getByText('通信確認').click();assert.equal(await page.locator('#root').getAttribute('data-calls'),'0');
  assert.deepEqual(errors,[]);console.log('PASS',width,warm);await page.close();
 }
}finally{await browser.close();}
