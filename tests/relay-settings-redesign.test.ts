import {relayDraft,relayDraftReducer} from '../src/account/relayDraft';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {seckeySigner} from '@rx-nostr/crypto';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {AccountController} from '../src/account/controller';
import {Preferences} from '../src/account/preferences';
import {editableRelays,relayTags,relayPublishTargets,validRelayEvent,type RelayMode} from '../src/account/relayPolicy';
import {serverRelays} from '../src/account/events';
import {CommunicationHistory,ERROR_MESSAGES,historyRelay} from '../src/communication/history';
import {CommunicationErrors} from '../src/components/CommunicationErrors';
import {RelayEditor} from '../src/components/RelayEditor';
import type {Note} from '../src/timeline/store';
import {verifiedEvent} from '../src/nostr/validation';
const signer=seckeySigner('1'.repeat(64)),other=seckeySigner('2'.repeat(64)),owner=await signer.getPublicKey(),otherKey=await other.getPublicKey();
const rows=[{url:'wss://old.example',read:true,write:true}],next=[{url:'wss://new.example',read:true,write:false},{url:'wss://write.example',read:false,write:true}];
const sign=(relays=next,time=1)=>signer.signEvent({kind:10002,created_at:time,content:'',tags:relayTags(relays)});
const tick=()=>new Promise<void>(r=>setImmediate(r));
async function fixture(memory=new Map<string,string>()){
 let current=owner,fail=false,remote:Note|undefined,accepted=true,extCalls=0,fetches=0,followQueries=0,fetchFail=false;
 const prefs=new Preferences({getItem:k=>memory.get(k)??null,setItem:(k,v)=>{if(fail)throw Error('quota');memory.set(k,v);},removeItem:k=>{memory.delete(k);}}),sent:Note[]=[],templates:any[]=[],applied:any[]=[];
 const extension={getPublicKey:async()=>current,getRelays:async()=>{extCalls++;return {'wss://extension.example':{read:true,write:true}};},signEvent:async(base:any)=>{templates.push(structuredClone(base));return signer.signEvent(base);}};
 const controller=new AccountController({preferences:prefs,provider:()=>extension,setRelays:r=>applied.push(structuredClone(r)),query:async(_key,kind)=>{if(kind===10002){fetches++;if(fetchFail)return {complete:false,responded:0,total:1};return {event:remote,complete:true,responded:1,total:1};}followQueries++;return {complete:true,responded:1,total:1};},publishRelays:async(e,urls)=>{sent.push(structuredClone(e));return {accepted,relays:urls.map((url,i)=>({url,status:accepted&&i===0?'accepted':'rejected'}))};}});
 return {controller,prefs,sent,templates,applied,memory,setRemote:(e?:Note)=>{remote=e;},accept:(b:boolean)=>{accepted=b;},fail:(b:boolean)=>{fail=b;},key:(key:string)=>{current=key;},extension,extCalls:()=>extCalls,fetches:()=>fetches,followQueries:()=>followQueries,fetchFail:(value:boolean)=>{fetchFail=value;}};
}
test('NIP65 parser/serializer round trip, duplicate markers merge, invalid/both-disabled edits reject, no relay-count cap',()=>{
 assert.deepEqual(relayTags([{url:'wss://both.example',read:true,write:true},{url:'wss://read.example',read:true,write:false},{url:'wss://write.example',read:false,write:true}]),[['r','wss://both.example'],['r','wss://read.example','read'],['r','wss://write.example','write']]);
 assert.throws(()=>editableRelays([{...rows[0],read:false,write:false}]),/両方/);assert.throws(()=>editableRelays([...rows,rows[0]]),/重複/);assert.throws(()=>editableRelays([{...rows[0],url:'https://bad.example'}]));assert.equal(editableRelays(Array.from({length:1000},(_,i)=>({...rows[0],url:`wss://r${i}.example`}))).length,1000);
 const parsed=serverRelays({tags:[['r','wss://dup.example','read'],['r','wss://dup.example/','write']]} as Note);assert.deepEqual(parsed.relays,[{url:'wss://dup.example',read:true,write:true}]);
});
test('migration defaults to app and retains manual/extension/default paths; save app is atomic, local-only and account-isolated',async()=>{
 const f=await fixture();f.prefs.save(owner,rows);await f.controller.login();assert.equal(f.controller.getSnapshot().relayMode,'app');assert.deepEqual(f.controller.getSnapshot().relays,rows);assert.equal(f.extCalls(),0);
 const old=f.controller.getSnapshot().relays;f.fail(true);assert.equal(await f.controller.saveRelaySettings('app',next),false);assert.equal(f.controller.getSnapshot().relays,old);f.fail(false);assert.equal(await f.controller.saveRelaySettings('app',next),true);assert.deepEqual(f.prefs.relayPolicy(owner)?.app,next);assert.equal(f.sent.length,0);assert.equal(f.templates.length,0);
 f.controller.logout();f.key(otherKey);await f.controller.login();assert.equal(f.controller.getSnapshot().relayMode,'app');assert.equal(f.controller.getSnapshot().source,'extension');assert.equal(f.prefs.relayPolicy(otherKey),undefined);f.key(owner);await f.controller.login();assert.deepEqual(f.controller.getSnapshot().relays,next);f.controller.dispose();
});
test('kind10002 selection/read is preview-only, unchanged valid list adopts with no signature/publication and app rows stay separate',async()=>{
 const f=await fixture();f.prefs.save(owner,rows);await f.controller.login();const event=await sign();f.setRemote(event);const before=f.controller.getSnapshot().relays;await f.controller.readServer();assert.equal(f.controller.getSnapshot().relays,before);assert.equal(f.controller.getSnapshot().relayMode,'app');assert.equal(await f.controller.saveRelaySettings('nip65',next),true);assert.equal(f.sent.length,0);assert.equal(f.templates.length,0);assert.equal(f.controller.getSnapshot().relayMode,'nip65');assert.deepEqual(f.prefs.relayPolicy(owner)?.app,rows);
 const count=f.applied.length;assert.equal(await f.controller.saveRelaySettings('nip65',next),true);assert.equal(f.applied.length,count);assert.equal(await f.controller.saveRelaySettings('app',rows),true);assert.deepEqual(f.controller.getSnapshot().relays,rows);assert.equal(f.prefs.relayPolicy(owner)?.event?.id,event.id);f.controller.dispose();
});
test('new kind10002 signs exact empty content/r tags before publishing, positive partial OK commits, no extra protocol kinds',async()=>{
 const f=await fixture();f.prefs.save(owner,rows);await f.controller.login();assert.equal(await f.controller.saveRelaySettings('nip65',next),true);assert.equal(f.templates.length,1);assert.equal(f.templates[0].kind,10002);assert.equal(f.templates[0].content,'');assert.deepEqual(f.templates[0].tags,relayTags(next));assert.deepEqual(f.sent[0].tags,f.templates[0].tags);assert.equal(await verifiedEvent(f.sent[0]),true);assert.equal(f.controller.getSnapshot().relayMode,'nip65');assert.deepEqual(f.prefs.relayPolicy(owner)?.app,rows);assert.ok(f.controller.getSnapshot().relaySaveResult?.relays.some(r=>r.status==='rejected'));f.controller.dispose();
});
test('all-failed publication retains old settings/draft and retries exact signature and ID',async()=>{
 const f=await fixture();await f.controller.login();const old=f.controller.getSnapshot().relays;f.accept(false);assert.equal(await f.controller.saveRelaySettings('nip65',next),false);assert.equal(f.controller.getSnapshot().relays,old);assert.equal(f.controller.getSnapshot().relayMode,'app');assert.match(f.controller.getSnapshot().relaySaveError!,/公開/);f.accept(true);assert.equal(await f.controller.saveRelaySettings('nip65',next),true);assert.equal(f.templates.length,1);assert.deepEqual(f.sent[0],f.sent[1]);f.controller.dispose();
});
test('after positive OK local-storage failure is distinct; retry commits without resigning or republishing',async()=>{
 const f=await fixture();await f.controller.login();const old=f.controller.getSnapshot().relays;f.fail(true);assert.equal(await f.controller.saveRelaySettings('nip65',next),false);assert.equal(f.controller.getSnapshot().relays,old);assert.match(f.controller.getSnapshot().relaySaveError!,/公開済み/);f.fail(false);assert.equal(await f.controller.saveRelaySettings('nip65',next),true);assert.equal(f.sent.length,1);assert.equal(f.templates.length,1);f.controller.dispose();
});
test('signature rejection/tampering and concurrent duplicate saves never change active relays',async()=>{
 const f=await fixture();await f.controller.login();const old=f.controller.getSnapshot().relays;f.extension.signEvent=async()=>{throw Error('denied');};assert.equal(await f.controller.saveRelaySettings('nip65',next),false);assert.match(f.controller.getSnapshot().relaySaveError!,/署名/);assert.equal(f.sent.length,0);assert.equal(f.controller.getSnapshot().relays,old);
 f.extension.signEvent=async base=>({...await signer.signEvent(base),content:'tampered'});assert.equal(await f.controller.saveRelaySettings('nip65',next),false);assert.equal(f.sent.length,0);
 f.extension.signEvent=async base=>{f.templates.push(base);await tick();return signer.signEvent(base);};const result=await Promise.all([f.controller.saveRelaySettings('nip65',next),f.controller.saveRelaySettings('nip65',next)]);assert.deepEqual(result,[true,false]);assert.equal(f.sent.length,1);f.controller.dispose();
});
test('valid cached NIP65 restores selected source; failure/missing without cache never silently changes source or app snapshot',async()=>{
 const f=await fixture();f.prefs.saveRelayPolicy(owner,{version:1,mode:'nip65',app:rows,event:await sign()});f.fetchFail(true);await f.controller.login();await tick();assert.equal(f.controller.getSnapshot().relayMode,'nip65');assert.deepEqual(f.controller.getSnapshot().relays,next);assert.deepEqual(f.controller.getSnapshot().appRelays,rows);assert.equal(f.controller.getSnapshot().server.status,'error');assert.ok(f.controller.getSnapshot().server.event);f.controller.dispose();
 const missing=await fixture();missing.prefs.saveRelayPolicy(owner,{version:1,mode:'nip65',app:rows,event:{...await sign(),sig:'0'.repeat(128)}});await missing.controller.login();await tick();assert.equal(missing.controller.getSnapshot().relayMode,'nip65');assert.deepEqual(missing.controller.getSnapshot().relays,[]);assert.equal(missing.controller.getSnapshot().server.event,undefined);missing.controller.dispose();
});
test('newest verified cached event wins against older fetched list, cancelled saves cannot populate next account',async()=>{
 const f=await fixture(),event=await sign(next,30);f.prefs.saveRelayPolicy(owner,{version:1,mode:'app',app:rows,event});f.setRemote(await sign(rows,10));await f.controller.login();await f.controller.readServer();assert.equal(f.controller.getSnapshot().server.event?.id,event.id);
 let release!:(v:Note)=>void;f.extension.signEvent=()=>new Promise(r=>{release=r;});const save=f.controller.saveRelaySettings('nip65',rows);await tick();assert.ok(release);f.controller.logout();release(await sign(rows));await save;assert.equal(f.sent.length,0);assert.equal(f.controller.getSnapshot().pubkey,undefined);f.controller.dispose();
});
test('NIP65 validation rejects wrong author/kind/id/signature/expiry and all-invalid r tags',async()=>{
 const event=await sign();assert.equal((await validRelayEvent(event,owner))?.id,event.id);for(const invalid of [{...event,pubkey:otherKey},{...event,kind:1},{...event,id:'0'.repeat(64)},{...event,sig:'0'.repeat(128)},await signer.signEvent({kind:10002,created_at:1,content:'',tags:[['expiration','1']]}),await signer.signEvent({kind:10002,created_at:1,content:'',tags:[['r','javascript:bad']]})])assert.equal(await validRelayEvent(invalid,owner),undefined);
 const targets=relayPublishTargets(Array.from({length:100},(_,i)=>({url:`wss://old${i}.example`,read:true,write:true})),Array.from({length:100},(_,i)=>({url:`wss://new${i}.example`,read:true,write:true})));assert.equal(targets.length,12);assert.ok(targets.some(v=>v.includes('old')));assert.ok(targets.some(v=>v.includes('new')));
});
test('history aggregates within ten seconds, limits to fifty, isolates accounts, sanitizes URLs and survives reload/clear/failure',()=>{
 const memory=new Map<string,unknown>(),storage={load:(k:string)=>memory.get(k),save:(k:string,v:unknown)=>{memory.set(k,structuredClone(v));}},history=new CommunicationHistory(storage);history.configure(owner);
 history.add(owner,'req-rejected','wss://user:secret@relay.example/private/token?access_token=secret#token','timeline');history.add(owner,'req-rejected','wss://relay.example/other','timeline');assert.equal(history.getSnapshot().length,1);assert.equal(history.getSnapshot()[0].count,2);assert.equal(historyRelay('wss://user:pass@relay.example/path?q=secret'),'wss://relay.example');
 for(let i=0;i<60;i++)history.add(owner,'connection',`wss://r${i}.example`);assert.equal(history.getSnapshot().length,50);history.flush();assert.ok(!JSON.stringify(memory.get(owner)).includes('secret'));history.configure(otherKey);assert.equal(history.getSnapshot().length,0);history.add(owner,'send-rejected');assert.equal(history.getSnapshot().length,0);history.configure(owner);assert.equal(history.getSnapshot().length,50);history.clear();assert.equal(history.getSnapshot().length,0);history.dispose();
 const failed=new CommunicationHistory({load:()=>{throw Error('denied');},save:()=>{throw Error('quota');}});failed.configure(owner);failed.add(owner,'fetch-timeout');failed.flush();assert.equal(failed.getSnapshot().length,1);failed.dispose();
});
test('history ignores arbitrary saved payload fields and unknown error strings; UI is collapsed, ordered below Save',async()=>{
 const history=new CommunicationHistory({load:()=>[{time:Date.now(),code:'connection',source:'connection',count:1,body:'secret',sig:'secret',relay:'wss://relay.example/?token=secret'},{time:Date.now(),code:'secret',source:'connection'}],save:()=>{}});history.configure(owner);assert.equal(history.getSnapshot().length,1);assert.ok(!JSON.stringify(history.getSnapshot()).includes('secret'));
 const html=renderToStaticMarkup(createElement(CommunicationErrors,{history,connections:[]}));assert.match(html,/<details class="communication-history">/);assert.doesNotMatch(html,/<details[^>]* open/);assert.match(html,/履歴を消去/);assert.match(html,/リレー接続/);
 const f=await fixture();await f.controller.login();const editor=renderToStaticMarkup(createElement(RelayEditor,{controller:f.controller,state:f.controller.getSnapshot(),connections:[],onCancel:()=>{}}));assert.ok(editor.indexOf('relay-source')<editor.indexOf('relay-rows'));assert.ok(editor.indexOf('relay-editor__add')<editor.indexOf('relay-editor__actions'));assert.ok(editor.indexOf('relay-editor__actions')<editor.indexOf('communication-history'));assert.match(editor,/type="radio" name="relay-source" checked=""/);assert.match(editor,/キャンセル/);f.controller.dispose();history.dispose();
});

test('draft reducer separates source rows and pending URL input; sync never overwrites dirty edits and Cancel restores committed state',async()=>{
 const f=await fixture();f.prefs.save(owner,rows);await f.controller.login();const state=f.controller.getSnapshot();let draft=relayDraft(state);draft=relayDraftReducer(draft,{type:'input',value:'wss://app-draft.example'});draft=relayDraftReducer(draft,{type:'select',mode:'nip65'});assert.equal(draft.rows.nip65,undefined);assert.equal(draft.input.nip65,'');draft=relayDraftReducer(draft,{type:'input',value:'wss://nip-draft.example/'});draft=relayDraftReducer(draft,{type:'add'});assert.equal(draft.rows.nip65?.[0].url,'wss://nip-draft.example');draft=relayDraftReducer(draft,{type:'sync',mode:'nip65',rows:next});assert.equal(draft.rows.nip65?.[0].url,'wss://nip-draft.example');draft=relayDraftReducer(draft,{type:'select',mode:'app'});assert.equal(draft.input.app,'wss://app-draft.example');assert.deepEqual(draft.rows.app,rows);draft=relayDraftReducer(draft,{type:'add'});assert.equal(draft.rows.app.length,2);draft=relayDraftReducer(draft,{type:'input',value:'wss://app-draft.example/'});draft=relayDraftReducer(draft,{type:'add'});assert.match(draft.error!,/既に/);assert.deepEqual(f.controller.getSnapshot().relays,rows);const applied=f.applied.length;f.controller.cancelRelayEditing();draft=relayDraftReducer(draft,{type:'reset',state});assert.deepEqual(draft,relayDraft(state));assert.equal(f.sent.length,0);assert.equal(f.applied.length,applied);f.controller.dispose();
});

test('busy publication configuration guards prevent competing signing and do not publish on failed identity checks',async()=>{
 const f=await fixture();await f.controller.login();f.extension.getPublicKey=async()=>otherKey;const before=f.controller.getSnapshot().relays;assert.equal(await f.controller.saveRelaySettings('nip65',next),false);assert.equal(f.templates.length,0);assert.equal(f.sent.length,0);assert.equal(f.controller.getSnapshot().pubkey,undefined);f.controller.dispose();
 const prefs=new Preferences({getItem:()=>null,setItem:()=>{},removeItem:()=>{}});const account=new AccountController({preferences:prefs,provider:()=>({getPublicKey:async()=>owner}),setRelays:()=>{},query:async()=>({complete:true,responded:1,total:1}),canConfigureRelays:()=>false});await account.login();assert.equal(await account.saveRelaySettings('app',next),false);assert.match(account.getSnapshot().relaySaveError!,/処理の終了/);account.dispose();
});

test('same settings and write-only edits never refetch follows, and clearing history never changes the configuration',async()=>{
 const f=await fixture();f.prefs.save(owner,rows);await f.controller.login();await tick();const count=f.followQueries(),calls=f.applied.length;assert.equal(await f.controller.saveRelaySettings('app',rows),true);assert.equal(f.followQueries(),count);assert.equal(f.applied.length,calls);assert.equal(await f.controller.saveRelaySettings('app',[{...rows[0],write:false}]),true);assert.equal(f.followQueries(),count);assert.equal(f.applied.length,calls+1);f.controller.errors.add(owner,'fetch-timeout');f.controller.errors.clear();assert.equal(f.applied.length,calls+1);f.controller.dispose();
});
