import {test} from 'node:test';import assert from 'node:assert/strict';import {seckeySigner} from '@rx-nostr/crypto';
import {ComposerController} from '../src/compose/controller';import {repostPayload,protectedEvent} from '../src/compose/repost';import {recordEventSource} from '../src/nostr/eventSource';import {Preferences} from '../src/account/preferences';import {EventRepository} from '../src/nostr/repository';import type {Note} from '../src/timeline/store';import type {Publish} from '../src/nostr/publish';import type {AccountState} from '../src/account/controller';
const tick=()=>new Promise(r=>setImmediate(r));const other=seckeySigner('2'.repeat(64));
async function original(tags:string[][]=[],content='original'){const e=await other.signEvent({kind:1,content,tags,created_at:Math.floor(Date.now()/1000)-1});recordEventSource(e,'wss://received.example');return e;}
async function fixture(publish:Publish=async()=>({accepted:true,relays:[]})){
 const signer=seckeySigner('1'.repeat(64)),owner=await signer.getPublicKey();let state:AccountState={pubkey:owner,busy:false,source:'manual',relays:[{url:'wss://write.example',read:false,write:true},{url:'wss://read.example',read:true,write:false}],follow:{status:'ready',keys:[]},server:{status:'idle'}},signs=0;
 const memory=new Map<string,string>(),preferences=new Preferences({getItem:k=>memory.get(k)??null,setItem:(k,v)=>{memory.set(k,v);},removeItem:k=>{memory.delete(k);}}),listeners=new Set<()=>void>();
 const account={getSnapshot:()=>state,subscribe:(fn:()=>void)=>{listeners.add(fn);return ()=>listeners.delete(fn);}},extension={getPublicKey:async()=>state.pubkey!,signEvent:async(e:any)=>{signs++;return signer.signEvent(e);}};
 const composer=new ComposerController(account,()=>extension,publish,{preferences});return {composer,preferences,owner,extension,signer,signs:()=>signs,memory,change:(patch:Partial<AccountState>)=>{state={...state,...patch};listeners.forEach(fn=>fn());}};
}
test('NIP18 requires hint, p and unmodified full event; exact NIP70 tag only',async()=>{
 const e=await original(),before=JSON.stringify(e),base=repostPayload(e,'wss://relay.example',undefined,false);assert.equal(base.kind,6);assert.equal(base.content,before);assert.deepEqual(base.tags,[['e',e.id,'wss://relay.example'],['p',e.pubkey]]);assert.equal(JSON.stringify(e),before);
 for(const invalid of [undefined,'ws://localhost','wss://127.0.0.1','javascript:alert(1)'])assert.throws(()=>repostPayload(e,invalid));
 assert.equal(repostPayload(await original([['-']]),'wss://relay.example').content,'');for(const tags of [[['-','']], [['-','bad']]]){const value=await original(tags);assert.equal(protectedEvent(value),false);assert.notEqual(repostPayload(value,'wss://relay.example',undefined,false).content,'');}
});
test('off sends one kind6, ignores duplicate operations, keeps composer draft/target and does not complete form',async()=>{
 const sent:Note[]=[];const f=await fixture(async(e,u)=>{sent.push(e);assert.deepEqual(u,['wss://write.example']);await tick();return {accepted:true,relays:[]};}),e=await original();f.composer.setDraft('draft');f.composer.setTarget({mode:'quote',event:e});await Promise.all([f.composer.repost(e,async()=>e),f.composer.repost(e,async()=>e),f.composer.send()]);assert.equal(sent.length,1);assert.equal(sent[0].kind,6);assert.equal(f.signs(),1);assert.equal(f.composer.getSnapshot().draft,'draft');assert.equal(f.composer.getSnapshot().target?.mode,'quote');assert.equal(f.composer.getSnapshot().completed,0);assert.equal(f.composer.getSnapshot().busy,false);f.composer.dispose();
});
test('broadcast waits for repost OK; original signature/data preserved; auxiliary failure is silent',async()=>{
 const e=await original(),before=JSON.stringify(e),order:number[]=[];let release!:(v:any)=>void;const f=await fixture(async(value,urls)=>{assert.deepEqual(urls,['wss://write.example']);order.push(value.kind);if(value.kind===6)return new Promise(r=>release=r);assert.deepEqual(value,e);return {accepted:false,relays:[]};});f.composer.setBroadcast(true);const job=f.composer.repost(e,async()=>e);for(let i=0;i<50&&!release;i++)await tick();assert.deepEqual(order,[6]);release({accepted:true,relays:[]});await job;assert.deepEqual(order,[6,1]);assert.equal(f.signs(),1);assert.equal(JSON.stringify(e),before);assert.equal(f.composer.getSnapshot().repostError,undefined);assert.equal((f.composer.lastBroadcastResult as any).accepted,false);f.composer.dispose();
});
test('protected repost is empty and never broadcast, irrespective of setting',async()=>{
 for(const broadcast of [false,true]){const sent:Note[]=[],f=await fixture(async e=>{sent.push(e);return {accepted:true,relays:[]};}),e=await original([['-']]);f.composer.setBroadcast(broadcast);await f.composer.repost(e,async()=>e);assert.equal(sent.length,1);assert.equal(sent[0].content,'');assert.equal(f.composer.getSnapshot().repostError,undefined);assert.equal(f.composer.getSnapshot().broadcast,broadcast);f.composer.dispose();}
});
test('all-failed retries preserve signature; changed target is signed anew; no broadcast after rejection',async()=>{
 const sent:Note[]=[],f=await fixture(async e=>{sent.push(e);return {accepted:false,relays:[]};}),a=await original(),b=await original([],'other');f.composer.setBroadcast(true);await f.composer.repost(a,async()=>a);assert.ok(f.composer.getSnapshot().repostError);await f.composer.repost(a,async()=>a);assert.equal(sent[0].id,sent[1].id);assert.equal(f.signs(),1);await f.composer.repost(b,async()=>b);assert.equal(f.signs(),2);assert.notEqual(sent[2].id,sent[0].id);assert.ok(sent.every(e=>e.kind===6));f.composer.dispose();
});
test('kind6 uses embedded validated original/cache; missing hints, wrong kind/id/sig, expiry and lookup failures never send',async()=>{
 const sent:Note[]=[],f=await fixture(async e=>{sent.push(e);return {accepted:true,relays:[]};}),e=await original(),wrap=await other.signEvent({kind:6,content:JSON.stringify(e),tags:[['e',e.id,'wss://hint.example']],created_at:1});let reads=0;const repo=new EventRepository(()=>undefined,async()=>{reads++;return e;});f.composer.setEmptyRepostContent(false);await f.composer.repost(wrap,repo.getPreview);assert.equal(reads,0);assert.deepEqual(JSON.parse(sent[0].content),e);assert.equal(sent[0].tags[0][1],e.id);
 const noHint=await other.signEvent({kind:1,content:'no hint',tags:[],created_at:1});await f.composer.repost(noHint,repo.getPreview);assert.match(f.composer.getSnapshot().repostError!,/ヒント/);
 for(const event of [{...e,content:'tampered'},wrap,{...e,kind:0},await original([['expiration','1']])])await f.composer.repost(event,async()=>{throw Error('lookup failed');});assert.equal(sent.length,1);repo.dispose();f.composer.dispose();
});
test('settings isolated and restored, malformed values default off, save error does not show success',async()=>{
 const f=await fixture(),a=f.owner,b='b'.repeat(64);assert.equal(f.composer.getSnapshot().broadcast,false);f.composer.setBroadcast(true);assert.equal(f.preferences.broadcast(a),true);f.change({pubkey:b});assert.equal(f.composer.getSnapshot().broadcast,false);f.change({pubkey:undefined});assert.equal(f.composer.getSnapshot().broadcast,false);f.change({pubkey:a});assert.equal(f.composer.getSnapshot().broadcast,true);f.memory.set('nosquerade:repost-broadcast:'+b,'"true"');assert.equal(f.preferences.broadcast(b),false);
 f.preferences.saveBroadcast=()=>{throw Error('quota');};f.composer.setBroadcast(false);assert.equal(f.composer.getSnapshot().broadcast,true);assert.match(f.composer.getSnapshot().error!,/保存できません/);assert.equal(f.preferences.images(a).quality,2);f.composer.dispose();
});
test('account/write change cancels late lookup/signature/publish and prevents broadcast',async()=>{
 const e=await original();for(const phase of ['lookup','sign','publish']){let release!:(value:any)=>void,sent=0,signal:AbortSignal|undefined;const f=await fixture(async(_e,_u,s)=>{sent++;signal=s;return phase==='publish'?new Promise(r=>release=r):{accepted:true,relays:[]};});f.composer.setBroadcast(true);
 if(phase==='sign')f.extension.signEvent=()=>new Promise(r=>release=r);
 const wrapper=await other.signEvent({kind:6,content:'',tags:[['e',e.id,'wss://hint.example']],created_at:1});const job=f.composer.repost(phase==='lookup'?wrapper:e,()=>new Promise(r=>release=r));for(let i=0;i<50&&!release;i++)await tick();assert.ok(release);f.change({pubkey:'b'.repeat(64)});release(phase==='lookup'?e:phase==='sign'?await f.signer.signEvent(repostPayload(e,'wss://received.example')):{accepted:true,relays:[]});await job;assert.equal(sent,phase==='publish'?1:0);assert.equal(f.composer.getSnapshot().repostError,undefined);assert.equal(f.composer.getSnapshot().broadcast,false);if(signal)assert.equal(signal.aborted,true);f.composer.dispose();}
});
test('rejected or tampered extension signature never publishes; later explicit retry is possible',async()=>{
 let sent=0;const f=await fixture(async()=>{sent++;return {accepted:true,relays:[]};}),e=await original();f.extension.signEvent=async()=>{throw Error('denied');};await f.composer.repost(e,async()=>e);assert.ok(f.composer.getSnapshot().repostError);f.extension.signEvent=async base=>({...await f.signer.signEvent(base),content:'changed'});await f.composer.repost(e,async()=>e);assert.equal(sent,0);f.composer.dispose();
});
test('broadcast transport exception stays auxiliary and write change cancels remaining work',async()=>{
 const e=await original();let calls=0;const f=await fixture(async value=>{calls++;if(value.kind===1)throw Error('network');return {accepted:true,relays:[]};});f.composer.setBroadcast(true);await f.composer.repost(e,async()=>e);assert.equal(calls,2);assert.equal(f.composer.getSnapshot().repostError,undefined);assert.ok(f.composer.lastBroadcastResult instanceof Error);f.composer.dispose();
 let release!:(v:any)=>void,sent=0,signal:AbortSignal|undefined;const g=await fixture(async(_e,_u,s)=>{sent++;signal=s;return new Promise(r=>release=r);});g.composer.setBroadcast(true);const job=g.composer.repost(e,async()=>e);for(let i=0;i<50&&!release;i++)await tick();g.change({relays:[{url:'wss://new.example',read:true,write:true}]});assert.equal(signal?.aborted,true);release({accepted:true,relays:[]});await job;assert.equal(sent,1);assert.equal(g.composer.getSnapshot().busy,false);assert.equal(g.composer.lastBroadcastResult,undefined);g.composer.dispose();
});
test('repost leaves attachment metadata for later normal submission intact',async()=>{
 const signer=seckeySigner('1'.repeat(64)),owner=await signer.getPublicKey(),e=await original(),sent:Note[]=[],extension={getPublicKey:async()=>owner,signEvent:(base:any)=>signer.signEvent(base)};
 const composer=new ComposerController({getSnapshot:()=>({pubkey:owner,relays:[{url:'wss://write.example',write:true}]}),subscribe:()=>()=>{}} as any,()=>extension,async event=>{sent.push(event);return {accepted:true,relays:[]};},{prepare:async()=>new Blob(['image'],{type:'image/jpeg'}),upload:async()=>({url:'https://media.example/file.jpg',hash:'a'.repeat(64),type:'image/jpeg',size:5})});
 composer.setDraft('draft');await composer.uploadFiles([new File(['image'],'photo.jpg',{type:'image/jpeg'})]);const before=composer.getSnapshot().draft;await composer.repost(e,async()=>e);assert.equal(composer.getSnapshot().draft,before);await composer.send();assert.deepEqual(sent.map(v=>v.kind),[6,1]);assert.equal(sent[1].tags[0][0],'imeta');assert.equal(sent[1].content,before);composer.dispose();
});

test('supported Comment sends kind16 e/p/k, retries the signed ID, broadcasts only after OK; outer wrapper resolves same target',async()=>{
 const key=await other.getPublicKey(),root='a'.repeat(64),comment=await other.signEvent({kind:1111,created_at:2,content:'comment',tags:[['E',root,'',key],['K','1'],['P',key],['e',root,'',key],['k','1'],['p',key]]});recordEventSource(comment,'wss://received.example');
 const sent:Note[]=[];let accepted=false;const f=await fixture(async e=>{sent.push(e);return {accepted,relays:[]};});try{f.composer.setBroadcast(true);await f.composer.repost(comment,async()=>comment);assert.equal(sent.length,1);assert.equal(sent[0].kind,16);assert.deepEqual(sent[0].tags,[['e',comment.id,'wss://received.example'],['p',key],['k','1111']]);assert.equal(sent[0].content,JSON.stringify(comment));accepted=true;await f.composer.repost(comment,async()=>comment);assert.equal(sent[1].id,sent[0].id);assert.equal(f.signs(),1);assert.deepEqual(sent.map(e=>e.kind),[16,16,1111]);}finally{f.composer.dispose();}
});
test('protected Comment kind16 never embeds or broadcasts; external Comment cannot be sent',async()=>{
 const key=await other.getPublicKey(),root='a'.repeat(64),tags=[['E',root,'',key],['K','1'],['P',key],['e',root,'',key],['k','1'],['p',key],['-']],comment=await other.signEvent({kind:1111,created_at:2,content:'protected',tags});recordEventSource(comment,'wss://received.example');
 const sent:Note[]=[],f=await fixture(async e=>{sent.push(e);return {accepted:true,relays:[]};});try{f.composer.setBroadcast(true);await f.composer.repost(comment,async()=>comment);assert.equal(sent.length,1);assert.equal(sent[0].kind,16);assert.equal(sent[0].content,'');assert.deepEqual(sent[0].tags[2],['k','1111']);const external=await other.signEvent({kind:1111,created_at:2,content:'external',tags:[['I','#topic'],['K','#'],['i','#topic'],['k','#']]});await f.composer.repost(external,async()=>external);assert.equal(sent.length,1);assert.ok(f.composer.getSnapshot().repostError);}finally{f.composer.dispose();}
});

test('article latest and fixed reposts preserve semantics, signed retry and post-OK broadcast',async()=>{
 const article=await other.signEvent({kind:30023,created_at:2,content:'# Article',tags:[['d','entry'],['title','Title']]});recordEventSource(article,'wss://received.example');
 for(const mode of ['latest','fixed'] as const){const sent:Note[]=[];let accepted=false;const f=await fixture(async e=>{sent.push(e);return {accepted,relays:[]};});try{f.composer.setBroadcast(true);await f.composer.repost(article,async()=>article,mode);assert.equal(sent.length,1);assert.equal(sent[0].kind,16);assert.equal(sent[0].tags.some(t=>t[0]==='a'),mode==='latest');assert.equal(sent[0].content,mode==='fixed'?JSON.stringify(article):'');assert.deepEqual(sent[0].tags.find(t=>t[0]==='k'),['k','30023']);assert.deepEqual(sent[0].tags.find(t=>t[0]==='p'),['p',article.pubkey]);accepted=true;await f.composer.repost(article,async()=>article,mode);assert.equal(sent[0].id,sent[1].id);assert.equal(f.signs(),1);assert.deepEqual(sent.map(e=>e.kind),[16,16,30023]);assert.deepEqual(sent[2],article);}finally{f.composer.dispose();}}
});
test('article fixed wrapper keeps fixed mode; protected latest never embeds/broadcasts, fixed refuses; oversize refuses before signing',async()=>{
 const {resolveGenericRepost}=await import('../src/nostr/genericReposts');const article=await other.signEvent({kind:30023,created_at:2,content:'# Article',tags:[['d','entry']]});recordEventSource(article,'wss://received.example');const wrapper=await other.signEvent({kind:16,created_at:3,content:JSON.stringify(article),tags:[['e',article.id,'wss://received.example'],['p',article.pubkey],['k','30023']]});assert.equal(await resolveGenericRepost(wrapper,undefined,new AbortController().signal),true);
 const sent:Note[]=[],f=await fixture(async e=>{sent.push(e);return {accepted:true,relays:[]};});try{await f.composer.repost(wrapper,async()=>article);assert.equal(sent[0].tags.some(t=>t[0]==='a'),false);assert.equal(sent[0].content,JSON.stringify(article));
 const p=await other.signEvent({kind:30023,created_at:2,content:'protected',tags:[['d','protected'],['-']]});recordEventSource(p,'wss://received.example');f.composer.setBroadcast(true);await f.composer.repost(p,async()=>p);assert.equal(sent.length,2);assert.equal(sent[1].content,'');await f.composer.repost(p,async()=>p,'fixed');assert.equal(sent.length,2);assert.ok(f.composer.getSnapshot().repostError);
 const huge=await other.signEvent({kind:30023,created_at:2,content:'"'.repeat(40000),tags:[['d','large']]});recordEventSource(huge,'wss://received.example');const signs=f.signs();await f.composer.repost(huge,async()=>huge,'fixed');assert.equal(f.signs(),signs);assert.equal(sent.length,2);assert.ok(f.composer.getSnapshot().repostError);
 }finally{f.composer.dispose();}
});

for(const protectedSource of [false,true])for(const empty of [true,false])for(const broadcast of [false,true]){
 test(`kind6 protected=${protectedSource} empty=${empty} broadcast=${broadcast}`,async()=>{
  const sent:Note[]=[],f=await fixture(async e=>{sent.push(e);return {accepted:true,relays:[]};});
  const e=await original(protectedSource?[['-']]:[]),before=JSON.stringify(e);
  f.composer.setEmptyRepostContent(empty);f.composer.setBroadcast(broadcast);
  await f.composer.repost(e,async()=>e);
  assert.deepEqual(sent.map(n=>n.kind),broadcast&&!protectedSource?[6,1]:[6]);
  assert.equal(sent[0].content,protectedSource||empty?'':before);
  assert.deepEqual(sent[0].tags,[['e',e.id,'wss://received.example'],['p',e.pubkey]]);
  if(sent[1])assert.deepEqual(sent[1],e);
  assert.equal(JSON.stringify(e),before);
  const state=f.composer.getSnapshot();
  assert.equal(state.repostError,undefined);assert.equal(state.emptyRepostContent,empty);assert.equal(state.broadcast,broadcast);
  f.composer.dispose();
 });
}

test('empty repost content defaults on, restores both values per owner and handles storage errors',async()=>{
 const f=await fixture(),b='b'.repeat(64),value=()=>f.composer.getSnapshot().emptyRepostContent;
 assert.equal(value(),true);
 f.composer.setEmptyRepostContent(false);assert.equal(f.preferences.emptyRepostContent(f.owner),false);
 f.change({pubkey:b});assert.equal(value(),true);
 f.composer.setEmptyRepostContent(false);f.composer.setEmptyRepostContent(true);
 assert.equal(f.memory.get('nosquerade:empty-repost-content:'+b),'true');
 f.change({pubkey:f.owner});assert.equal(value(),false);
 f.change({pubkey:undefined});assert.equal(value(),true);
 f.change({pubkey:b});assert.equal(value(),true);
 f.preferences.saveEmptyRepostContent=()=>{throw Error('quota');};
 f.composer.setEmptyRepostContent(false);assert.equal(value(),true);
 assert.match(f.composer.getSnapshot().emptyRepostContentError!,/保存できません/);
 f.composer.dispose();
});

test('re-repost snapshots before lookup and re-signs only for a different payload on retry',async()=>{
 const sent:Note[]=[],f=await fixture(async e=>{sent.push(e);return {accepted:false,relays:[]};});
 const e=await original(),wrap=await other.signEvent({kind:6,content:'',tags:[['e',e.id,'wss://hint.example']],created_at:1});
 const job=f.composer.repost(wrap,async()=>e);
 f.composer.setEmptyRepostContent(false);await job;
 assert.equal(sent[0].content,'');assert.equal(sent[0].tags[0][1],e.id);
 await f.composer.repost(wrap,async()=>e);
 assert.equal(sent[1].content,JSON.stringify(e));assert.notEqual(sent[1].id,sent[0].id);
 f.composer.setBroadcast(true);await f.composer.repost(wrap,async()=>e);
 assert.equal(sent[2].id,sent[1].id);assert.equal(f.signs(),2);
 f.composer.setEmptyRepostContent(true);await f.composer.repost(wrap,async()=>e);
 assert.equal(sent[3].content,'');assert.equal(f.signs(),3);f.composer.dispose();
});

test('kind16 retains full reaction JSON regardless of the kind6 option',async()=>{
 const e=await other.signEvent({kind:7,content:'+',tags:[['e',(await original()).id]],created_at:1});
 for(const empty of [true,false]){
  const base=repostPayload(e,'wss://relay.example',undefined,empty);
  assert.equal(base.kind,16);assert.equal(base.content,JSON.stringify(e));
 }
});
