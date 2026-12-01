import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import emojiRegex from 'emoji-regex';
import {unicodeEmoji,reactionChoice,reactionSelection} from '../src/reaction/events';
import {PICKER_EMOJI_VERSION,isPickerPresentationVariant} from '../src/emoji/unicode';
import {Preferences} from '../src/account/preferences';
import {ComposerController} from '../src/compose/controller';
import {seckeySigner} from '@rx-nostr/crypto';
const data=JSON.parse(readFileSync(new URL('../node_modules/emoji-picker-element-data/ja/cldr/data.json',import.meta.url),'utf8')) as {emoji:string;group:number;version:number;skins?:{emoji:string}[]}[];
const base=data.filter(e=>e.group!==2),skins=base.flatMap(e=>(e.skins??[]).map(s=>s.emoji));
const oldMatch=(value:string)=>{const m=emojiRegex().exec(value);return !!m&&m.index===0&&m[0]===value;};
test('pinned Emoji 17 corpus keeps 1914 category bases and all 2030 skin variants without rewriting',()=>{
 assert.equal(base.length,1914);assert.equal(skins.length,2030);assert.equal(Math.max(...data.map(e=>e.version)),PICKER_EMOJI_VERSION);
 const formerlyRejected=base.filter(e=>!oldMatch(e.emoji));assert.equal(formerlyRejected.length,121);
 for(const e of formerlyRejected){assert.ok(e.emoji.endsWith('\uFE0F'));assert.ok(oldMatch(e.emoji.slice(0,-1)));assert.ok(isPickerPresentationVariant(e.emoji));}
 for(const value of [...base.map(e=>e.emoji),...skins]){assert.ok(unicodeEmoji(value),JSON.stringify(value));assert.equal(reactionSelection(value),value);assert.deepEqual(reactionChoice(value),{content:value,tags:[]});assert.equal(isPickerPresentationVariant(value),!oldMatch(value));}
});
test('selectors, ZWJ, skin tones, flags and keycaps pass while malformed/non-emoji input stays rejected',()=>{
 for(const value of ['😐️','👩🏽‍💻','🇯🇵','🏳️‍🌈','1️⃣','🏴\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}'])assert.ok(unicodeEmoji(value),value);
 for(const value of ['',null,42,'hello','あ','😐️️','😀😀',' 😐️','😐️x','👩‍','\uFE0F','\ud800','😀'.repeat(33)]){assert.equal(unicodeEmoji(value),false,JSON.stringify(value));assert.equal(reactionSelection(value),undefined);}
});
test('CLDR presentation form survives ordinary/reply/quote insertion, signed Reaction and account preferences reload',async()=>{
 const map=new Map<string,string>(),storage={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v);},removeItem:(k:string)=>{map.delete(k);}},prefs=new Preferences(storage),signer=seckeySigner('1'.repeat(64)),owner=await signer.getPublicKey(),target=await seckeySigner('2'.repeat(64)).signEvent({kind:1,created_at:1,content:'original',tags:[]}),sent:any[]=[],value='😐️';
 const state:any={pubkey:owner,relays:[{url:'wss://fixture.invalid',read:true,write:true}]},controller=new ComposerController({getSnapshot:()=>state,subscribe:()=>()=>{}},()=>signer,async e=>{sent.push(e);return {accepted:true,relays:[]};},{preferences:prefs});
 try{for(const mode of [undefined,'reply','quote'] as const){controller.setTarget(mode?{mode,event:target}:undefined);controller.setDraft('前後');assert.equal(controller.insertEmoji(value,1,1,'前後'),1+value.length);assert.equal(controller.getSnapshot().draft,'前'+value+'後');}
 controller.setDefaultReaction(value);assert.equal(new Preferences(storage).defaultReaction(owner),value);assert.equal(prefs.defaultReaction('3'.repeat(64)),'❤️');await controller.reactDefault(target,async()=>target);assert.equal(sent.at(-1)?.kind,7);assert.equal(sent.at(-1)?.content,value);assert.ok(!sent.at(-1)?.tags.some((t:string[])=>t[0]==='emoji'));
 }finally{controller.dispose();}
});
