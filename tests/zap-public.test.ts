import test from 'node:test';import assert from 'node:assert/strict';import {IDBFactory} from 'fake-indexeddb';
import {inspectPublicReceipt,checkPublicProof,publicZapClaim} from '../src/zap/publicReceipt';import {PublicZapDatabase,PUBLIC_ZAP_LIMITS} from '../src/zap/publicDatabase';
import {ZapReceiptStore} from '../src/zap/receiptStore';import {Preferences} from '../src/account/preferences';import type {AccountController} from '../src/account/controller';import {upsertZapRecord} from '../src/zap/history';import {publicFixture,proofMemory} from './zap-public-fixture';
const signal=()=>new AbortController().signal;
const wait=async(fn:()=>unknown)=>{for(let i=0;i<800;i++){if(fn())return;await new Promise(r=>setTimeout(r,3));}throw Error('timeout');};
function account(owner:string){let state={pubkey:owner,method:'nip07',relaysReady:true,relays:[{url:'wss://read.example',read:true,write:true}]};const listeners=new Set<()=>void>();return {api:{getSnapshot:()=>state,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>listeners.delete(fn);}} as unknown as AccountController,switch:(key:string)=>{state={...state,pubkey:key};listeners.forEach(fn=>fn());}};}
function prefs(){const data=new Map<string,string>();return {data,preferences:new Preferences({getItem:key=>data.get(key)??null,setItem:(key,v)=>{data.set(key,v);},removeItem:key=>{data.delete(key);}})};}
test('public proof accepts signed k-less comment, P-less, kind1111 and single zap override without local history',async()=>{
 for(const options of [{},{missingK:true,comment:true,missingP:true},{kind:1111 as const,missingK:true},{override:true},{old:true}]){const f=await publicFixture(options),proof=await inspectPublicReceipt(f.receipt,f.owner,f.ports,signal());const c=await checkPublicProof(proof,f.owner);assert.equal(c.target,f.target.id);assert.equal(c.kind,f.target.kind);assert.equal(proof.source,'current-public');assert.equal(c.amount,21000);assert.equal(f.lookups(),2);}
});
test('public proof rejects forged receipt, another sender, hash or preimage mismatch before URL/target lookups',async()=>{
 const f=await publicFixture();const badHash=await f.sign(f.receipt.tags.map(t=>t[0]==='description'?['description',JSON.stringify({...f.request,tags:f.request.tags,content:'tampered'})]:t));
 for(const receipt of [{...f.receipt,id:'0'.repeat(64)},badHash,await f.sign(f.receipt.tags.map(t=>t[0]==='preimage'?['preimage','00'.repeat(32)]:t)),await f.sign([...f.receipt.tags,['P',f.owner]])])await assert.rejects(inspectPublicReceipt(receipt,f.owner,f.ports,signal()));
 await assert.rejects(inspectPublicReceipt(f.receipt,'b'.repeat(64),f.ports,signal()));const forgedP=await f.sign(f.receipt.tags.map(t=>t[0]==='P'?['P','b'.repeat(64)]:t));await assert.rejects(inspectPublicReceipt(forgedP,'b'.repeat(64),f.ports,signal()));assert.equal(f.lookups(),0);
 // Valid alternate signed request with an invoice still bound to the original raw JSON.
 const changed=await f.sender.signEvent({kind:9734,created_at:f.request.created_at,tags:f.request.tags,content:'another comment'}),receipt=await f.sign(f.receipt.tags.map(t=>t[0]==='description'?['description',JSON.stringify(changed)]:t));await assert.rejects(publicZapClaim(receipt,f.owner),/description hash/);
});
test('current provider, endpoint and signed target recipient must match; missing posts/metadata stay unconfirmed',async()=>{
 const f=await publicFixture();for(const ports of [{...f.ports,target:async()=>({...f.target,pubkey:f.owner})},{...f.ports,target:async()=>{throw Error('not found');}},{...f.ports,recipient:async()=>undefined},{...f.ports,recipient:async()=>({profile:f.profile,info:{...f.info,nostrPubkey:f.owner}})},{...f.ports,recipient:async()=>({profile:f.profile,info:{...f.info,endpoint:'https://changed.example/pay'}})}])await assert.rejects(inspectPublicReceipt(f.receipt,f.owner,ports,signal()));
 const profile=await f.recipient.signEvent({kind:0,created_at:f.profile.created_at,tags:f.profile.tags,content:JSON.stringify({lud16:'changed@wallet.example'})});await assert.rejects(inspectPublicReceipt(f.receipt,f.owner,{...f.ports,recipient:async()=>({profile,info:f.info})},signal()));
});
test('public expiry, ambiguous tags, missing lnurl and unsupported targets fail closed',async()=>{
 const f=await publicFixture();for(const patch of [f.receipt.tags.concat([['expiration','1']]),f.receipt.tags.concat([['e',f.target.id]]),f.receipt.tags.concat([['a','30023:x:y']])])await assert.rejects(publicZapClaim(await f.sign(patch),f.owner));
 const request=await f.sender.signEvent({kind:9734,created_at:f.request.created_at,content:f.request.content,tags:f.request.tags.filter(t=>t[0]!=='lnurl')});await assert.rejects(publicZapClaim(await f.sign(f.receipt.tags.map(t=>t[0]==='description'?['description',JSON.stringify(request)]:t)),f.owner));
});
test('no-history Store discovers, persists and restores offline in a fresh browser instance; local history unchanged',async()=>{
 const f=await publicFixture(),m=proofMemory(),p=prefs(),a=account(f.owner);let calls=0;let store=new ZapReceiptStore(a.api,p.preferences,async(_owner,records,_s,d)=>{calls++;assert.equal(records.length,0);assert.ok(d?.sender);return {events:[f.receipt,f.receipt],complete:true};},{...f.ports,storage:m.storage});
 try{await wait(()=>store.confirmed(f.target.id,1));assert.equal(calls,1);assert.equal(m.writes(),1);assert.deepEqual(p.preferences.zapHistory(f.owner),[]);store.dispose();
 const dbRows=structuredClone([...m.rows]);const fresh=proofMemory();for(const [key,rows]of dbRows)fresh.rows.set(key,rows);store=new ZapReceiptStore(a.api,p.preferences,async()=>{throw Error('offline');},{...f.ports,target:async()=>{throw Error('no network restore');},recipient:async()=>{throw Error('no network restore');},storage:fresh.storage});await wait(()=>store.confirmed(f.target.id,1));assert.equal(store.confirmed(f.target.id,1111),false);
 }finally{store.dispose();}
});
test('visible #e supplement finds P-less receipt, only once per foreground and <=10 IDs',async()=>{
 const f=await publicFixture({missingP:true}),m=proofMemory(),a=account(f.owner),p=prefs();let calls=0;
 const store=new ZapReceiptStore(a.api,p.preferences,async(_o,_r,_s,d)=>{calls++;return {events:d?.targets?.includes(f.target.id)?[f.receipt]:[],complete:true};},{...f.ports,storage:m.storage});
 try{await wait(()=>calls===1&&!store.getSnapshot().checking);for(let i=0;i<100;i++)store.seeTarget(i===0?f.target.id:i.toString(16).padStart(64,'0'));await wait(()=>store.confirmed(f.target.id,1));assert.equal(calls,2);for(let i=0;i<10;i++)store.seeTarget(f.target.id);await new Promise(r=>setTimeout(r,20));assert.equal(calls,2);}finally{store.dispose();}
});
test('a local request mismatch never falls back to public verification',async()=>{
 const f=await publicFixture(),m=proofMemory(),p=prefs(),a=account(f.owner);upsertZapRecord(p.preferences,f.record);let checked=0;
 const store=new ZapReceiptStore(a.api,p.preferences,async()=>({events:[f.receipt],complete:true}),{storage:m.storage,target:async()=>{checked++;return f.target;},recipient:f.ports.recipient});
 try{await wait(()=>!store.getSnapshot().checking&&store.getSnapshot().revision>2);assert.equal(store.confirmed(f.target.id,1),false);assert.equal(checked,0);assert.equal(m.writes(),0);}finally{store.dispose();}
});
test('save failure keeps public unconfirmed and local proof intact; invalid persisted flags are ignored',async()=>{
 const f=await publicFixture(),m=proofMemory(),p=prefs(),a=account(f.owner);m.fail();
 const store=new ZapReceiptStore(a.api,p.preferences,async()=>({events:[f.receipt],complete:true}),{...f.ports,storage:m.storage});
 try{await wait(()=>f.lookups()===2&&!store.getSnapshot().checking);assert.equal(store.confirmed(f.target.id,1),false);assert.deepEqual(p.preferences.zapHistory(f.owner),[]);}finally{store.dispose();}
 const proof=await inspectPublicReceipt(f.receipt,f.owner,f.ports,signal());m.fail(false);m.rows.set(f.owner,[{...proof,verified:true,receipt:{...proof.receipt,sig:'0'.repeat(128)}} as any]);const restored=new ZapReceiptStore(a.api,p.preferences,async()=>({events:[],complete:false}),{...f.ports,storage:m.storage});try{await wait(()=>restored.getSnapshot().revision>2);assert.equal(restored.confirmed(f.target.id,1),false);}finally{restored.dispose();}
});
test('account switch, suspend and late async results cannot cross account boundaries',async()=>{
 const f=await publicFixture(),m=proofMemory(),p=prefs(),a=account(f.owner);let resolve!:(v:any)=>void,oldSignal!:AbortSignal;
 const store=new ZapReceiptStore(a.api,p.preferences,(_o,_r,s)=>{oldSignal=s;return new Promise(r=>{resolve=r;});},{...f.ports,storage:m.storage});
 try{await wait(()=>!!resolve);a.switch('b'.repeat(64));assert.ok(oldSignal.aborted);resolve({events:[f.receipt],complete:true});await new Promise(r=>setTimeout(r,30));assert.equal(store.confirmed(f.target.id,1),false);assert.equal(m.writes(),0);store.suspend();assert.equal(store.getSnapshot().checking,false);}finally{store.dispose();}
});
test('IndexedDB evidence is bounded, account-separated, age-independent and durable across instances',async()=>{
 const f=await publicFixture({old:true}),proof=await inspectPublicReceipt(f.receipt,f.owner,f.ports,signal()),factory=new IDBFactory();let db=new PublicZapDatabase(()=>factory,1000,'test-zap');try{
 const kept=await db.write(f.owner,[proof]);assert.equal(kept.length,1);db.close();db=new PublicZapDatabase(()=>factory,1000,'test-zap');assert.equal((await db.read(f.owner)as any[]).length,1);assert.equal((await db.read('b'.repeat(64))as any[]).length,0);
 const rows=Array.from({length:250},(_,i)=>({...proof,observedAt:Date.now()-i,receipt:{...proof.receipt,id:i.toString(16).padStart(64,'0')}}));const bounded=await db.write(f.owner,rows);assert.ok(bounded.length<=PUBLIC_ZAP_LIMITS.count);assert.ok(new TextEncoder().encode(JSON.stringify(bounded)).length<=PUBLIC_ZAP_LIMITS.bytes);
 }finally{db.close();}
 const missing=new PublicZapDatabase(()=>undefined);await assert.rejects(missing.write(f.owner,[proof]));missing.close();
});

test('background target lookup does not occupy UI preview queue and shares in-flight event IDs',async()=>{
 const {EventRepository}=await import('../src/nostr/repository'),f=await publicFixture(),jobs=new Map<string,(v:any)=>void>();let calls=0;
 const repo=new EventRepository(()=>undefined,ref=>{calls++;return new Promise(r=>jobs.set(ref.id!,r));});const a=new AbortController(),b=new AbortController(),id='c'.repeat(64);
 try{const background=repo.getBackground({id:f.target.id},a.signal),foreground=repo.getPreview({id},b.signal);await wait(()=>jobs.size===2);assert.equal(calls,2);const shared=repo.get({id:f.target.id},new AbortController().signal);await new Promise(r=>setTimeout(r,5));assert.equal(calls,2);jobs.get(f.target.id)!(f.target);jobs.get(id)!({...f.target,id});await Promise.all([background,foreground,shared]);}finally{repo.dispose();}
});
test('public failure/missing responses never clear an existing local proof, and multiple public Zaps remain deduplicated',async()=>{
 const {receiptFixture}=await import('./zap-receipt-fixture'),local=await receiptFixture(),f=await publicFixture(),m=proofMemory(),p=prefs(),a=account(f.owner);m.fail();upsertZapRecord(p.preferences,{...local.record,receipt:local.receipt});let calls=0;
 const store=new ZapReceiptStore(a.api,p.preferences,async()=>{calls++;return {events:[f.receipt,f.receipt],complete:false};},{...f.ports,storage:m.storage});try{await wait(()=>calls===1&&!store.getSnapshot().checking);assert.equal(store.confirmed(local.target.id,1),true);assert.equal((p.preferences.zapHistory(f.owner)as any[])[0].receipt.id,local.receipt.id);}finally{store.dispose();}
 const fresh=prefs(),second=await publicFixture(),memory=proofMemory();const publicStore=new ZapReceiptStore(a.api,fresh.preferences,async()=>({events:[f.receipt,second.receipt,f.receipt],complete:true}),{...f.ports,storage:memory.storage});try{await wait(()=>memory.writes()===2&&!publicStore.getSnapshot().checking);assert.equal(memory.rows.get(f.owner)?.length,2);assert.equal(publicStore.confirmed(f.target.id,1),true);publicStore.suspend();publicStore.resume();await wait(()=>!publicStore.getSnapshot().checking);assert.equal(publicStore.confirmed(f.target.id,1),true);}finally{publicStore.dispose();}
});
test('IndexedDB concurrent inserts preserve both proofs and global bounds include other accounts',async()=>{
 const f=await publicFixture(),g=await publicFixture(),a=await inspectPublicReceipt(f.receipt,f.owner,f.ports,signal()),b=await inspectPublicReceipt(g.receipt,g.owner,g.ports,signal()),factory=new IDBFactory(),db=new PublicZapDatabase(()=>factory,1000,'global-zap');try{
 await Promise.all([db.write(f.owner,[a]),db.write(f.owner,[b])]);assert.equal((await db.read(f.owner)as any[]).length,2);
 for(let ownerIndex=0;ownerIndex<3;ownerIndex++){const key=String(ownerIndex+1).repeat(64),rows=Array.from({length:110},(_,i)=>({...a,owner:key,observedAt:Date.now()-i,receipt:{...a.receipt,id:i.toString(16).padStart(64,'0')}}));await db.write(key,rows);}
 const all=(await Promise.all([f.owner,'1'.repeat(64),'2'.repeat(64),'3'.repeat(64)].map(key=>db.read(key))))as any[][];assert.ok(all.flat().length<=200);assert.ok(new TextEncoder().encode(JSON.stringify(all.flat())).length<=PUBLIC_ZAP_LIMITS.totalBytes+10);
 }finally{db.close();}
});

test('public receipt without optional preimage is accepted; signed provider assertion remains required',async()=>{const f=await publicFixture(),receipt=await f.sign(f.receipt.tags.filter(t=>t[0]!=='preimage'));const proof=await inspectPublicReceipt(receipt,f.owner,f.ports,signal());assert.equal((await checkPublicProof(proof,f.owner)).requestId,f.request.id);});
