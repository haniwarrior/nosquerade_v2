import test from 'node:test';
import assert from 'node:assert/strict';
import {seckeySigner} from '@rx-nostr/crypto';
import {articleAddress,addressKey,latestArticle,parseArticleAddress} from '../src/article/data';
import {articleMarkdown,articleUrl} from '../src/article/markdown';
import {resolveGenericRepost} from '../src/nostr/genericReposts';
import {repostEvidence} from '../src/post/repostEvidence';
import {parseGenericRepost,repostTarget} from '../src/post/repost';
import {supportedPost,referenceMatches} from '../src/post/comment';
import {repostPayload} from '../src/compose/repost';
import {EventRepository} from '../src/nostr/repository';
import {packCache,validateCache} from '../src/persistence/data';
import {recordEventSource,eventSource} from '../src/nostr/eventSource';
import type {Note} from '../src/timeline/store';
const signer=seckeySigner('b'.repeat(64)),key=await signer.getPublicKey();
const article=(content='# Heading\n\n**bold** and *emphasis*',created_at=10,tags:string[][]=[['d','entry'],['title','Article']])=>signer.signEvent({kind:30023,created_at,content,tags});
const wrap=(target:Note,latest=false,content=latest?'':JSON.stringify(target),tags:string[][]=[['e',target.id],...(latest?[['a',addressKey(articleAddress(target)!)]]:[]),['p',key],['k','30023']])=>signer.signEvent({kind:16,created_at:30,content,tags});
const signal=()=>new AbortController().signal;
test('article fixed versions require complete verified JSON; coordinates resolve a newer version and preserve mode',async()=>{
 const old=await article(),updated=await article('updated',20),fixed=await wrap(old),latest=await wrap(old,true);let reads=0;
 assert.equal(await resolveGenericRepost(fixed,async()=>{throw Error('no read');},signal()),true);
 assert.equal(repostEvidence(fixed)?.id,old.id);assert.equal(repostTarget(fixed)?.articleMode,'fixed');
 const before=JSON.stringify(latest);assert.equal(await resolveGenericRepost(latest,async ref=>{reads++;assert.deepEqual(ref.address,articleAddress(old));return updated;},signal()),true);
 assert.equal(reads,1);assert.equal(repostEvidence(latest)?.id,updated.id);assert.equal(repostTarget(latest)?.id,updated.id);assert.equal(repostTarget(latest)?.articleMode,'latest');assert.equal(JSON.stringify(latest),before);
 assert.equal(supportedPost(updated),false);assert.equal(supportedPost(latest),true);
 assert.equal(await resolveGenericRepost(await wrap(old,false,''),async()=>old,signal()),false);
 const kless=await wrap(old,false,JSON.stringify(old),[['e',old.id]]);assert.equal(await resolveGenericRepost(kless,undefined,signal()),true);
 const onlyA=await wrap(old,true,'',[['a',addressKey(articleAddress(old)!)] ]);assert.equal(await resolveGenericRepost(onlyA,async()=>updated,signal()),true);
});
test('article admission rejects contradictory tags, invalid originals, expiry and excessive sizes without rescue',async()=>{
 const a=await article();let reads=0;const lookup=async()=>{reads++;return a;};
 for(const value of ['{','null',JSON.stringify({...a,sig:'0'.repeat(128)}),JSON.stringify({...a,id:'0'.repeat(64)})])assert.equal(await resolveGenericRepost(await wrap(a,false,value),lookup,signal()),false);
 for(const tags of [[['e',a.id],['k','30023'],['k','30023']],[['e',a.id],['k','1111']],[['e',a.id],['p','a'.repeat(64)],['k','30023']],[['a',addressKey(articleAddress(a)!)],['a',addressKey(articleAddress(a)!)] ]])assert.equal(await resolveGenericRepost(await wrap(a,false,JSON.stringify(a),tags),lookup,signal()),false);
 assert.equal(reads,0);
 for(const tags of [[],[['d','a'],['d','b']],[['d','bad\n']], [['d','entry'],['expiration','1']], [['d','entry'],['-']]]){const invalid=await article('bad',10,tags);assert.equal(await resolveGenericRepost(await wrap(invalid,false,JSON.stringify(invalid),[['e',invalid.id],['k','30023']]),undefined,signal()),false);}
 const huge=await article('x'.repeat(65536));assert.equal(await resolveGenericRepost(await wrap(huge),undefined,signal()),false);
 const near=await article('x'.repeat(60000));assert.equal(await resolveGenericRepost(await wrap(near),undefined,signal()),true);
 assert.equal(parseArticleAddress('30023:'+key+':bad\n'),undefined);assert.equal(parseArticleAddress('30023:'+key+':a'.repeat(1100)),undefined);
 const other=await article('other',20,[['d','other']]);assert.equal(await resolveGenericRepost(await wrap(a,true),async()=>other,signal()),false);
});
test('AST based article plain preview preserves structure without media or raw HTML; URLs are allowlisted',async()=>{
 const a=await article('# Heading\n\n**bold** and *emphasis*\n\n[link](https://example.com/a)\n\n![alt](https://example.com/image.jpg)\n\n- first\n- second\n\n> quote\n\n```js\n<img onerror=x>\n```\n\n| A | B |\n|---|---|\n| x | y |\n\n<script>alert(1)</script>');
 const data=articleMarkdown(a);assert.equal(articleMarkdown(a),data);assert.equal(data.title,'Article');assert.match(data.plain,/Heading/);assert.match(data.plain,/bold and emphasis/);assert.match(data.plain,/link \(https:\/\/example.com\/a\)/);assert.match(data.plain,/画像: alt/);assert.doesNotMatch(data.plain,/image.jpg|<script>/);assert.match(data.plain,/• first/);assert.match(data.plain,/A \| B/);assert.match(data.plain,/<img onerror=x>/);
 for(const u of ['javascript:alert(1)','data:image/png,x','//example.com','https://a:b@example.com','https://example.com/\nx'])assert.equal(articleUrl(u),undefined);
 assert.equal(articleUrl('https://127.0.0.1/a',true),undefined);assert.equal(articleUrl('https://example.com/a',true),'https://example.com/a');
});
test('article payload keeps original mode and protects source; repository separates article display from normal posts',async()=>{
 const a=await article(),before=JSON.stringify(a),latest=repostPayload(a,'wss://relay.example'),fixed=repostPayload(a,'wss://relay.example','fixed');
 assert.equal(latest.kind,16);assert.equal(latest.content,'');assert.deepEqual(latest.tags,[['e',a.id,'wss://relay.example'],['a',addressKey(articleAddress(a)!),'wss://relay.example'],['p',key],['k','30023']]);
 assert.equal(fixed.tags.some(t=>t[0]==='a'),false);assert.equal(fixed.content,before);assert.equal(JSON.stringify(a),before);
 const protectedArticle=await article('protected',10,[['d','entry'],['-']]);assert.equal(repostPayload(protectedArticle,'wss://relay.example').content,'');assert.throws(()=>repostPayload(protectedArticle,'wss://relay.example','fixed'));
 const repo=new EventRepository(()=>undefined,async()=>a);try{const ref={id:a.id,expectedKind:30023 as const,purpose:'article' as const};assert.equal((await repo.get(ref,signal())).id,a.id);assert.equal(repo.peek(a.id),undefined);assert.equal(referenceMatches({...ref,purpose:'display'},a),false);}finally{repo.dispose();}
 const b=await article('other',10);assert.equal(latestArticle(a,b)?.id,[a.id,b.id].sort()[0]);assert.equal(latestArticle(a,await article('new',20))?.created_at,20);
});
test('persistent restore keeps fixed signed article and never freezes a coordinate to old cached evidence',async()=>{
 const a=await article(),follow=await signer.signEvent({kind:3,created_at:1,content:'',tags:[['p',key]]});
 for(const latest of [false,true]){const w=await wrap(a,latest);assert.equal(await resolveGenericRepost(w,latest?async()=>a:undefined,signal()),true);recordEventSource(w,'wss://relay.example');const packed=packCache(key,follow,Date.now(),[w])!;const restored=await validateCache(JSON.parse(JSON.stringify(packed)),key,signal());assert.equal(restored?.notes.length,latest?0:1);if(!latest)assert.equal(repostEvidence(restored!.notes[0])?.id,a.id);}
});

test('validated embedded article detail retains the safe relay hint for reposting',async()=>{const a=await article();const repo=new EventRepository(()=>undefined,async()=>{throw Error('must use embedded');});try{const result=await repo.get({id:a.id,expectedKind:30023,purpose:'article',relayHint:'wss://relay.example',embeddedEvent:JSON.stringify(a)},signal());assert.equal(eventSource(result),'wss://relay.example');}finally{repo.dispose();}});

test('coordinate refuses a known e snapshot belonging to a different article before lookup',async()=>{const a=await article(),other=await article('other',20,[['d','other']]),w=await wrap(a,true);let reads=0;assert.equal(await resolveGenericRepost(w,async()=>{reads++;return a;},signal(),()=>other),false);assert.equal(reads,0);});

import {commentPayload} from '../src/compose/comment';
import {composePayload} from '../src/compose/target';
import {resolveComposeTarget} from '../src/compose/resolve';
import {replyTarget} from '../src/post/reply';
import {directOwn} from '../src/replyFilter/data';
import {quotePresentation} from '../src/post/quote';
import {referencePresentation} from '../src/post/reference';
import {postPresentation} from '../src/post/presentation';
import {reactionReference,reactionTarget} from '../src/post/reaction';
import {reactionPayload} from '../src/reaction/events';
import {OwnReactionStore} from '../src/reaction/store';
import {zapTarget} from '../src/zap/data';
const writer=seckeySigner('a'.repeat(64));
test('article comments anchor direct parent to displayed version; nested reply preserves only the coordinate root',async()=>{
 const old=await article(),updated=await article('new',25),a=addressKey(articleAddress(old)!);
 const direct=await writer.signEvent({...await commentPayload('reply',{event:old,mode:'reply'},undefined,signal()),created_at:31});
 assert.deepEqual(direct.tags,[['A',a,''],['K','30023'],['P',key],['a',a,''],['e',old.id,'',key],['k','30023'],['p',key]]);
 const nested=await writer.signEvent({...await commentPayload('nested',{event:direct,mode:'reply'},async()=>updated,signal()),created_at:32});
 assert.deepEqual(nested.tags,[...direct.tags.slice(0,3),['e',direct.id,'',direct.pubkey],['k','1111'],['p',direct.pubkey]]);
 const known=(id:string)=>[old,direct].find(n=>n.id===id);
 assert.ok(supportedPost(direct,known)&&supportedPost(nested,known));
 assert.ok(directOwn(direct,key,known));assert.ok(!directOwn(nested,key,known));
 assert.equal(postPresentation(nested,key,undefined,known).state.header,'standard');
 const onlyA=await writer.signEvent({...direct,tags:direct.tags.filter(t=>t[0]!=='e')});
 assert.ok(directOwn(onlyA,key,id=>id===a?updated:undefined));
 const repo=new EventRepository(()=>undefined,async ref=>ref.coordinate?updated:old);
 try{
  assert.equal((await repo.get(replyTarget(direct)!,signal())).id,old.id);
  assert.equal((await repo.get(replyTarget(onlyA)!,signal())).id,updated.id);
  assert.ok(!referenceMatches(replyTarget(direct)!,updated));
  assert.ok(!referenceMatches(replyTarget(direct)!,{...old,tags:[['d','other']]}));
 }finally{repo.dispose();}
});
test('article quote round trips, wrapper operations target the article, fixed and latest stay distinct',async()=>{
 const old=await article(),updated=await article('new',25);
 for(const latest of [false,true]){
  const e=latest?updated:old;
  const wrapper=await writer.signEvent({...repostPayload(old,'wss://relay.example',latest?'latest':'fixed'),created_at:35});
  assert.ok(await resolveGenericRepost(wrapper,async()=>updated,signal()));
  const target=await resolveComposeTarget(wrapper,async()=>{throw Error('unexpected lookup');},signal(),'self');
  assert.equal(target.event.id,e.id);assert.equal(zapTarget(wrapper)?.pubkey,key);
  const body=composePayload('quote',wrapper.pubkey,{mode:'quote',...target,articleMode:repostTarget(wrapper)?.articleMode});
  const quote=await writer.signEvent({kind:1,...body,created_at:40});
  assert.match(body.content,latest?/nostr:naddr1/:/nostr:nevent1/);
  assert.equal(body.tags[0][1],latest?addressKey(articleAddress(old)!):old.id);
  assert.equal(replyTarget(quote),undefined);assert.equal(referencePresentation(quote).references.length,0);
  const ref=quotePresentation(quote).target!;
  assert.equal(referenceMatches({...ref,purpose:'reference'},updated),latest);
  assert.equal(postPresentation(quote,key,e).state.header,'directed');
 }
});
test('article reaction verifies author, ID and address before notification, detail and restore',async()=>{
 const e=await article(),newer=await article('next',15);
 const payload=reactionPayload(e,'🐰'),r=await writer.signEvent(payload);
 assert.deepEqual(payload.tags,[['e',e.id,'',key],['p',key,''],['k','30023'],['a',addressKey(articleAddress(e)!),'',key]]);
 const ref=reactionReference(r,key,()=>e)!;
 assert.ok(referenceMatches(ref,e)&&!referenceMatches(ref,newer));
 const wrong=await writer.signEvent({...payload,tags:payload.tags.map(t=>t[0]==='a'?['a','30023:'+key+':wrong']:t)});
 assert.equal(reactionTarget(wrong,key,()=>e),undefined);
 const store=new OwnReactionStore();store.configure(r.pubkey,'local');
 await store.accept([wrong]);assert.equal(store.latest(e.id,30023,e),undefined);assert.equal(store.known(e.id,30023,e).length,0);
 store.dispose();
});
