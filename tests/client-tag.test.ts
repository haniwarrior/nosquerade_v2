import {watchClientInfo} from '../src/clientInfo/visible';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {readFileSync} from 'node:fs';
import {clientTag,clientWebsite,safeClientWebsite,type ClientReference} from '../src/clientInfo/data';
import {ClientRepository} from '../src/clientInfo/repository';
import {PostCard} from '../src/components/PostCard';
import {ClientAttribution,ClientLabel} from '../src/components/ClientAttribution';
import {kotatsuVariant} from '../src/post/kotatsu';
import type {Note} from '../src/timeline/store';
const pubkey='a'.repeat(64),address=`31990:${pubkey}:app`,reference:ClientReference={pubkey,identifier:'app',address};
const note=(tags:string[][]=[],kind=1):Note=>({id:'b'.repeat(64),pubkey,kind,created_at:1,content:'本文',tags,sig:'0'.repeat(128)});
const signal=()=>new AbortController().signal;
test('client tags: deterministic duplicates, malformed/ambiguous addresses, kind scope',()=>{
 assert.equal(clientTag(note()),undefined);
 assert.deepEqual(clientTag(note([['client',' App ',address,'wss://relay.example.com']])),{name:'App',reference:{...reference,relayHint:'wss://relay.example.com'}});
 assert.equal(clientTag(note([['client','A'],['client','A']]))?.name,'A');
 for(const tags of [[['client','']], [['client','\nname']], [['client','a'.repeat(257)]], [['client','A'],['client','B']]])assert.equal(clientTag(note(tags)),undefined);
 for(const value of ['31990:bad:app',`31989:${pubkey}:app`,'broken'])assert.deepEqual(clientTag(note([['client','A',value]])),{name:'A'});
 for(const kind of [1,6,1111]){assert.equal(clientTag(note([['client','A']],kind))?.name,'A');for(const tags of [[['client','']], [['client','\nname']], [['client','A'],['client','B']]])assert.equal(clientTag(note(tags,kind)),undefined);}assert.equal(clientTag(note([['client','A']],7)),undefined);
 assert.equal(clientTag(note([['client','A',address,'ws://localhost']]))?.reference?.relayHint,undefined);
});
test('website metadata accepts only public DNS HTTPS; no web handler or guessed website',()=>{
 assert.equal(clientWebsite('{"website":"https://app.example.com/path?q=1"}'),'https://app.example.com/path?q=1');
 for(const input of ['http://app.example.com','javascript:alert(1)','data:text/plain,x','file:///x','https://localhost','https://app.local','https://127.0.0.1','https://192.168.0.1','https://10.0.0.1','https://[::1]','https://[::ffff:192.168.1.1]','https://2130706433','https://0x7f000001','https://u:p@app.example.com','https://example.com\\@localhost','https://example.com\n'])assert.equal(safeClientWebsite(input),undefined,input);
 for(const input of ['{','[]','null','{"web":"https://example.com/<bech32>"}','{"website":42}'])assert.equal(clientWebsite(input),undefined);
});
test('attribution lives outside PostBody and footer, none for absent/reaction, detail and repost supported',()=>{
 const n=note([['client','<App>',address]]),html=renderToStaticMarkup(createElement(PostCard,{note:n,detail:true}));
 assert.match(html,/via &lt;App&gt;/);assert.ok(html.indexOf('post-body')<html.indexOf('post-client'));assert.ok(html.indexOf('post-client')<html.indexOf('post-card__footer'));
 assert.doesNotMatch(renderToStaticMarkup(createElement(ClientAttribution,{note:note(),enabled:true})),/via/);
 assert.doesNotMatch(renderToStaticMarkup(createElement(PostCard,{note:note([['client','A']],7)})),/post-client|post-card__footer/);
 assert.match(renderToStaticMarkup(createElement(PostCard,{note:note([['client','A']],6)})),/via A/);
 assert.equal(kotatsuVariant(n.id,0),kotatsuVariant({...n,tags:[]}.id,0));
 const preview=readFileSync(new URL('../src/components/QuotePreview.tsx',import.meta.url),'utf8');assert.doesNotMatch(preview,/ClientAttribution/);
 const css=readFileSync(new URL('../src/styles/post-card.css',import.meta.url),'utf8');assert.match(css,/\.post-client \{[^}]*text-align: right/);assert.doesNotMatch(css.match(/\.post-client \{[^}]+\}/)?.[0]??'',/margin|padding|space-between/);
});
test('cache deduplicates concurrent requests, positive/negative TTL, byte/count eviction',async()=>{
 let calls=0;const repo=new ClientRepository(async()=>{calls++;return 'https://example.com';},1);
 const [a,b]=await Promise.all([repo.get(reference,signal()),repo.get(reference,signal())]);assert.equal(a,b);assert.equal(calls,1);await repo.get(reference,signal());assert.equal(calls,1);
 await repo.get({...reference,identifier:'other',address:`31990:${pubkey}:other`},signal());await repo.get(reference,signal());assert.equal(calls,3);repo.dispose();
 const negative=new ClientRepository(async()=>{calls++;throw Error('network');});const before=calls;assert.equal(await negative.get(reference,signal()),undefined);await negative.get(reference,signal());assert.equal(calls,before+1);negative.dispose();
 const clock=Date.now;let now=clock();Date.now=()=>now;
 try{let count=0;const cache=new ClientRepository(async()=>{count++;return undefined;});await cache.get(reference,signal());now+=60001;await cache.get(reference,signal());assert.equal(count,2);cache.dispose();}finally{Date.now=clock;}
});
test('cache cancellation, queue bound and stale account/relay results do not survive clear',async()=>{
 let active=0,peak=0;const repo=new ClientRepository(async(_r,s)=>{active++;peak=Math.max(peak,active);try{await new Promise<void>((_a,b)=>s.addEventListener('abort',()=>b(new DOMException('Aborted','AbortError')),{once:true}));}finally{active--;}return undefined;},128,128*1024,1);
 const a=new AbortController(),b=new AbortController();const first=repo.get(reference,a.signal),shared=repo.get(reference,b.signal);await new Promise(r=>setTimeout(r,0));
 const queued=repo.get({...reference,address:address+'2'},signal());assert.equal(await repo.get({...reference,address:address+'3'},signal()),undefined);
 a.abort();await assert.rejects(first,{name:'AbortError'});assert.equal(active,1);b.abort();await assert.rejects(shared,{name:'AbortError'});
 repo.clear();await assert.rejects(queued,{name:'AbortError'});assert.equal(peak,1);repo.dispose();
 let finish!:(s:string)=>void,calls=0;const stale=new ClientRepository(()=>{calls++;return new Promise(r=>{finish=r;});});const pending=stale.get(reference,signal());await new Promise(r=>setTimeout(r,0));stale.clear();await assert.rejects(pending,{name:'AbortError'});finish('https://old.example.com');await new Promise(r=>setTimeout(r,0));assert.equal(calls,1);stale.dispose();
});
test('warning renderers preserve diagnostics and action errors without automatic background warning UI',()=>{
 const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8'),settings=readFileSync(new URL('../src/components/RepostSettings.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(app,/reactionReports\.some/);assert.match(app,/投稿を取得できませんでした/);assert.match(app,/composeError/);assert.doesNotMatch(settings,/\{notice&&/);assert.match(settings,/kotatsuError/);
 assert.match(readFileSync(new URL('../src/components/ReactionDiagnostics.tsx',import.meta.url),'utf8'),/ownReactions\?\.notice/);
 assert.match(readFileSync(new URL('../src/nostr/ownReactions.ts',import.meta.url),'utf8'),/リアクション状態の取得が一部タイムアウト/);
});

test('verified website label is a native new-tab link; missing or unsafe URL stays plain text',()=>{
 const link=renderToStaticMarkup(createElement(ClientLabel,{name:'App',url:'https://app.example.com/path?q=original'}));assert.match(link,/href="https:\/\/app.example.com\/path\?q=original"/);assert.match(link,/target="_blank"/);assert.match(link,/rel="noopener noreferrer"/);assert.doesNotMatch(link,/onClick|button/);
 for(const url of [undefined,'javascript:alert(1)','https://127.0.0.1'])assert.equal(renderToStaticMarkup(createElement(ClientLabel,{name:'App',url})),'<span>via App</span>');
});

test('offscreen/hidden views do not prefetch, leaving view or cleanup cancels, stale responses ignored',async()=>{
 const oldDocument=Object.getOwnPropertyDescriptor(globalThis,'document'),oldObserver=globalThis.IntersectionObserver;
 let callback!:(entries:{isIntersecting:boolean}[])=>void,visible='visible',listener:(()=>void)|undefined,disconnected=false,started=0;
 class Observer{constructor(cb:typeof callback,options:unknown){callback=cb;assert.deepEqual(options,{rootMargin:'100px'});}observe(){}unobserve(){}disconnect(){disconnected=true;}}
 Object.defineProperty(globalThis,'document',{configurable:true,value:{get visibilityState(){return visible;},addEventListener:(_name:string,fn:()=>void)=>{listener=fn;},removeEventListener:()=>{listener=undefined;}}});globalThis.IntersectionObserver=Observer as unknown as typeof IntersectionObserver;
 const signals:AbortSignal[]=[],resolve:Array<(url:string)=>void>=[],results:string[]=[];
 try{
 const stop=watchClientInfo({} as Element,reference,async(_ref,signal)=>{started++;signals.push(signal);return new Promise<string>(r=>resolve.push(r));},url=>{if(url)results.push(url);});
 assert.equal(started,0);callback([{isIntersecting:false}]);assert.equal(started,0);callback([{isIntersecting:true}]);assert.equal(started,1);callback([{isIntersecting:true}]);assert.equal(started,1);
 callback([{isIntersecting:false}]);assert.equal(signals[0].aborted,true);resolve[0]('https://stale.example.com');await Promise.resolve();await Promise.resolve();assert.equal(results.length,0);
 visible='hidden';listener!();callback([{isIntersecting:true}]);assert.equal(started,1);visible='visible';listener!();callback([{isIntersecting:true}]);assert.equal(started,2);resolve[1]('https://current.example.com');await new Promise(r=>setTimeout(r,0));assert.deepEqual(results,['https://current.example.com']);
 stop();assert.equal(disconnected,true);assert.equal(signals[1].aborted,true);assert.equal(listener,undefined);callback([{isIntersecting:true}]);assert.equal(started,2);
 }finally{if(oldDocument)Object.defineProperty(globalThis,'document',oldDocument);else Reflect.deleteProperty(globalThis,'document');globalThis.IntersectionObserver=oldObserver;}
});

test('cache byte budget and positive TTL are enforced, unsafe resolver outputs are negative-cached',async()=>{
 let calls=0;const tiny=new ClientRepository(async()=>{calls++;return 'https://example.com';},128,1);await tiny.get(reference,signal());await tiny.get(reference,signal());assert.equal(calls,2);tiny.dispose();
 const unsafe=new ClientRepository(async()=>{calls++;return 'https://127.0.0.1';});const count=calls;assert.equal(await unsafe.get(reference,signal()),undefined);await unsafe.get(reference,signal());assert.equal(calls,count+1);unsafe.dispose();
 const clock=Date.now;let now=clock();Date.now=()=>now;try{let count=0;const cache=new ClientRepository(async()=>{count++;return 'https://example.com';});await cache.get(reference,signal());now+=299999;await cache.get(reference,signal());assert.equal(count,1);now+=2;await cache.get(reference,signal());assert.equal(count,2);cache.dispose();}finally{Date.now=clock;}
});

import {UserPage} from '../src/components/UserPage';
for(const kind of [1,6,1111])test(`kind ${kind} attribution is identical in outer cards, detail cards and cached user pages`,()=>{
 const n=note([['client','Shared App',address],...(kind===1111?[['E','c'.repeat(64),'',pubkey],['K','1'],['P',pubkey],['e','c'.repeat(64),'',pubkey],['k','1'],['p',pubkey]]:[])],kind),before=JSON.stringify(n);
 for(const detail of [false,true]){const html=renderToStaticMarkup(createElement(PostCard,{note:n,detail,truncate:false}));assert.match(html,/class="post-client"><span>via Shared App/);assert.equal((html.match(/via Shared App/g)??[]).length,1);}
 const cache=new Map([[pubkey,{notes:[n],until:1,more:false,loaded:true,cachedAt:Date.now()}]]),html=renderToStaticMarkup(createElement(UserPage,{pubkey,cache,card:{truncate:false}}));assert.match(html,/via Shared App/);assert.equal(JSON.stringify(n),before);
});
