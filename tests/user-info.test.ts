import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bech32} from '@scure/base';
import {profileInfo,profileName} from '../src/profile/data';
import {mentionReferences,mentionTargets} from '../src/post/mention';
import {ProfileRepository} from '../src/profile/repository';
import {MAX_BODY_TOKENS,bodyTokens} from '../src/post/body';
import type {Note} from '../src/timeline/store';
const key=(n:number)=>n.toString(16).padStart(64,'0'),tick=()=>new Promise<void>(r=>setImmediate(r)),signal=()=>new AbortController().signal;
const event=(content:string,tags:string[][]=[],kind=1):Note=>({id:'a'.repeat(64),pubkey:key(1),created_at:1,kind,content,tags,sig:'b'.repeat(128)});
const npub=(n:number)=>'nostr:'+bech32.encode('npub',bech32.toWords(Uint8Array.from(key(n).match(/../g)!.map(v=>parseInt(v,16)))));
const nprofile=(n:number,hint:string)=>{const h=new TextEncoder().encode(hint);return 'nostr:'+bech32.encode('nprofile',bech32.toWords(Uint8Array.from([0,32,...key(n).match(/../g)!.map(v=>parseInt(v,16)),1,h.length,...h])),5000);};
test('Mention references preserve mixed NIP27/NIP08 order, enrich safe hints and dedup, independent of display budgets',()=>{
 const source=event('#[1] '+npub(2)+' '+nprofile(1,'wss://relay.example')+' #[0] '+npub(3),[['p',key(4)],['p',key(1)]]);
 assert.deepEqual(mentionReferences(source),[{pubkey:key(1),relayHint:'wss://relay.example'},{pubkey:key(2)},{pubkey:key(4)},{pubkey:key(3)}]);
 assert.deepEqual([...mentionTargets(source)],mentionReferences(source).map(r=>r.pubkey));assert.equal(mentionReferences(source),mentionReferences(source));
 const many=event(('https://example.org/a ').repeat(MAX_BODY_TOKENS)+npub(5)+' #[0]',[['p',key(6)]]);assert.equal(bodyTokens(many).some(t=>t.type==='profile'),false);assert.deepEqual(mentionReferences(many).map(r=>r.pubkey),[key(5),key(6)]);
 const invalid=event('nostr:npub1bad #[0] #[99] #[9007199254740993]',[['e',key(2)],['p',key(3)]]);assert.deepEqual(mentionReferences(invalid),[]);
 assert.deepEqual(mentionReferences(event(npub(1),[],6)),[]);assert.deepEqual(mentionReferences(event('通知のみ',[['p',key(1)]])),[]);
 assert.equal(mentionReferences(event(nprofile(1,'ws://127.0.0.1')))[0].relayHint,undefined);
});
test('independent canonical name/display_name/picture preserve strings, aliases work, body name priority unchanged',()=>{
 const long=' 長い名前🙂'.repeat(150),source=event(JSON.stringify({username:'body-first',name:long,displayName:'legacy',display_name:'表示名',picture:'https://example.org/picture?original=1'}),[],0),before=JSON.stringify(source);
 const info=profileInfo(source)!;assert.equal(info.label,'body-first');assert.equal(profileName(source),'body-first');assert.equal(info.name,long);assert.equal(info.displayName,'表示名');assert.equal(info.picture,'https://example.org/picture?original=1');assert.equal(JSON.stringify(source),before);
 assert.equal(profileInfo(event('{"username":"alias","displayName":"legacy"}'))?.name,'alias');assert.equal(profileInfo(event('{"username":"alias","displayName":"legacy"}'))?.displayName,'legacy');
 assert.equal(profileInfo(event('{"display_name":"only display"}'))?.name,undefined);
 for(const picture of ['javascript:alert(1)','data:image/png,x','https://user:pass@example.org/p','ftp://example.org/p','https://'])assert.equal(profileInfo(event(JSON.stringify({picture})))?.picture,undefined);
 for(const picture of ['http://example.org/p','https://example.org/p'])assert.equal(profileInfo(event(JSON.stringify({picture})))?.picture,picture);
 assert.equal(profileInfo(event('{"name":"<img src=x>","display_name":"**text**"}'))?.name,'<img src=x>');assert.equal(profileInfo(event('{')),undefined);
});
test('body and info consumers share one job/cache; cancelling modal leaves body work, metadata bytes and LRU remain bounded',async()=>{
 let calls=0,release!:(v:{label:string;name:string;displayName:string})=>void;const repo=new ProfileRepository(async()=>{calls++;return new Promise(resolve=>{release=resolve;});});
 const abort=new AbortController(),one=repo.getInfo({pubkey:key(1)},abort.signal),two=repo.get({pubkey:key(1)},signal());await tick();assert.equal(calls,1);abort.abort();await assert.rejects(one,{name:'AbortError'});release({label:'body',name:'name',displayName:'display'});assert.equal(await two,'body');assert.equal((await repo.getInfo({pubkey:key(1)},signal()))?.name,'name');assert.equal(calls,1);repo.dispose();
 let fetched=0;const bounded=new ProfileRepository(async()=>{fetched++;return {label:'x',name:'n'.repeat(700),displayName:'d'.repeat(700)};},256,1000);
 await bounded.getInfo({pubkey:key(1)},signal());await bounded.getInfo({pubkey:key(1)},signal());assert.equal(fetched,2,'oversized metadata never remains cached');bounded.dispose();
});
test('info queries keep one active +32 waiting, cancel all last consumers and do not cache late results',async()=>{
 const pending:{signal:AbortSignal;resolve:(value:{name:string})=>void}[]=[];const repo=new ProfileRepository((_ref,signal)=>new Promise(resolve=>pending.push({signal,resolve})));
 const controllers=Array.from({length:35},()=>new AbortController());const requests=controllers.map((c,i)=>repo.getInfo({pubkey:key(i+1)},c.signal));await tick();assert.equal(pending.length,1);
 assert.equal(await requests[33],undefined);assert.equal(await requests[34],undefined);
 const settled=Promise.allSettled(requests);controllers.forEach(c=>c.abort());assert.equal(pending[0].signal.aborted,true);pending[0].resolve({name:'stale'});await settled;await tick();
 const next=repo.getInfo({pubkey:key(1)},signal());await tick();assert.equal(pending.length,2);pending[1].resolve({name:'fresh'});assert.equal((await next)?.name,'fresh');repo.dispose();
});
