import assert from 'node:assert/strict';
import {bech32} from '@scure/base';
const encode=(name,bytes)=>bech32.encode(name,bech32.toWords(Uint8Array.from(bytes)),5000);
export async function articleFixtures({me,owner,by,sign}){
 const tags=[['d','a'],['title','Version test']],coord='30023:'+owner+':a',now=Math.floor(Date.now()/1000)-90;
 const old=await sign(me,30023,tags,'**old version**',now-2),next=await sign(me,30023,tags,'**new version**',now-1);
 const note=encode('note',Buffer.from(old.id,'hex')),k=[3,4,0,0,117,71];
 const nevent=encode('nevent',[0,32,...Buffer.from(old.id,'hex'),...k]);
 const naddr=encode('naddr',[0,1,97,2,32,...Buffer.from(owner,'hex'),...k]);
 const wrap=await sign(by,16,[['e',old.id],['p',owner],['k','30023']],JSON.stringify(old),now);
 const quote=await sign(by,1,[['q',coord],['p',owner]],'quote\nnostr:'+naddr,now+1);
 const ref=await sign(by,1,[],'ref\nnostr:'+note,now+2);
 const base=[['A',coord],['K','30023'],['P',owner]];
 const direct=await sign(by,1111,[...base,['a',coord],['e',old.id,'',owner],['k','30023'],['p',owner]],'direct',now+3);
 const onlyA=await sign(by,1111,direct.tags.filter(t=>t[0]!=='e'),'coordinate reply',now+6);
 const child=await sign(by,1111,[...base,['e',direct.id,'',direct.pubkey],['k','1111'],['p',direct.pubkey]],'child',now+4);
 const reaction=await sign(by,7,[['a',coord],['e',old.id],['k','30023'],['p',owner]],'🐰',now+5);
 return {events:[old,next,wrap,quote,ref,direct,child,reaction,onlyA],old,next,note,nevent,naddr,wrap,quote,ref,direct,child,reaction,onlyA,coord};
}
export async function checkArticles(page,app,f,sent,mode){
 await page.goto(app);
 await page.locator('#home-feed [data-event-id="'+f.wrap.id+'"]').waitFor();
 await page.getByRole('button',{name:'設定',exact:true}).click();
 await page.getByRole('button',{name:'リレーに保存する'}).click();
 const confirm=page.locator('dialog[open] .button-primary');
 await confirm.waitFor();
 const color=await confirm.evaluate(b=>getComputedStyle(b).backgroundColor);
 console.log('confirm',mode,color);
 await page.getByRole('button',{name:'キャンセル',exact:true}).click();
 await page.locator('[aria-label="設定トップ"] button').filter({hasText:'戻る'}).first().click();
 const post=e=>page.locator('#home-feed [data-event-id="'+e.id+'"]').first();
 const detail=page.locator('dialog.post-modal[open]');
 const close=()=>detail.locator('.post-modal__close').click();
 const checkBody=async(root,version)=>root.locator('.article-body strong').getByText(version+' version').first().waitFor();
 for(const [e,v] of [[f.quote,'new'],[f.ref,'old'],[f.wrap,'old']]){
  const card=post(e);await card.scrollIntoViewIfNeeded();
  await card.locator('.quote-card').getByText(v+' version',{exact:false}).first().waitFor();
  assert.equal(await card.locator('.post-card__footer').count(),1);
 }
 const author=async(root,key)=>{
  await root.locator('[data-post-action="reaction"]').click();
  await page.locator('dialog.user-info[open] [data-pubkey="'+key+'"]').waitFor();
  await page.locator('dialog.user-info[open] .user-info__close').click();
 };
 await author(post(f.wrap),f.wrap.pubkey);
 const outer=page.locator('#home-feed [data-swipe-id="'+f.wrap.id+'"]');
 await outer.locator('[data-swipe-edge]').press('Enter');
 await outer.locator('[data-swipe-menu] button').first().waitFor();
 await page.keyboard.press('Escape');
 await post(f.reaction).locator('.reaction-badge').click();await checkBody(detail,'old');await close();
 await post(f.onlyA).locator('.reply-badge').click();await checkBody(detail,'new');await close();
 await post(f.child).locator('.reply-badge').click();await detail.locator('.reply-badge').click();
 await checkBody(detail,'old');await close();
 await post(f.quote).locator('.quote-badge').click();await checkBody(detail,'new');
 await author(detail,f.next.pubkey);
 const style=await detail.locator('.post-actions').evaluate(el=>Array.from(el.querySelectorAll('button'),b=>{
  const r=b.getBoundingClientRect(),s=getComputedStyle(b);
  return [r.left,r.right,innerWidth,s.color,s.backgroundColor,s.boxShadow];
 }));
 assert.ok(style.length>=5&&style.every(([l,r,w])=>l>=0&&r<=w));
 console.log(mode,style[0]);
 const submit=async(root,action,version)=>{
  await root.locator('[data-post-action="'+action+'"]').click();
  const form=page.locator('.composer:visible').filter({has:page.locator('.composer-target')}).last();
  await form.locator('.composer-target__text').getByText('Version test '+version+' version',{exact:false}).waitFor();
  await form.locator('textarea').first().fill('local test');
  const appearance=await form.locator('[aria-label="投稿する"]').evaluate(b=>{
   const s=getComputedStyle(b);return [s.backgroundColor,s.color,s.boxShadow];
  });
  console.log('submit',mode,appearance);
  assert.ok(await form.locator('textarea').first().evaluate(e=>parseFloat(getComputedStyle(e).fontSize)>=16));
  const n=sent.size;
  await form.locator('[aria-label="投稿する"]').click();
  for(let i=0;i<80&&sent.size===n;i++)await page.waitForTimeout(50);
  assert.equal(sent.size,n+1);return [...sent.values()].at(-1);
 };
 const q=await submit(detail,'quote','new');
 assert.equal(q.tags.find(t=>t[0]==='q')[1],f.coord);
 await page.goto(app);
 const reply=await submit(post(f.wrap),'reply','old');
 assert.equal(reply.kind,1111);assert.equal(reply.tags.find(t=>t[0]==='e')[1],f.old.id);
 await page.getByRole('tab',{name:'自分宛て'}).click();
 await page.locator('[data-event-id="'+f.direct.id+'"]:visible').first().waitFor();
 assert.equal(await page.locator('[data-event-id="'+f.child.id+'"]:visible').count(),0);
 await page.locator('[data-event-id="'+f.onlyA.id+'"]:visible').first().waitFor();
 for(const [token,v] of [[f.note,'old'],[f.nevent,'old'],[f.naddr,'new']]){
  await page.goto(app+'/'+token);
  const root=page.locator('[aria-label="イベント単独ページ"]');
  await checkBody(root,v);
  if(token===f.nevent){
   await root.locator('[data-post-action="repost"]').click();
   for(let i=0;i<80&&![...sent.values()].some(e=>e.kind===16);i++)await page.waitForTimeout(50);
   const repost=[...sent.values()].find(e=>e.kind===16);
   assert.equal(JSON.parse(repost.content).id,f.old.id);
   assert.ok(!repost.tags.some(t=>t[0]==='a'));
   const fixed=await submit(root,'quote',v);assert.equal(fixed.tags.find(t=>t[0]==='q')[1],f.old.id);
  }else{
   await root.locator('.reaction-action').click();await root.locator('[data-reacted=true]').waitFor();
   assert.equal([...sent.values()].at(-1).tags.find(t=>t[0]==='e')[1],v==='old'?f.old.id:f.next.id);
  }
 }

 await page.goto(app+'/'+encode('npub',Buffer.from(f.wrap.pubkey,'hex')));
 for(const e of [f.direct,f.child,f.onlyA,f.wrap])await page.locator('.user-page [data-event-id="'+e.id+'"]').waitFor();
}
