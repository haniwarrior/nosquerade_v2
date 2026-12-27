import {test} from 'node:test';import type {Diagnostic} from '../src/diagnostics';import assert from 'node:assert/strict';import {seckeySigner} from '@rx-nostr/crypto';
import {ComposerController} from '../src/compose/controller';import {Preferences} from '../src/account/preferences';import {reactionPayload,deletionPayload,unicodeEmoji,DEFAULT_REACTION} from '../src/reaction/events';import {recordEventSource} from '../src/nostr/eventSource';import {EventRepository} from '../src/nostr/repository';import {ReactionPress} from '../src/reaction/press';
import type {AccountState} from '../src/account/controller';import type {Note} from '../src/timeline/store';import type {Publish} from '../src/nostr/publish';
const tick=()=>new Promise(r=>setImmediate(r));const other=seckeySigner('2'.repeat(64));
async function fixture(publish:Publish=async()=>({accepted:true,relays:[]}),diagnostic?:Diagnostic){
 const signer=seckeySigner('1'.repeat(64)),owner=await signer.getPublicKey();let state:AccountState={pubkey:owner,busy:false,source:'manual',relays:[{url:'wss://write.example',read:false,write:true},{url:'wss://read.example',read:true,write:false}],follow:{status:'ready',keys:[]},server:{status:'idle'}},signs=0;
 const memory=new Map<string,string>(),prefs=new Preferences({getItem:k=>memory.get(k)??null,setItem:(k,v)=>{memory.set(k,v);},removeItem:k=>{memory.delete(k);}}),listeners=new Set<()=>void>();
 const account={getSnapshot:()=>state,subscribe:(fn:()=>void)=>{listeners.add(fn);return ()=>listeners.delete(fn);}},extension={getPublicKey:async()=>state.pubkey!,signEvent:async(e:any)=>{signs++;return signer.signEvent(e);}};
 const composer=new ComposerController(account,()=>extension,publish,{diagnostic,preferences:prefs});const target=await other.signEvent({kind:1,content:'original',tags:[],created_at:1});recordEventSource(target,'wss://received.example');return {composer,target,owner,signer,prefs,memory,extension,signs:()=>signs,change:(v:Partial<AccountState>)=>{state={...state,...v};listeners.forEach(f=>f());}};
}
test('Unicode validator preserves VS/ZWJ/modifiers/flags, rejects prose, multiple emoji and lone surrogates',()=>{
 for(const s of ['❤️','👍🏽','😂','🐰','🎉','👨‍👩‍👧‍👦','🇯🇵','1️⃣'])assert.equal(unicodeEmoji(s),true,s);
 for(const s of ['',':cat:','hello','hello❤️','❤️❤️','\ud800','\udc00',' ❤️','❤️ '])assert.equal(unicodeEmoji(s),false,s);
});
test('NIP25 target tags and optional safe hint; NIP09 exact own old IDs only',async()=>{
 const f=await fixture(),payload=reactionPayload(f.target,'👨‍👩‍👧‍👦','ws://localhost');assert.equal(payload.kind,7);assert.equal(payload.content,'👨‍👩‍👧‍👦');assert.deepEqual(payload.tags,[['e',f.target.id,'',f.target.pubkey],['p',f.target.pubkey,''],['k','1']]);
 const own=await f.signer.signEvent(payload),foreign=await other.signEvent(payload);assert.deepEqual(deletionPayload([own,foreign,own],f.owner,'x')!.tags,[['e',own.id],['k','7']]);assert.equal(deletionPayload([own],f.owner,own.id),undefined);f.composer.dispose();
});
test('default and saved emoji per account; failed persistence does not update selected value',async()=>{
 const f=await fixture();assert.equal(f.composer.getSnapshot().defaultReaction,DEFAULT_REACTION);f.composer.setDefaultReaction('🐰');assert.equal(f.prefs.defaultReaction(f.owner),'🐰');f.change({pubkey:'b'.repeat(64)});assert.equal(f.composer.getSnapshot().defaultReaction,'❤️');f.change({pubkey:undefined});assert.equal(f.composer.getSnapshot().defaultReaction,'❤️');f.change({pubkey:f.owner});assert.equal(f.composer.getSnapshot().defaultReaction,'🐰');f.prefs.saveDefaultReaction=()=>{throw Error('quota');};f.composer.setDefaultReaction('🎉');assert.equal(f.composer.getSnapshot().defaultReaction,'🐰');assert.match(f.composer.getSnapshot().error!,/保存できません/);f.composer.dispose();
});
test('kind7 success updates shared state/persists without mutating draft, target or completion; same emoji sends nothing',async()=>{
 const sent:Note[]=[];const f=await fixture(async(e,urls)=>{sent.push(e);assert.deepEqual(urls,['wss://write.example']);await tick();return {accepted:true,relays:[]};});f.composer.setDraft('draft');f.composer.setTarget({mode:'quote',event:f.target});
 await Promise.all([f.composer.react(f.target,'❤️',async()=>f.target),f.composer.react(f.target,'🐰',async()=>f.target),f.composer.repost(f.target,async()=>f.target)]);assert.deepEqual(sent.map(e=>e.kind),[7]);assert.equal(f.composer.ownReactions.latest(f.target.id)?.content,'❤️');assert.equal(f.composer.getSnapshot().draft,'draft');assert.equal(f.composer.getSnapshot().target?.mode,'quote');assert.equal(f.composer.getSnapshot().completed,0);await f.composer.react(f.target,'❤️',async()=>f.target);assert.equal(sent.length,1);assert.ok(f.memory.get('nosquerade:own-reactions:'+f.owner));f.composer.dispose();
});
test('new7 accepted before old5; UI already new during deletion; auxiliary deletion failure remains silent',async()=>{
 const sent:Note[]=[];let release!:(result:any)=>void;let pause=false;const f=await fixture(async e=>{sent.push(e);if(e.kind===5){assert.equal(f.composer.ownReactions.latest(f.target.id)?.content,'🐰');assert.equal(f.composer.getSnapshot().reactionAccepted,true);return new Promise(r=>release=r);}return {accepted:!pause,relays:[]};});
 await f.composer.react(f.target,'❤️',async()=>f.target);const old=sent[0];const pending=f.composer.react(f.target,'🐰',async()=>f.target);for(let i=0;i<50&&!release;i++)await tick();assert.ok(release);assert.deepEqual(sent.map(e=>e.kind),[7,7,5]);assert.deepEqual(sent[2].tags,[['e',old.id],['k','7']]);assert.notEqual(sent[2].tags[0][1],sent[1].id);release({accepted:false,relays:[]});await pending;assert.equal(f.composer.getSnapshot().reactionError,undefined);assert.equal(f.composer.ownReactions.latest(f.target.id)?.content,'🐰');
 pause=true;await f.composer.react(f.target,'🎉',async()=>f.target);assert.equal(sent.at(-1)?.kind,7);assert.equal(f.composer.ownReactions.latest(f.target.id)?.content,'🐰');assert.ok(f.composer.getSnapshot().reactionError);f.composer.dispose();
});
test('all-failed new7 retains old state, retry reuses signature; denied/tampered signer never publishes',async()=>{
 const sent:Note[]=[];let accepted=false;const f=await fixture(async e=>{sent.push(e);return {accepted,relays:[]};});await f.composer.react(f.target,'😂',async()=>f.target);await f.composer.react(f.target,'😂',async()=>f.target);assert.equal(f.signs(),1);assert.equal(sent[0].id,sent[1].id);assert.equal(f.composer.ownReactions.latest(f.target.id),undefined);accepted=true;await f.composer.react(f.target,'😂',async()=>f.target);assert.equal(f.composer.ownReactions.latest(f.target.id)?.content,'😂');
 f.extension.signEvent=async()=>{throw Error('denied');};await f.composer.react(f.target,'👍',async()=>f.target);assert.equal(sent.length,3);assert.equal(f.composer.ownReactions.latest(f.target.id)?.content,'😂');f.extension.signEvent=async base=>({...await f.signer.signEvent(base),tags:[]});await f.composer.react(f.target,'👍',async()=>f.target);assert.equal(sent.length,3);f.composer.dispose();
});
test('kind6 shares original state and cached/embedded resolution, never reacts to wrapper; invalid original fails closed',async()=>{
 const sent:Note[]=[];const f=await fixture(async e=>{sent.push(e);return {accepted:true,relays:[]};}),wrapper=await other.signEvent({kind:6,content:JSON.stringify(f.target),tags:[['e',f.target.id,'wss://hint.example']],created_at:1});let reads=0;const repo=new EventRepository(()=>undefined,async()=>{reads++;throw Error('unexpected');});await f.composer.react(wrapper,'🎉',repo.getPreview);assert.equal(reads,0);assert.equal(sent[0].tags[0][1],f.target.id);assert.notEqual(sent[0].tags[0][1],wrapper.id);await f.composer.react(f.target,'🎉',repo.getPreview);assert.equal(sent.length,1);await f.composer.react({...f.target,content:'tampered'},'😂',repo.getPreview);assert.equal(sent.length,1);repo.dispose();f.composer.dispose();
});
test('account/write changes cancel late sign/lookup and cannot publish/delete into a new account',async()=>{
 for(const phase of ['sign','lookup','publish']){let release!:(value:any)=>void,sent=0;const f=await fixture(async()=>{sent++;return phase==='publish'?new Promise(r=>release=r):{accepted:true,relays:[]};});
 if(phase==='sign')f.extension.signEvent=()=>new Promise(r=>release=r);
 const wrapper=await other.signEvent({kind:6,content:'',tags:[['e',f.target.id]],created_at:1});const pending=f.composer.react(phase==='lookup'?wrapper:f.target,'😂',()=>new Promise(r=>release=r));for(let i=0;i<60&&!release;i++)await tick();assert.ok(release);f.change(phase==='publish'?{relays:[]}:{pubkey:'c'.repeat(64)});release(phase==='sign'?await f.signer.signEvent(reactionPayload(f.target,'😂')):phase==='lookup'?f.target:{accepted:true,relays:[]});await pending;assert.equal(sent,phase==='publish'?1:0);assert.equal(f.composer.ownReactions.latest(f.target.id),undefined);assert.equal(f.composer.getSnapshot().reactionError,undefined);f.composer.dispose();}
});
test('pointer-local hold suppresses click; leave, scroll movement, cancel and disposal clear timer',async()=>{
 let opens=0;const press=new ReactionPress(()=>opens++,15);press.down(1,0,0);await new Promise(r=>setTimeout(r,25));assert.equal(opens,1);assert.equal(press.suppress,true);press.up();press.down(1,0,0);press.move(1,10,0);await new Promise(r=>setTimeout(r,25));assert.equal(opens,1);assert.equal(press.suppress,true);press.down(2,0,0);press.cancel();await new Promise(r=>setTimeout(r,25));assert.equal(opens,1);press.down(3,0,0);press.up();assert.equal(press.suppress,false);press.down(4,0,0);press.move(4,0,0,false);await new Promise(r=>setTimeout(r,25));assert.equal(opens,1);press.cancel();
});
test('write change during auxiliary deletion preserves accepted emoji without warning',async()=>{
 let release!:(value:any)=>void;const f=await fixture(async event=>event.kind===5?new Promise(r=>release=r):{accepted:true,relays:[]});await f.composer.react(f.target,'❤️',async()=>f.target);const job=f.composer.react(f.target,'🐰',async()=>f.target);for(let i=0;i<50&&!release;i++)await tick();assert.ok(release);f.change({relays:[{url:'wss://other.example',read:true,write:true}]});release({accepted:false,relays:[]});await job;assert.equal(f.composer.ownReactions.latest(f.target.id)?.content,'🐰');assert.equal(f.composer.getSnapshot().error,undefined);assert.equal(f.composer.getSnapshot().reactionError,undefined);f.composer.dispose();
});

test('default emoji sends unchanged immediately and after account restoration, including seedling and Unicode sequences',async()=>{
 for(const emoji of ['❤️','🌱','🐰','☀️','👩‍💻']){
  const sent:Note[]=[];const f=await fixture(async event=>{sent.push(event);return {accepted:true,relays:[]};});
  f.composer.setDefaultReaction(emoji);assert.equal(f.composer.getSnapshot().defaultReaction,emoji);assert.equal(f.prefs.defaultReaction(f.owner),emoji);
  await f.composer.reactDefault(f.target,async()=>f.target);
  assert.equal(sent[0]?.content,emoji);assert.equal(f.signs(),1);assert.equal(f.composer.getSnapshot().reactionError,undefined);
  f.change({pubkey:undefined});f.change({pubkey:f.owner});assert.equal(f.composer.getSnapshot().defaultReaction,emoji);
  const next=await other.signEvent({kind:1,created_at:2,content:'another',tags:[]});
  await f.composer.reactDefault(next,async()=>next);assert.equal(sent.at(-1)?.content,emoji);assert.equal(f.signs(),2);f.composer.dispose();
 }
});

test('invalid stored defaults safely restore heart without changing valid Unicode settings',async()=>{
 const f=await fixture();
 for(const value of [null,{},'',':seedling:','🌱🌱','text','\ud800']){
  f.change({pubkey:undefined});f.memory.set('nosquerade:reaction-default:'+f.owner,JSON.stringify(value));f.change({pubkey:f.owner});
  assert.equal(f.composer.getSnapshot().defaultReaction,DEFAULT_REACTION);
 }
 f.memory.set('nosquerade:reaction-default:'+f.owner,'not json');assert.equal(f.prefs.defaultReaction(f.owner),DEFAULT_REACTION);f.composer.dispose();
});
test('reaction tracing distinguishes default, same, blocked, signing and publish failures without payloads',async()=>{
 const trace:{phase:string;data:unknown}[]=[];const diagnostic:Diagnostic=(phase,data)=>{trace.push({phase,data});};let accepted=true;
 const f=await fixture(async()=>({accepted,relays:[]}),diagnostic);f.composer.setDefaultReaction('🌱');
 await f.composer.reactDefault(f.target,async()=>f.target);
 assert.deepEqual(trace.map(t=>t.phase),['reaction.default','reaction.start','reaction.sign','reaction.signed','reaction.publish','reaction.accepted']);
 trace.length=0;await f.composer.reactDefault(f.target,async()=>f.target);assert.deepEqual(trace.map(t=>t.phase),['reaction.default','reaction.start','reaction.same']);
 f.extension.signEvent=async()=>{throw Error('denied secret sentinel');};trace.length=0;
 await f.composer.react(f.target,'☀️',async()=>f.target);assert.equal(trace.at(-1)?.phase,'reaction.failure');assert.deepEqual(trace.at(-1)?.data,{reason:'sign'});assert.equal(f.composer.ownReactions.latest(f.target.id)?.content,'🌱');
 f.extension.signEvent=base=>f.signer.signEvent(base);accepted=false;trace.length=0;
 await f.composer.react(f.target,'👩‍💻',async()=>f.target);assert.deepEqual(trace.at(-1)?.data,{reason:'publish'});assert.equal(f.composer.ownReactions.latest(f.target.id)?.content,'🌱');
 const serialized=JSON.stringify(trace);for(const secret of [f.owner,f.target.id,f.target.content,'🌱','👩‍💻','sentinel',f.target.sig])assert.ok(!serialized.includes(secret));
 trace.length=0;f.change({relays:[]});await f.composer.reactDefault(f.target,async()=>f.target);assert.deepEqual(trace.at(-1)?.data,{reason:'no-write-relay'});f.composer.dispose();
});

test('touch release boundary event before click must not suppress a completed short tap',()=>{
 const press=new ReactionPress(()=>{throw Error('short tap opened picker');});
 press.down(1,0,0);press.up();press.leave();assert.equal(press.suppress,false);
 press.down(2,0,0);press.leave();assert.equal(press.suppress,true);press.up();
 press.down(3,0,0);press.cancel();press.leave();assert.equal(press.suppress,true);
 press.down(4,0,0);press.up();assert.equal(press.suppress,false);press.cancel();
});
test('article reply ignores kind1 preference and reaction changes only delete previous reaction on that version',async()=>{
 const sent:Note[]=[];
 const {composer}=await fixture(async e=>{sent.push(e);return {accepted:true,relays:[]};});
 const make=(created_at:number)=>other.signEvent({kind:30023,content:'article',created_at,tags:[['d','series']]});
 const a=await make(1),b=await make(2);
 for(const enabled of [false,true]){
  composer.setReplyWithComment(enabled);composer.setTarget({mode:'reply',event:a});composer.setDraft('comment '+enabled);await composer.send();
 }
 await composer.react(a,'🐰',async()=>a);await composer.react(b,'❤️',async()=>b);
 await composer.react(a,{shortcode:'test',url:'https://example.com/test.png'},async()=>a);
 assert.deepEqual(sent.map(e=>e.kind),[1111,1111,7,7,7,5]);
 assert.deepEqual(sent[5].tags,[['e',sent[2].id],['k','7']]);
 assert.equal(composer.ownReactions.latest(b.id,30023)?.content,'❤️');
 assert.equal(composer.ownReactions.latest(a.id,30023)?.content,':test:');
 composer.dispose();
});
