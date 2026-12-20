import test from 'node:test';import assert from 'node:assert/strict';import {bech32} from '@scure/base';import {createElement} from 'react';import {renderToStaticMarkup} from 'react-dom/server';
import {referencePresentation,referenceTokens,MAX_REFERENCES} from '../src/post/reference';import {quotePresentation} from '../src/post/quote';import {bodyTokens} from '../src/post/body';import {DetailController} from '../src/detail/controller';import {LookupError,type Lookup} from '../src/nostr/repository';import {PostCard} from '../src/components/PostCard';import {ReferenceContext} from '../src/reference/context';import {ProfileContext,PostBody} from '../src/components/PostBody';import {UserInfoContext} from '../src/user/context';import {About} from '../src/components/About';import {profileInfo,profileLabel} from '../src/profile/data';import {referenceLookup} from '../src/reference/lookup';import type {Note} from '../src/timeline/store';
const id=(n:number)=>n.toString(16).padStart(64,'0'),uri=(n:number)=>'nostr:'+bech32.encode('note',bech32.toWords(Uint8Array.from(id(n).match(/../g)!.map(v=>parseInt(v,16))))),note=(content='',tags:string[][]=[],n=999):Note=>({id:id(n),pubkey:id(777),created_at:1,kind:1,sig:'a'.repeat(128),content,tags});
const wait=async(fn:()=>unknown)=>{for(let i=0;i<500;i++){if(fn())return;await new Promise(r=>setTimeout(r,2));}throw Error('timeout');};
test('Reference tokens preserve text order, deduplicate IDs, exclude standard/Primal Quote matches and safely bound parsing',()=>{
 const e=note(`before ${uri(1)} between ${uri(2)} again ${uri(1)} end ${uri(3)}`,[['q',id(3)]]),before=JSON.stringify(e),p=referencePresentation(e);
 assert.deepEqual(p.references.map(r=>r.id!),[id(1),id(2)]);assert.equal(p.tokens.filter(t=>t.type==='event'&&!t.linkOnly).length,2);assert.equal(JSON.stringify(e),before);assert.equal(referenceTokens(e),referenceTokens(e));
 assert.equal(quotePresentation(e).target?.id,id(3));assert.deepEqual(referencePresentation(note(uri(1),[['e',id(1),'','mention']])).references,[]);
 assert.deepEqual(referencePresentation(note(uri(1),[['e',id(2),'','reply']])).references.map(r=>r.id!),[id(1)]);
 for(const invalid of ['nostr:note1invalid','nostr:nevent1broken','nostr:naddr1invalid'])assert.equal(referencePresentation(note(invalid)).references.length,0);
 assert.equal(referencePresentation(note(Array.from({length:200},(_,i)=>uri(i+1)).join('\n'))).references.length,MAX_REFERENCES);
 assert.equal(bodyTokens(note(uri(1)))[0].type,'event');
});
test('nevent relay hints are safe, author/kind constraints retained, duplicate note can gain a safe hint',()=>{
 const data=[0,32,...new Uint8Array(32).fill(1),1,19,...new TextEncoder().encode('wss://relay.example'),3,4,0,0,4,87],link='nostr:'+bech32.encode('nevent',bech32.toWords(Uint8Array.from(data)),5000),event=note(link);
 const ref=referencePresentation(event).references[0];assert.equal(ref.expectedKind,1111);assert.equal(ref.relayHint,'wss://relay.example');
 const first='nostr:'+bech32.encode('note',bech32.toWords(new Uint8Array(32).fill(1)));const both=referencePresentation(note(first+' '+link));assert.equal(both.references.length,1);assert.equal(both.references[0].relayHint,'wss://relay.example');
});
test('Reference badge coexists with @ Mention and Reply; previews never render author/footer recursively',()=>{
 const pub='nostr:'+bech32.encode('npub',bech32.toWords(new Uint8Array(32).fill(1))),e=note(pub+' '+uri(1),[['e',id(2),'','reply']]);const html=renderToStaticMarkup(createElement(ReferenceContext.Provider,{value:{lookup:async()=>note(),open:()=>{}}},createElement(PostCard,{note:e,onReply:()=>{}})));
 assert.match(html,/>📎 Reference<\/button>/);assert.match(html,/>@ Mention<\/button>/);assert.match(html,/↩︎ Reply/);assert.match(html,/quote-card--reference/);assert.equal((html.match(/post-card__footer/g)??[]).length,1);
});
test('display names unify display_name then displayName then name/username without changing username role',()=>{
 const info=profileInfo({...note(JSON.stringify({display_name:'Display',displayName:'Legacy',name:'handle',username:'compat'})),kind:0})!;assert.equal(info.name,'handle');assert.equal(profileLabel(info),'Display');
 const token='nostr:'+bech32.encode('npub',bech32.toWords(new Uint8Array(32).fill(1))),lookup=Object.assign(async()=>info.label,{peekInfo:()=>info});
 const html=renderToStaticMarkup(createElement(UserInfoContext.Provider,{value:()=>{}},createElement(ProfileContext.Provider,{value:lookup},createElement(PostBody,{note:note(token),truncate:false}))));assert.match(html,/@Display/);assert.match(html,/aria-haspopup="dialog"/);assert.doesNotMatch(html,/@handle|disabled/);
 const about=renderToStaticMarkup(createElement(ReferenceContext.Provider,{value:{lookup:async()=>note(),open:()=>{}}},createElement(About,{text:'before '+uri(1)+' between '+uri(2)+' '+uri(1)})));assert.equal((about.match(/class="quote-card"/g)??[]).length,2);assert.doesNotMatch(about,/reference-badge/);assert.ok(about.indexOf('before')<about.indexOf('between'));
});
test('Reference list only requests five initially, then five more; failures keep their positions and back preserves list',async()=>{
 const refs=Array.from({length:12},(_,i)=>({id:id(i+1)})),calls:string[]=[];const c=new DetailController(async ref=>note('detail',[],Number(BigInt('0x'+ref.id!))),async ref=>{calls.push(ref.id!);if(ref.id===id(3))throw new LookupError('not-found');return note('body',[],Number(BigInt('0x'+ref.id!)));});
 try{c.openReferences(refs,id(999));await wait(()=>c.getSnapshot().list?.items.filter(r=>r.status==='ready'||r.status==='error').length===5);assert.equal(calls.length,5);assert.equal(c.getSnapshot().list?.items[2].status,'error');c.moreReferences();await wait(()=>calls.length===10&&c.getSnapshot().list?.items[9].status==='ready');c.follow({id:id(101)},'reply');await wait(()=>c.getSnapshot().note?.id===id(101));c.back();await wait(()=>c.getSnapshot().list?.items.length===10);assert.equal(calls.length,10);c.moreReferences();await wait(()=>calls.length===12&&c.getSnapshot().list?.items[11].status==='ready');assert.equal(c.getSnapshot().list?.items.length,c.getSnapshot().list?.total);}finally{c.close();}
});
test('Reference close and navigation cancel pending work; late responses cannot restore closed state',async()=>{
 let resolve!:(n:Note)=>void,signal!:AbortSignal;const c=new DetailController(async()=>note(),(_ref,s)=>{signal=s;return new Promise(r=>{resolve=r;});});c.openReferences([{id:id(1)},{id:id(2)}],id(999));await wait(()=>!!resolve);c.close();assert.ok(signal.aborted);resolve(note('',[],1));await new Promise(r=>setTimeout(r,5));assert.equal(c.getSnapshot().open,false);
});
test('Reference nested lists share a single bounded history; generic ID adapter calls the lookup only once',async()=>{
 const calls:(number|undefined)[]=[];const lookup=referenceLookup(async ref=>{calls.push(ref.expectedKind);assert.equal(ref.purpose,'reference');return {...note('',[],1),kind:1111};});assert.equal((await lookup({id:id(1)},new AbortController().signal)).kind,1111);assert.deepEqual(calls,[undefined]);
 const c=new DetailController(async()=>note('',[],1));try{c.openReferences([{id:id(1)}],id(999));await wait(()=>c.getSnapshot().list?.items[0].status==='ready');c.openReferences([{id:id(2)}],id(1));assert.equal(c.getSnapshot().canBack,true);c.back();assert.equal(c.getSnapshot().list?.items[0].reference.id!,id(1));c.openReferences([{id:id(1)}],id(999));assert.match(c.getSnapshot().message!,/循環/);}finally{c.close();}
});

test('Reference and Quote share multiline rich rendering without nested previews',async()=>{
 const {QuotePreview}=await import('../src/components/QuotePreview');
 const target=note('first\nsecond #秋田 https://example.org/a.png\n'+uri(2),[],1);
 const html=(compact:boolean)=>renderToStaticMarkup(createElement(QuotePreview,{reference:{id:target.id},enabled:true,known:target,compact}));
 const reference=html(true);
 assert.equal(reference.replace(' quote-card--reference',''),html(false));
 assert.match(reference,/first\nsecond/);assert.match(reference,/class="hashtag"/);
 assert.match(reference,/post-url/);assert.equal(reference.match(/class="quote-card"/g)?.length??0,0);
 assert.match(reference,/参照イベントを表示/);
});
