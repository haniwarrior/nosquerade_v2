import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './preference-fixture';
import {validPreference} from '../src/preferenceSync/event';
import {parseSettings} from '../src/preferenceSync/data';
import {seckeySigner} from '@rx-nostr/crypto';

const custom={shortcode:'cat',url:'https://example.org/cat.png',coordinate:'30030:'+'2'.repeat(64)+':cats'};
for(const noss of [false,true])test('public allowlist and account signer '+(noss?'NossKey':'NIP-07'),async()=>{
 const f=await fixture(noss);
 f.account.setYaminabe(true);f.composer.setKotatsu(true);f.composer.setDraft('secret');f.composer.setDefaultReaction({...custom,title:'secret'} as any);
 f.memory.set('low-rating','secret');f.memory.set('private-bookmarks','secret');
 assert.ok(!f.calls.includes(30078));assert.equal(f.flags.signs,0);
 assert.equal(await f.sync.run('save'),'設定を保存しました');
 const e=f.sent[0];assert.ok(await validPreference(e,f.owner));
 assert.deepEqual(e.tags,[['d','nosquerade_preference']]);assert.deepEqual(f.destinations,[['wss://write.example']]);
 assert.deepEqual(Object.keys(JSON.parse(e.content)).sort(),['relayMode','appRelays','privateSave','includeClientTag','emptyRepostContent','broadcast','defaultReaction','defaultSats','warningSats','customEmojiLoaded','replyScope','replyIncludeOwn','mentionScope','mentionIncludeOwn','replyWithComment','mediaServer','imageQuality'].sort());
 assert.ok(!e.content.includes('secret'));assert.deepEqual(JSON.parse(e.content).defaultReaction,custom);
 assert.equal(f.flags.signs,1);assert.ok(!f.calls.includes(30078));
 f.flags.accept=false;assert.match((await f.sync.run('save'))!,/失敗/);
});
test('restore and round trip all 17 settings including inactive app relays and emoji sets',async()=>{
 const f=await fixture();
 f.events.set(10002,await f.signer.signEvent({kind:10002,created_at:1,content:'',tags:[['r','wss://nip65.example']]}));
 f.events.set(10030,await f.signer.signEvent({kind:10030,created_at:1,content:'',tags:[['a','30030:'+f.owner+':test']]}));
 f.events.set(30030,await f.signer.signEvent({kind:30030,created_at:1,content:'',tags:[['d','test'],['emoji','dog','https://example.org/dog.png']]}));
 const data={relayMode:'nip65',appRelays:[{url:'wss://next.example',read:true,write:true}],privateSave:false,
  includeClientTag:false,emptyRepostContent:false,broadcast:true,defaultReaction:custom,defaultSats:51,warningSats:99,customEmojiLoaded:true,
  replyScope:'own',replyIncludeOwn:false,mentionScope:'following',mentionIncludeOwn:false,replyWithComment:true,mediaServer:'https://nostr.download',imageQuality:4};
 f.composer.setDraft('preserve');f.composer.setKotatsu(true);
 await f.remote({...data,kotatsu:false,draft:'evil',mute:['secret'],bookmarks:[],appRelays:[{...data.appRelays[0],key:'secret'}]});
 assert.equal(await f.sync.run('restore'),'設定を復元しました');
 assert.equal(f.account.getSnapshot().relays[0].url,'wss://nip65.example');
 assert.deepEqual(f.preferences.manual(f.owner).relays,data.appRelays);
 assert.equal(f.composer.getSnapshot().draft,'preserve');assert.equal(f.composer.getSnapshot().kotatsu,true);
 assert.equal(f.emoji.getSnapshot().sets,1);assert.deepEqual(f.calls.filter(k=>k!==3),[30078,10002,10030,30030]);
 assert.equal(f.sent.length,0);await f.sync.run('save');
 assert.deepEqual(JSON.parse(f.sent[0].content),data);
 await f.remote({relayMode:'app'});await f.sync.run('restore');
 assert.deepEqual(f.account.getSnapshot().relays,data.appRelays);assert.ok(f.emoji.loaded());
 const n=f.flags.changes;await f.remote({customEmojiLoaded:false});await f.sync.run('restore');
 assert.equal(f.flags.changes,n);assert.equal(f.emoji.loaded(),false);assert.deepEqual(f.preferences.customEmojiEvents(f.owner),[]);
 assert.deepEqual(f.composer.getSnapshot().defaultReaction,custom);
});
test('partial reads, invalid fields, omission, emoji failure, persistence failure',async()=>{
 const f=await fixture();
 f.flags.complete=false;f.flags.responded=0;
 await f.remote({replyScope:'none',includeClientTag:'false',warningSats:0,defaultSats:37,mediaServer:'https://evil.example',imageQuality:0,appRelays:[{}],unknown:1});
 assert.match((await f.sync.run('restore'))!,/一部/);
 assert.deepEqual(f.composer.getSnapshot().replyFilter,{scope:'none',includeOwn:true});
 assert.equal(f.composer.getSnapshot().includeClientTag,true);assert.equal(f.composer.getSnapshot().images.quality,2);
 assert.deepEqual(f.zap.getSnapshot().settings,{defaultSats:37,warningSats:1000});
 await f.remote({customEmojiLoaded:true,broadcast:true});assert.match((await f.sync.run('restore'))!,/絵文字/);
 assert.equal(f.composer.getSnapshot().broadcast,true);
 f.preferences.saveBroadcast=()=>{throw Error('quota');};await f.remote({broadcast:false});
 assert.match((await f.sync.run('restore'))!,/一部/);assert.equal(f.composer.getSnapshot().broadcast,true);
 assert.deepEqual(parseSettings({defaultReaction:{...custom,coordinate:'bad'},relayMode:'x',mentionScope:'x',warningSats:1e9}).result,{});
});
test('no mutation on absent, failed, malformed, wrong owner/address/time/signature/size',async()=>{
 const f=await fixture();
 assert.match((await f.sync.run('restore'))!,/見つかりません/);
 f.flags.complete=false;f.flags.responded=0;
 assert.match((await f.sync.run('restore'))!,/失敗/);
 for(const text of ['{','null','[]','{"kotatsu":true}']){await f.remote(text);assert.match((await f.sync.run('restore'))!,/失敗/);}
 await f.remote({broadcast:true});const e=f.events.get(30078)!;
 const base={kind:e.kind,created_at:e.created_at,content:e.content,tags:e.tags};
 for(const bad of [{...e,id:'f'.repeat(64)},{...e,sig:'0'.repeat(128)},await seckeySigner('3'.repeat(64)).signEvent(base),
  ...await Promise.all([{kind:1},{tags:[['d','other']]},{tags:[...e.tags,...e.tags]},{tags:[...e.tags,['expiration','1']]},{created_at:Math.floor(Date.now()/1000)+999},{content:'x'.repeat(65536)}].map(p=>f.signer.signEvent({...base,...p})))]) {
  f.events.set(30078,bad);assert.match((await f.sync.run('restore'))!,/失敗/);
 }
 assert.equal(f.composer.getSnapshot().broadcast,false);assert.equal(f.calls.filter(k=>k===10030).length,0);
});
test('query URLs prevent signing, even on NIP65',async()=>{
 const f=await fixture();
 f.events.set(10002,await f.signer.signEvent({kind:10002,created_at:1,content:'',tags:[['r','wss://clean.example']]}));
 await f.remote({relayMode:'nip65',appRelays:[{url:'wss://example.org/?token=secret',read:true,write:true}]});
 await f.sync.run('restore');assert.match((await f.sync.run('save'))!,/クエリ/);assert.equal(f.flags.signs,0);assert.equal(f.sent.length,0);
});
test('double operation, logout and late result',async()=>{
 const f=await fixture();await f.remote({broadcast:true});
 const first=f.sync.run('restore');assert.equal(await f.sync.run('save'),undefined);
 f.account.logout();await first;assert.equal(f.sent.length,0);assert.equal(f.preferences.broadcast(f.owner),false);
 assert.equal(f.sync.busy(),false);
});

test('tampered signer and oversized settings cannot publish',async()=>{
 const f=await fixture();
 f.provider.signEvent=async e=>f.signer.signEvent({...e,content:'{}'});
 assert.match((await f.sync.run('save'))!,/失敗/);
 await f.account.saveRelays(Array.from({length:50},(_,i)=>({url:'wss://relay.example/'+i+'x'.repeat(1500),read:true,write:true})));
 assert.match((await f.sync.run('save'))!,/上限/);assert.equal(f.sent.length,0);
});
test('missing NIP65 source keeps active app settings, other fields still apply',async()=>{
 const f=await fixture();await f.remote({relayMode:'nip65',broadcast:true});
 assert.match((await f.sync.run('restore'))!,/一部/);
 assert.equal(f.account.getSnapshot().relayMode,'app');assert.deepEqual(f.account.getSnapshot().relays,f.app);
 assert.equal(f.composer.getSnapshot().broadcast,true);assert.equal(f.flags.signs,0);
});
test('account switch invalidates pending signer approval',async()=>{
 const f=await fixture();let resolve!:(e:any)=>void,requested!:(value:any)=>void;
 const start=new Promise<any>(r=>requested=r);
 f.provider.signEvent=e=>new Promise(r=>{resolve=r;requested(e);});
 const job=f.sync.run('save'),e=await start;
 f.account.logout();f.provider.getPublicKey=async()=>'b'.repeat(64);await f.account.login();
 resolve(await f.signer.signEvent(e));await job;
 assert.equal(f.sent.length,0);assert.equal(f.account.getSnapshot().pubkey,'b'.repeat(64));
});

test('same-session saves advance beyond a known timestamp without a discovery request',async()=>{
 const f=await fixture();await f.sync.run('save');f.composer.setBroadcast(true);await f.sync.run('save');
 assert.ok(f.sent[1].created_at>f.sent[0].created_at);assert.ok(!f.calls.includes(30078));
});
