import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {seckeySigner} from '@rx-nostr/crypto';
import {IDBFactory} from 'fake-indexeddb';
import {ProfileIdentity,ProfileText,profileIdentity} from '../src/components/ProfileIdentity';
import {ProfileUser} from '../src/components/ProfileUser';
import {profileInfo} from '../src/profile/data';
import {ProfileRepository} from '../src/profile/repository';
import {ProfileDatabase} from '../src/profile/database';
const signer=seckeySigner('5'.repeat(64)),key=await signer.getPublicKey(),signal=()=>new AbortController().signal;
const markup=(info:any,enabled=true)=>renderToStaticMarkup(createElement(ProfileIdentity,{info,pubkey:key,enabled}));
test('shared display_name / @name / nip05 order, aliases, root, missing fields and unchanged source',async()=>{
 const event=await signer.signEvent({kind:0,created_at:1,content:JSON.stringify({displayName:'Display',username:'@@user',nip05:'_@sub.example.com'}),tags:[]}),before=JSON.stringify(event),info=profileInfo(event)!;
 const html=markup(info);assert.ok(html.indexOf('Display')<html.indexOf('@user'));assert.ok(html.indexOf('@user')<html.indexOf('sub.example.com'));assert.doesNotMatch(html,/_@sub|@@user|NIP-05確認済み|nip05--failed/);assert.equal(JSON.stringify(event),before);
 assert.deepEqual(profileIdentity({name:'name'},key),{displayName:'name',username:'@name'});assert.equal(profileIdentity({displayName:'Display'},key).username.startsWith('@npub'),true);
 assert.doesNotMatch(markup({}),/user-info__nip05/);assert.match(markup({nip05:'user@sub.example.com'}),/user@sub.example.com/);
 assert.ok(markup({name:'長い名前'.repeat(1000),nip05:'long'.repeat(80)+'@example.com'}).includes('長い名前'.repeat(1000)));
});
test('NIP30 exact case, duplicate and conflicting tags, safe URL, text/emoji mixture and disabled image rendering',async()=>{
 const tags=[['emoji','rabbit','https://emoji.example/r.png'],['emoji','rabbit','https://emoji.example/r.png'],['emoji','cat','https://emoji.example/c.png'],['emoji','conflict','https://emoji.example/a.png'],['emoji','conflict','https://emoji.example/b.png'],['emoji','bad','javascript:alert(1)'],['emoji','local','https://127.0.0.1/a.png']];
 const event=await signer.signEvent({kind:0,created_at:1,content:JSON.stringify({name:'a :rabbit: :Rabbit:',display_name:'表示 :cat: :rabbit: :conflict: :bad: :local:'}),tags}),info=profileInfo(event)!;
 assert.equal(info.emojis?.length,2);const html=markup(info);assert.equal((html.match(/class="profile-emoji"/g)??[]).length,3);assert.match(html,/:Rabbit:/);assert.match(html,/:conflict:/);assert.match(html,/:bad:/);assert.match(html,/:local:/);assert.match(html,/alt=":rabbit:"/);assert.doesNotMatch(markup(info,false),/<img/);
 const literal=renderToStaticMarkup(createElement(ProfileText,{text:'<script>:missing:</script>',emojis:[]}));assert.match(literal,/&lt;script&gt;:missing:/);assert.doesNotMatch(literal,/<script/);
});
test('verified kind0 emoji survives IndexedDB restore and updates without older rollback; prefetch never fetches HTTP/images',async()=>{
 const original=globalThis.fetch;let http=0;globalThis.fetch=async()=>{http++;throw Error('unexpected HTTP');};const db=new IDBFactory(),storage=()=>new ProfileDatabase(()=>db);
 const make=(created_at:number,code:string)=>signer.signEvent({kind:0,created_at,content:JSON.stringify({name:`name :${code}:`,display_name:`display :${code}:`,nip05:'_@example.com'}),tags:[['emoji',code,`https://emoji.example/${code}.png`]]});
 let next=await make(1,'one'),now=Date.now();const originalNow=Date.now;Date.now=()=>now;
 const repo=new ProfileRepository(async()=>({event:next,complete:true}),256,256*1024,32,storage());let restored:ProfileRepository|undefined;
 try{
  await repo.getInfo({pubkey:key},signal());await repo.flush();repo.dispose();
  restored=new ProfileRepository(async()=>({event:next,complete:true}),256,256*1024,32,storage());const first=await restored.getInfo({pubkey:key},signal());assert.deepEqual(first?.emojis,[['one','https://emoji.example/one.png']]);
  const html=renderToStaticMarkup(createElement(ProfileUser,{reference:{pubkey:key},lookup:restored.getInfo}));assert.match(html,/profile-emoji/);assert.match(html,/display/);assert.equal(http,0);
  now+=31000;next=await make(2,'two');await restored.getInfo({pubkey:key},signal(),{refresh:true});assert.equal(restored.peek(key)?.emojis?.[0][0],'two');
  now+=31000;next=await make(1,'old');await restored.getInfo({pubkey:key},signal(),{refresh:true});assert.equal(restored.peek(key)?.emojis?.[0][0],'two');assert.equal(http,0);
 }finally{Date.now=originalNow;globalThis.fetch=original;repo.dispose();restored?.dispose();}
});
test('kind0 padded emoji URLs render in the visible modal row and follow list without changing signed data',async()=>{
 const {AccountArea}=await import('../src/components/AccountPanel');
 const url='https://emoji.example/souji_site2.png';
 for(const raw of [url,url+' ',' '+url]){
  const event=await signer.signEvent({kind:0,created_at:1,content:JSON.stringify({name:'user :souji_site2:',display_name:'表示 :souji_site2:'}),tags:[['emoji','souji_site2',raw]]});
  const before=JSON.stringify(event),info=profileInfo(event)!;
  assert.deepEqual(info.emojis,[['souji_site2',url]]);assert.equal(JSON.stringify(event),before);
  const lookup=Object.assign(async()=>info,{peek:()=>info});
  // UserInfoModal uses this shared row with priority 0 once IntersectionObserver marks it visible.
  const modalRow=renderToStaticMarkup(createElement(ProfileUser,{reference:{pubkey:key},lookup,enabled:true,priority:0}));
  const state={pubkey:key,busy:false,relays:[],source:'manual',follow:{status:'ready',keys:[key],event:{kind:3}},server:{status:'idle'}};
  const controller={getSnapshot:()=>state,subscribe:()=>()=>{}} as any;
  const follows=renderToStaticMarkup(createElement(AccountArea,{controller,panel:'follows',openPanel:()=>{},close:()=>{},connections:[],profileLookup:lookup}));
  for(const html of [modalRow,follows]){
   assert.equal((html.match(/class="profile-emoji"/g)??[]).length,2);
   assert.equal((html.match(/src="https:\/\/emoji.example\/souji_site2.png"/g)??[]).length,2);
  }
 }
 const conflict=await signer.signEvent({kind:0,created_at:1,content:'{"display_name":":souji_site2:"}',tags:[['emoji','souji_site2',url+' '],['emoji','souji_site2',' https://emoji.example/other.png']]});
 assert.doesNotMatch(markup(profileInfo(conflict)),/class="profile-emoji"/);
 for(const raw of [' http://emoji.example/a.png ',' javascript:x ',' https://user:pass@emoji.example/a.png ']){
  const event=await signer.signEvent({kind:0,created_at:1,content:'{"display_name":":souji_site2:"}',tags:[['emoji','souji_site2',raw]]});
  assert.deepEqual(profileInfo(event)?.emojis,[]);assert.doesNotMatch(markup(profileInfo(event)),/class="profile-emoji"/);
 }
});

test('NIP-05 progress only exposes verified newer metadata and preserves it on partial completion',async()=>{
 const repo=new ProfileRepository(async()=>undefined);
 const event=await signer.signEvent({kind:0,created_at:100,tags:[],content:JSON.stringify({nip05:'alice@example.com'})});
 const older=await signer.signEvent({kind:0,created_at:90,tags:[],content:'{}'});
 const ref={pubkey:key};
 let updates=0;
 const changed=new Promise<void>(resolve=>repo.subscribe(key,()=>{updates++;resolve();}));
 try{
  const info=await repo.getInfo(ref,signal(),{address:'alice@example.com',fetch:async(_,s,progress)=>{
   progress({...event,created_at:110,content:'{}'});
   progress(event);
   await changed;
   assert.equal(repo.getInfo.peekVerified?.(key)?.nip05,'alice@example.com');
   progress(older);
   return {complete:false};
  }});
  assert.equal(info?.nip05,'alice@example.com');
  assert.equal(updates,1);
 }finally{repo.dispose();}
});
