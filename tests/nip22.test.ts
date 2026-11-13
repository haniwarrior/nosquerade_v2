import test from 'node:test';import assert from 'node:assert/strict';import {seckeySigner} from '@rx-nostr/crypto';import {renderToStaticMarkup} from 'react-dom/server';import {createElement} from 'react';
import {commentThread,referenceMatches,supportedComment} from '../src/post/comment';import {replyTarget} from '../src/post/reply';import {postPresentation} from '../src/post/presentation';import {PostCard} from '../src/components/PostCard';import {DetailController} from '../src/detail/controller';import {EventRepository} from '../src/nostr/repository';import {TimelineStore,type Note} from '../src/timeline/store';import {packCache,validateCache} from '../src/persistence/data';import {mergeUserPosts,verifiedUserPosts} from '../src/user/pageCache';import {npub} from '../src/account/nip07';
const signer=seckeySigner('1'.repeat(64)),other=seckeySigner('2'.repeat(64)),key=await signer.getPublicKey(),author=await other.getPublicKey();
const note=(tags:string[][]=[],kind=1,content='本文',created_at=10)=>signer.signEvent({kind,tags,content,created_at});
const root=await other.signEvent({kind:1,tags:[],content:'起点',created_at:1});
const tags=(parent:Note=root)=>[['E',root.id,'wss://root.example',root.pubkey],['K','1'],['P',root.pubkey],['e',parent.id,'wss://parent.example',parent.pubkey],['k',String(parent.kind)],['p',parent.pubkey]];
const tick=()=>new Promise<void>(r=>setImmediate(r));
test('NIP22 parses separate root and direct parent; NIP10 is unchanged; untrusted hints are discarded',async()=>{
 const a=await note(tags(),1111),b=await note(tags(a),1111);assert.equal(replyTarget(a)?.id,root.id);assert.equal(replyTarget(b)?.expectedKind,1111);assert.equal(replyTarget(b)?.expectedAuthor,key);assert.equal(commentThread(b)?.root.id,root.id);assert.equal(referenceMatches(replyTarget(b)!,a),true);assert.equal(referenceMatches(replyTarget(a)!,root),true);
 const badHints=tags();badHints[0][2]='ws://localhost';badHints[3][2]='javascript:bad';const c=await note(badHints,1111);assert.equal(replyTarget(c)?.relayHint,undefined);assert.equal(commentThread(c)?.root.relayHint,undefined);
 const legacy=await note([['e',root.id,'','root',author]]);assert.equal(replyTarget(legacy)?.id,root.id);assert.equal(commentThread(legacy),undefined);
});
test('missing, duplicate, malformed or contradictory scope tags fail closed; p mentions do not displace the explicit parent',async()=>{
 const base=tags();for(const name of ['E','K','P','e','k','p']){assert.equal(commentThread({kind:1111,tags:base.filter(t=>t[0]!==name)}),undefined,name+' missing');assert.equal(commentThread({kind:1111,tags:[...base,base.find(t=>t[0]===name)!]}),undefined,name+' duplicate');}
 for(const [name,value]of [['K','30023'],['k','7'],['K','01'],['E','bad'],['P','bad'],['e','bad'],['p','bad']]){const modified=base.map(t=>t[0]===name?[name,value,...t.slice(2)]:t);assert.equal(commentThread({kind:1111,tags:modified}),undefined,name);}
 for(const scope of ['A','I','a','i'])assert.equal(commentThread({kind:1111,tags:[...base,[scope,'x']]}),undefined);
 const conflicting=structuredClone(base);conflicting[0][3]=key;assert.equal(commentThread({kind:1111,tags:conflicting}),undefined);
 const extra=[...base,['p',key]];assert.equal(commentThread({kind:1111,tags:extra})?.parent.expectedAuthor,author);extra[3]=extra[3].slice(0,3);assert.equal(commentThread({kind:1111,tags:extra}),undefined);
 assert.equal(commentThread({kind:1111,tags:base,id:root.id}),undefined);assert.equal(commentThread({kind:1111,tags:[null]}),undefined);
});
test('parent/root kind, author, thread and ID mismatches are rejected on resolution and known-event checks',async()=>{
 const a=await note(tags(),1111),b=await note(tags(a),1111),ref=replyTarget(b)!;
 for(const wrong of [{...a,kind:1},{...a,pubkey:author},{...a,id:root.id},{...a,tags:tags().map(t=>t[0]==='E'?['E','f'.repeat(64),'',author]:t)}])assert.equal(referenceMatches(ref,wrong),false);
 assert.equal(supportedComment(b,id=>id===a.id?{...a,pubkey:author}:undefined),false);
 assert.equal(supportedComment(b,id=>id===root.id?{...root,kind:30023}:undefined),false);
 const legacy=await note([['e',root.id,'','root',author]]);const mixed=await note(tags(legacy),1111);assert.equal(referenceMatches(replyTarget(mixed)!,legacy),true);assert.equal(referenceMatches(replyTarget(mixed)!,{...legacy,tags:[]}),false);
});
test('directed header uses parent identity, not arbitrary p tags; Mention/Reply coexist and full detail body shares the card',async()=>{
 const c=await note([...tags(),['p',key]],1111,'こんにちは nostr:'+npub(key));assert.equal(postPresentation(c,author,undefined,id=>id===root.id?root:undefined).state.header,'directed');assert.equal(postPresentation(c,key).mention,true);
 const pOnly=await note([...tags(),['p',key]],1111);assert.equal(postPresentation(pOnly,key).state.header,'standard');
 const html=renderToStaticMarkup(createElement(PostCard,{note:c,detail:true,onReply:()=>{},viewer:author,truncate:false}));assert.match(html,/↩︎ Reply/);assert.match(html,/@ Mention/);assert.match(html,/post-card--detail/);assert.match(html,/post-card__footer/);assert.doesNotMatch(html,/中間部分を省略しました/);
});
test('one detail modal traverses mixed NIP10/NIP22 ancestors, preserves history/cycles, validates each consumer of shared cached IDs',async()=>{
 const a=await note([['e',root.id,'','root',author]]),b=await note(tags(a),1111),c=await note(tags(b),1111);const known=new Map([root,a,b,c].map(n=>[n.id,n]));let calls=0;const repo=new EventRepository(id=>known.get(id),async()=>{calls++;throw Error('unexpected');});const detail=new DetailController(repo.get);
 detail.open(replyTarget(c)!,c.id);await tick();assert.equal(detail.getSnapshot().note?.id,b.id);detail.follow(replyTarget(b)!);await tick();assert.equal(detail.getSnapshot().note?.id,a.id);detail.follow(replyTarget(a)!);await tick();assert.equal(detail.getSnapshot().note?.id,root.id);detail.back();await tick();assert.equal(detail.getSnapshot().note?.id,a.id);detail.follow({id:c.id,expectedKind:1111});assert.match(detail.getSnapshot().message!,/循環/);detail.close();assert.equal(detail.getSnapshot().open,false);assert.equal(calls,0);
 await assert.rejects(repo.get({...replyTarget(c)!,expectedAuthor:author},new AbortController().signal));repo.dispose();
});
test('shared fetch still validates concurrent callers and ignores late results after close',async()=>{
 const a=await note(tags(),1111);let finish!:(n:Note)=>void,calls=0;const repo=new EventRepository(()=>undefined,async()=>{calls++;return new Promise<Note>(r=>finish=r);});const controller=new AbortController(),good=repo.getPreview({id:a.id,expectedKind:1111,expectedAuthor:key},controller.signal),bad=repo.getPreview({id:a.id,expectedKind:1111,expectedAuthor:author},controller.signal);const rejected=assert.rejects(bad);await tick();finish(a);assert.equal((await good).id,a.id);await rejected;assert.equal(calls,1);repo.dispose();
 let late!:(n:Note)=>void;const detail=new DetailController(async()=>new Promise(r=>late=r));detail.open({id:a.id,expectedKind:1111},root.id);detail.close();late(a);await tick();assert.equal(detail.getSnapshot().open,false);
});
test('NIP22 shares 100-event history/pending budgets and persistent restoration validation without a schema change',async()=>{
 const store=new TimelineStore(200,[]);for(let i=0;i<105;i++){const c=await note(tags(),i%2?1111:1,'n'+i,i+1);store.receive(c);store.receive(c);}assert.equal(store.getSnapshot().notes.length,100);store.setAtTop(false);const fresh=await note(tags(),1111,'new',1010);store.receive(fresh);assert.equal(store.getSnapshot().pendingCount,1);store.revealPending();assert.equal(store.getSnapshot().notes[0].id,fresh.id);
 const follow=await signer.signEvent({kind:3,created_at:1,content:'',tags:[['p',key]]}),c=await note(tags(),1111);const packed=packCache(key,follow,Date.now(),[c,c])!;assert.equal(packed.version,1);assert.equal(packed.notes.length,1);const validated=await validateCache(packed,key,new AbortController().signal);assert.equal(validated?.notes[0].id,c.id);
 for(const invalid of [{...c,content:'tamper'},await note(tags().filter(t=>t[0]!=='K'),1111),await note([...tags(),['expiration','1']],1111)]){const value={...packed,notes:[invalid]};assert.equal((await validateCache(value,key,new AbortController().signal))?.notes.length,0);}
 assert.equal(mergeUserPosts(key,[c,c,await note([['K','30023']],1111)]).length,1);assert.equal((await verifiedUserPosts(key,[c,{...c,sig:'0'.repeat(128)}],new AbortController().signal)).length,1);
});

import {indexedDB} from 'fake-indexeddb';import {TimelineDatabase} from '../src/persistence/database';import {verifiedEvent} from '../src/nostr/validation';
test('IndexedDB v1 keeps existing kind1 records and roundtrips supported kind1111; expired, future, oversized and bad signatures are not restored',async()=>{
 const db=new TimelineDatabase(()=>indexedDB,500,'nip22-test'),follow=await signer.signEvent({kind:3,created_at:1,content:'',tags:[['p',key]]}),a=await note(),c=await note(tags(),1111);try{
 const old=packCache(key,follow,Date.now(),[a])!;await db.write(old);assert.equal((await validateCache(await db.read(key,new AbortController().signal),key,new AbortController().signal))?.notes[0].id,a.id);
 const next=packCache(key,follow,Date.now(),[a,c])!;await db.write(next);assert.equal((await validateCache(await db.read(key,new AbortController().signal),key,new AbortController().signal))?.notes.length,2);
 for(const bad of [{...c,sig:'0'.repeat(128)},{...c,id:'f'.repeat(64)},await note(tags(),1111,'future',Math.floor(Date.now()/1000)+1000),await note(tags(),1111,'x'.repeat(66000))]){assert.equal(await verifiedEvent(bad),false);assert.equal((await validateCache({...next,notes:[bad]},key,new AbortController().signal))?.notes.length,0);}
 }finally{db.close();}
});
test('late fetched parent contradiction removes an invalid comment without issuing any network work',async()=>{
 const badTags=tags().map(t=>t[0]==='e'?['e',root.id,'',key]:t); // direct parent disagrees with root author
 assert.equal(commentThread({kind:1111,tags:badTags}),undefined);
 const fakeRootId='f'.repeat(64),orphan=await note([['E',fakeRootId,'',author],['K','1'],['P',author],['e',root.id,'',author],['k','1'],['p',author]],1111);const store=new TimelineStore(100,[]);let known:Note|undefined;store.setReactionOwner(key,id=>id===root.id?known:undefined);store.receive(orphan);assert.equal(store.getSnapshot().notes.length,1);known=root;store.revalidateReactions();assert.equal(store.getSnapshot().notes.length,0);
});
