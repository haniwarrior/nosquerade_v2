import test from 'node:test';import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';import {seckeySigner} from '@rx-nostr/crypto';
import {packCache,validateCache,type TimelineCache} from '../src/persistence/data';
import {packInbox,validateInbox} from '../src/persistence/inbox';
import {TimelineDatabase} from '../src/persistence/database';import {TimelinePersistence} from '../src/persistence/controller';
import {TimelineStore,type Note} from '../src/timeline/store';import type {AccountController} from '../src/account/controller';
import {npub} from '../src/account/nip07';
const self=seckeySigner('1'.repeat(64)),other=seckeySigner('3'.repeat(64)),owner=await self.getPublicKey();
const root=await self.signEvent({kind:1,created_at:1,content:'parent',tags:[]}),follow=await self.signEvent({kind:3,created_at:1,content:'',tags:[]});
const reply=(i=2,content='reply')=>other.signEvent({kind:1,created_at:i,content,tags:[['e',root.id,'','reply'],['p',owner]]});
const signal=()=>new AbortController().signal,settings={scope:'all' as const,includeOwn:true};
function store(){const s=new TimelineStore(0,[]);s.reset(false,owner);s.setReplyFilter(owner,[],settings);s.rememberReplyParent(root);return s;}
test('inbox-only shown/pending persist independently of home, reopen IDB, revalidate and merge without duplicates',async()=>{
 const s=store(),first=await reply(),second=await reply(3);s.setFeedTab('inbox');s.setAtTop(true);s.receiveInbox(first);s.setAtTop(false);s.receiveInbox(second);assert.equal(s.getSnapshot().notes.length,0);assert.equal(s.getSnapshot().inboxPendingCount,1);
 const factory=new IDBFactory(),db=new TimelineDatabase(()=>factory);const p=new TimelinePersistence(db,5),account={getSnapshot:()=>({pubkey:owner,follow:{event:follow,verifiedAt:Date.now()}}),subscribe:()=>()=>{}} as unknown as AccountController;p.bind(account,s);await p.flush();
 const raw=await db.read(owner,signal()) as TimelineCache;assert.equal(raw.notes.length,0);assert.equal(raw.inbox?.notes.length,2);assert.equal(raw.inbox?.parents.length,1);p.dispose();
 const reopen=new TimelineDatabase(()=>factory),fresh=store(),restored=await validateCache(await reopen.read(owner,signal()),owner,signal());assert.equal(restored?.inbox?.notes.length,2);fresh.restoreInbox(owner,restored!.inbox!.notes,restored!.inbox!.parents);fresh.receiveInbox(first);fresh.setFeedTab('inbox');assert.equal(fresh.getSnapshot().inboxNotes?.length,2);assert.equal(fresh.getSnapshot().notes.length,0);
 fresh.restoreInbox('f'.repeat(64),[await reply(4)],[root]);assert.equal(fresh.inboxEvents().length,2);fresh.reset(false,'f'.repeat(64));assert.equal(fresh.inboxEvents().length,0);assert.equal(await validateCache(raw,'f'.repeat(64),signal()),undefined);reopen.close();
});
test('invalid or missing parent proof never restores replies; corrupt signatures/expiry/size are refused without losing home cache',async()=>{
 const n=await reply(),known=(id:string)=>id===root.id?root:undefined,c=packCache(owner,follow,Date.now(),[],undefined,known,[n])!;
 assert.equal((await validateCache(c,owner,signal()))?.inbox?.notes.length,1);
 const missing=await validateCache({...c,inbox:{notes:[n],parents:[]}},owner,signal());assert.equal(missing?.inbox?.notes.length,0);
 for(const invalid of [{...n,sig:'0'.repeat(128)},await other.signEvent({kind:1,created_at:2,content:'expired',tags:[...n.tags,['expiration','1']]})])assert.equal((await validateInbox({notes:[invalid],parents:[root]},owner,signal()))?.notes.length,0);
 const huge={notes:Array(101).fill(n),parents:[root]};const result=await validateCache({...c,inbox:huge},owner,signal());assert.ok(result);assert.equal(result.inbox,undefined);
 const abort=new AbortController();abort.abort();assert.equal(await validateInbox(c.inbox,owner,abort.signal),undefined);
 const mention=await other.signEvent({kind:1,created_at:3,content:npub(owner),tags:[['p',owner]]}),noise=await other.signEvent({kind:1,created_at:4,content:'p only',tags:[['p',owner]]});assert.deepEqual(packInbox(owner,[mention,noise],()=>undefined).notes,[mention]);
});
test('cache caps 100 and total 2MiB including proofs, preserves original events and old v1 records',async()=>{
 const events:Note[]=[];for(let i=0;i<110;i++)events.push(await reply(i+2));const known=(id:string)=>id===root.id?root:undefined;const packed=packInbox(owner,[...events,events[0]],known);assert.equal(packed.notes.length,100);assert.equal(packed.parents.length,1);assert.equal(packed.notes[0],events[109]);
 const big:Note[]=[];for(let i=0;i<40;i++)big.push(await reply(i+2,'字'.repeat(19000)));const limited=packInbox(owner,big,known);assert.ok(new TextEncoder().encode(JSON.stringify(limited)).length<=2*1024*1024);assert.ok(limited.notes.length<40);assert.ok(limited.notes.length>0);
 const old=packCache(owner,follow,Date.now(),[])!;assert.ok(await validateCache(old,owner,signal()));assert.equal(old.inbox,undefined);
});
test('inbox changes trigger throttled saves; failed writes retain shown/pending and existing saved data',async()=>{
 const s=store();let raw=packCache(owner,follow,Date.now(),[])!,writes=0;const storage={read:async()=>raw,write:async(value:TimelineCache)=>{writes++;raw=value;},remove:async()=>{},close:()=>{}};
 const p=new TimelinePersistence(storage,5),account={getSnapshot:()=>({pubkey:owner,follow:{event:follow,verifiedAt:1}}),subscribe:()=>()=>{}} as unknown as AccountController;
 // A stable recent verifiedAt allows capture while home remains empty.
 const verifiedAt=Date.now();account.getSnapshot=(()=>({pubkey:owner,follow:{event:follow,verifiedAt}})) as AccountController['getSnapshot'];p.bind(account,s);s.receiveInbox(await reply());await new Promise(r=>setTimeout(r,30));assert.equal(writes,1);assert.equal(raw.inbox?.notes.length,1);
 storage.write=async()=>{throw Error('quota');};s.receiveInbox(await reply(3));await p.flush();assert.equal(raw.inbox?.notes.length,1);assert.equal(s.inboxEvents().length,2);p.dispose();
});
