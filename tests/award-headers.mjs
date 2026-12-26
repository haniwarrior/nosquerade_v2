import assert from 'node:assert/strict';
import {bech32} from '@scure/base';

const bytes=id=>Array.from(Buffer.from(id,'hex'));
const link=(e,kind='nevent')=>bech32.encode(kind,bech32.toWords(Uint8Array.from(
 kind==='note'?bytes(e.id):[0,32,...bytes(e.id),3,4,0,0,0,8])),5000);
export async function headerFixtures({sign,by,author,owner,coord,me}){
 const third='3'.repeat(64);
 const give=(users,d='')=>sign(by,8,[['a',coord+d],...users.map(p=>['p',p])]);
 const second=await give([author,owner,third]),last=await give([author,third,owner]);
 const foreign=await give([author,third],'foreign');
 const otherDef=await sign(by,30009,[['d','sampleforeign'],['name','Foreign'],['image','https://example.org/award.svg']]);
 const accepted=await sign(me,10008,[['a',coord],['e',second.id]]);
 const npub=bech32.encode('npub',bech32.toWords(Uint8Array.from(bytes(owner))));
 const quote=await sign(by,1,[['q',last.id,'',author]],'quote\nnostr:'+link(last));
 const inverse=await sign(by,1,[['q',foreign.id,'',author],['p',owner]],'nostr:'+npub+'\nnostr:'+link(foreign));
 const reference=await sign(by,1,[],'ref nostr:'+link(last,'note')+' and nostr:'+link(foreign)+' end');
 const repost=(e,json)=>sign(by,16,[['k','8'],['e',e.id],['p',author]],json?JSON.stringify(e):'');
 const embedded=await repost(second,true),byId=await repost(foreign,false);
 const reply=await sign(by,1111,[['E',last.id,'',author],['K','8'],['P',author],['e',last.id,'',author],['k','8'],['p',author]],'reply');
 const profile=await sign(by,0,[],JSON.stringify({name:'Issuer'}));
 return {events:[second,last,foreign,otherDef,accepted,quote,inverse,reference,embedded,byId,reply,profile],
  second,last,foreign,quote,inverse,reference,embedded,byId,reply};
}
export async function checkHeaders(page,f,app,guest,mode){
 page.setDefaultTimeout(6500);
 const styles=[];
 async function check(root,directed,embedded=false){
  const header=root.locator(embedded?'.quote-card__header':'.post-top').first();
  const button=header.locator('.award-badge');
  await button.waitFor();
  await root.locator('.award-image img').first().waitFor();
  await root.getByText('Issuer',{exact:true}).first().waitFor();
  assert.match(await root.locator('.award-image strong').first().textContent(),/^(Sample|Foreign)$/);
  assert.equal(await button.textContent(),'🎖️ Award');
  assert.equal(await header.locator('.award-badge').count(),1);
  assert.equal(await header.getAttribute('data-state'),directed?'directed':'standard');
  const style=await header.evaluate(el=>{
   const b=el.querySelector('button.award-badge'),s=getComputedStyle(b),r=b.getBoundingClientRect(),h=el.getBoundingClientRect();
   return [getComputedStyle(el).backgroundColor,s.color,s.backgroundColor,s.borderColor,r.left>=h.left-1&&r.right<=h.right+1&&r.right<=innerWidth+1];
  });
  assert.equal(style[1],'rgb(128, 70, 0)');assert.equal(style[2],'rgb(255, 241, 188)');
  assert.equal(style[4],true);assert.equal(style[1],style[3]);
  styles.push([directed,...style.slice(0,3)]);
  if(!directed)assert.equal(await root.locator('.award-actions').count(),0);
  return button;
 }
 async function modal(button){
  await button.click();
  const dialog=page.locator('dialog.badge-detail[open]');
  await dialog.waitFor();assert.equal(await dialog.count(),1);
  await dialog.locator('button').first().click();await dialog.waitFor({state:'hidden'});
 }
 const post=e=>page.locator('#home-feed [data-event-id="'+e.id+'"]').first();
 const detail=page.locator('dialog.post-modal[open]');
 const close=()=>detail.locator('.post-modal__close').click();
 if(!guest){
  await page.goto(app);
  await post(f.second).waitFor();
  assert.equal(await page.locator('html').getAttribute('data-kotatsu'),mode.includes('warm')?'on':'off');
  for(const e of [f.second,f.last])await check(post(e),true);
  await post(f.second).getByText('受け取り済み').waitFor();
  assert.equal(await post(f.foreign).count(),0);
  assert.equal(await page.locator('.award-notice').count(),0);
  await modal(post(f.second).locator('.award-badge'));
  await page.getByRole('tab',{name:'自分宛て'}).click();
  await check(post(f.last),true);assert.equal(await post(f.foreign).count(),0);
  await page.getByRole('tab',{name:'タイムライン'}).click();
  for(const [e,inner,outer] of [[f.quote,true,false],[f.inverse,false,true],[f.embedded,true,false],[f.byId,false,false]]){
   const card=post(e);await card.scrollIntoViewIfNeeded();
   const badge=await check(card.locator('.quote-card').first(),inner,true);
   assert.equal(await card.locator('.post-top').first().getAttribute('data-state'),outer?'directed':'standard');
   if(e===f.quote)await modal(badge);
  }
  await post(f.reference).scrollIntoViewIfNeeded();
  const ref=post(f.reference);

  const more=ref.getByText('全文を表示',{exact:true});
  if(await more.isVisible())await more.click();
  for(const i of [0,1]){
   const card=ref.locator('.quote-card').nth(i);
   await card.scrollIntoViewIfNeeded();await check(card,i===0,true);
  }
  await post(f.reference).locator('.reference-badge').click();
  for(const i of [0,1])await check(detail.locator('[data-reference-index="'+i+'"]'),i===0);
  await close();
  await post(f.reply).locator('.reply-badge').click();await modal(await check(detail,true));await close();
  await post(f.last).locator('[data-post-action="reply"]').click();
  await page.locator('.composer-award:visible .award-image').first().waitFor();
 }
 for(const e of [f.foreign,f.last]){
  await page.goto(app+'/'+link(e));
  const root=page.locator('[aria-label="イベント単独ページ"]');
  await modal(await check(root,!guest&&e===f.last));
 }
 console.log('headers',mode,[...new Set(styles.map(row=>JSON.stringify(row)))]);
}
