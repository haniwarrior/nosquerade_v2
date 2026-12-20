import test from 'node:test';import assert from 'node:assert/strict';import {bech32} from '@scure/base';import {createElement} from 'react';import {renderToStaticMarkup as render} from 'react-dom/server';import {articleReferences} from '../src/article/references';import {articleMarkdown,type MarkdownNode} from '../src/article/markdown';import {PostBody,ProfileContext} from '../src/components/PostBody';import {QuotePreview} from '../src/components/QuotePreview';import {UserInfoContext} from '../src/user/context';import {EventRepository} from '../src/nostr/repository';import type {Note} from '../src/timeline/store';import {MAX_REFERENCES} from '../src/post/reference';
const key='b'.repeat(64),id='a'.repeat(64),second='c'.repeat(64),hex=(s:string)=>Uint8Array.from(s.match(/../g)!,x=>parseInt(x,16)),enc=(prefix:string,data:Uint8Array)=>bech32.encode(prefix,bech32.toWords(data),5000),npub=enc('npub',hex(key)),profile=enc('nprofile',Uint8Array.from([0,32,...hex(key)])),note=enc('note',hex(id)),nevent=enc('nevent',Uint8Array.from([0,32,...hex(second)]));
const article=(content:string):Note=>({kind:30023,id:'d'.repeat(64),pubkey:key,created_at:1,sig:'0'.repeat(128),tags:[['d','entry']],content});
function all(nodes:MarkdownNode[]):MarkdownNode[]{return nodes.flatMap(n=>[n,...all(n.tokens??[]),...(n.items??[]).flatMap(i=>all(i.tokens??[])),...(n.header??[]).flatMap(c=>all(c.tokens)),...(n.rows??[]).flatMap(r=>r.flatMap(c=>all(c.tokens)))]);}
function extracted(e:Note){const parsed=articleReferences(e);return all(articleMarkdown(e).tokens).flatMap(n=>parsed.nodes.get(n)??[]);}
test('article AST references preserve occurrence order including duplicates, links, headings, lists, quotes and tables',()=>{
 const e=article(`# nostr:${note}\n\nnostr:${nevent} nostr:${note}\n\n- nostr:${profile}\n\n> ${npub}\n\n| A | B |\n|---|---|\n| nostr:${npub} | [target](nostr:${note}) |`),before=JSON.stringify(e),tokens=extracted(e);
 assert.deepEqual(tokens.filter(t=>t.type==='event').map(t=>t.reference.id),[id,second,id,id]);assert.equal(tokens.filter(t=>t.type==='profile').length,3);assert.deepEqual(articleReferences(e).references.map(r=>r.id),[id,second]);assert.equal(articleReferences(e),articleReferences(e));assert.equal(JSON.stringify(e),before);
});
test('code, HTML, images and ordinary Markdown link URLs/labels are excluded; invalid identifiers remain literal',()=>{
 const raw=`nostr:${note}`,e=article('`'+raw+'`\n\n```\n'+raw+'\n'+npub+'\n```\n\n['+raw+'](https://example.com/'+npub+')\n\n![alt](https://example.com/'+npub+')\n\n<script>'+raw+'</script>\n\nnostr:note1invalid nostr:npub1invalid');assert.equal(articleReferences(e).references.length,0);assert.equal(extracted(e).some(t=>t.type==='profile'||t.type==='event'),false);assert.match(articleMarkdown(e).tokens.find(n=>n.type==='code')!.text!,new RegExp(raw));assert.match(extracted(e).filter(t=>t.type==='text').map(t=>t.text).join(''),/nostr:note1invalid/);
});
test('article limits apply across AST leaves, conflicting author constraints reject the shared ID',()=>{
 const rows=Array.from({length:40},(_,i)=>'nostr:'+enc('note',hex(i.toString(16).padStart(64,'0'))));const e=article(rows.join('\n\n'));assert.equal(articleReferences(e).references.length,MAX_REFERENCES);
 const profiles=article(Array.from({length:30},()=>npub).join('\n\n'));assert.equal(extracted(profiles).filter(t=>t.type==='profile').length,16);
 const a=enc('nevent',Uint8Array.from([0,32,...hex(id),2,32,...hex(key)])),b=enc('nevent',Uint8Array.from([0,32,...hex(id),2,32,...hex(second)]));assert.equal(articleReferences(article('nostr:'+a+'\n\nnostr:'+b)).references.length,0);
});
test('article timeline remains compact with no Reference fetch; shared Mention and inline preview markup remain safe',()=>{
 let reads=0;const e=article(`nostr:${note} nostr:${nevent} nostr:${npub}`),html=render(createElement(PostBody,{note:e,content:articleMarkdown(e).plain,truncate:false,references:false}));assert.doesNotMatch(html.replace(/<[^>]*>/g,''),new RegExp(note+'|'+nevent));assert.match(html,/参照イベントを表示/);assert.match(html,/@npub/);assert.equal(reads,0);
 const lookup=Object.assign(async()=>{reads++;return 'Name';},{peekInfo:()=>({displayName:'Display',name:'handle'})}),named=render(createElement(ProfileContext.Provider,{value:lookup},createElement(UserInfoContext.Provider,{value:()=>{}},createElement(PostBody,{note:article(npub),truncate:false}))));assert.match(named,/@Display/);assert.doesNotMatch(named,/@handle/);assert.equal(reads,0);
 const target={...e,kind:1,content:'First line\nSecond line'},preview=render(createElement(QuotePreview,{inline:true,compact:true,reference:{id:e.id},enabled:true,known:target}));assert.match(preview,/First line\nSecond line/);assert.doesNotMatch(preview,/<div|First line…/);
});
test('repeated article occurrences use existing repository sharing and failure handling',async()=>{
 let calls=0;const e={...article('target'),kind:1,id};const repo=new EventRepository(()=>undefined,async()=>{calls++;return e;});try{const refs=articleReferences(article(`nostr:${note}\n\nnostr:${note}`)).references;const values=await Promise.all(Array.from({length:5},()=>repo.getPreview(refs[0],new AbortController().signal)));assert.ok(values.every(v=>v.id===id));assert.equal(calls,1);}finally{repo.dispose();}
 const fail=new EventRepository(()=>undefined,async()=>{throw Error('missing');});try{await assert.rejects(fail.getPreview({id},new AbortController().signal),/missing/);}finally{fail.dispose();}
});

test('article header uses exactly one existing badge per type for single or multiple references, never the outer repost',async()=>{
 const {PostCard}=await import('../src/components/PostCard'),{ReferenceContext}=await import('../src/reference/context');
 for(const content of [`nostr:${note} nostr:${npub}`,`nostr:${note} nostr:${nevent} nostr:${note} nostr:${npub} nostr:${profile} ${enc('npub',hex(second))}`]){
  const e=article(content),parsed=articleReferences(e),html=render(createElement(ReferenceContext.Provider,{value:{lookup:async()=>{throw Error('render must not fetch');},open:()=>{}}},createElement(UserInfoContext.Provider,{value:()=>{}},createElement(PostCard,{note:e,detail:true,truncate:false}))));
  assert.equal((html.match(/class="reference-badge"/g)??[]).length,1);assert.equal((html.match(/class="mention-badge"/g)??[]).length,1);assert.match(html,/<span class="post-badges">.*@ Mention.*📎 Reference/s);assert.ok(parsed.mentions.length>=1);assert.equal(articleReferences(e),parsed);
  const outer=render(createElement(PostCard,{note:{...e,kind:16,content:JSON.stringify(e),tags:[['e',e.id],['k','30023']]}}));assert.doesNotMatch(outer,/class="reference-badge"|class="mention-badge"/);
 }
 const none=render(createElement(PostCard,{note:article('`nostr:'+note+'`\n\n```\n'+npub+'\n```'),detail:true}));assert.doesNotMatch(none,/class="reference-badge"|class="mention-badge"/);
});
test('article Mention list shares AST ordering and common pubkey/hint deduplication',()=>{
 const other=enc('npub',hex(second)),e=article(`${other}\n\n${npub}\n\nnostr:${profile}\n\n${other}`),parsed=articleReferences(e);
 assert.deepEqual(parsed.mentions.map(r=>r.pubkey),[second,key]);assert.equal(extracted(e).filter(t=>t.type==='profile').length,4);
 assert.equal(articleReferences(article('```\n'+npub+'\n```')).mentions.length,0);
 assert.equal(articleReferences(article('[label](https://example.com/'+npub+')')).mentions.length,0);
});
