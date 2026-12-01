import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bech32} from '@scure/base';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {quotePresentation,decodeQuoteLink,quoteDisplayContent} from '../src/post/quote';
import {replyTarget} from '../src/post/reply';
import {PostCard} from '../src/components/PostCard';
import {EventRepository} from '../src/nostr/repository';
import {PreviewQueue} from '../src/nostr/previewQueue';
import {DetailController} from '../src/detail/controller';
import type {Note} from '../src/timeline/store';
const id=(n:number)=>n.toString(16).padStart(64,'0');
const note=(n:number,tags:string[][]=[],content='本文'):Note=>({id:id(n),pubkey:'a'.repeat(64),kind:1,created_at:n,content,tags,sig:'b'.repeat(128)});
const bytes=(hex:string)=>Uint8Array.from(hex.match(/../g)!.map(v=>parseInt(v,16)));
const encode=(prefix:string,data:Uint8Array)=>'nostr:'+bech32.encode(prefix,bech32.toWords(data),5000);
const noteUri=encode('note',bytes(id(2)));
const nevent=(kind=1)=>encode('nevent',Uint8Array.from([0,32,...bytes(id(2)),1,19,...new TextEncoder().encode('wss://quote.example'),3,4,0,0,0,kind]));
const signal=()=>new AbortController().signal;
const tick=()=>new Promise<void>(r=>setImmediate(r));
test('q-tag IDs and corresponding note/nevent links; safe hints, unrelated links and body text stay intact',()=>{
  assert.equal(decodeQuoteLink(noteUri)?.id,id(2));assert.equal(decodeQuoteLink(nevent())?.id,id(2));
  const original=note(1,[['q',id(2),'wss://safe.example']],`前 ${noteUri}\n後 ${nevent()} <img src=x>`);
  const result=quotePresentation(original);assert.deepEqual(result.target,{id:id(2),relayHint:'wss://safe.example',expectedKind:1});assert.equal(result.content,'前 \n後  <img src=x>');assert.ok(original.content.includes(noteUri));
  const otherUri=encode('note',bytes(id(3)));assert.equal(quotePresentation(note(1,[['q',id(2)]],otherUri)).content,otherUri);
  assert.equal(quotePresentation(note(1,[],noteUri)).target,undefined);
  const supportedLink=nevent(6);assert.equal(quotePresentation(note(1,[['q',id(2)]],supportedLink)).content,'');assert.equal(quotePresentation(note(1,[['q',id(2)]],supportedLink)).target?.expectedKind,6);
  assert.equal(quotePresentation(note(1,[['q',id(2)]],`x${noteUri}`)).content,`x${noteUri}`);
  assert.equal(quotePresentation(note(1,[['q',id(2),'ws://127.0.0.1']],nevent())).target?.relayHint,'wss://quote.example');
});
test('malformed/ambiguous/address quotes are not guessed and Reply stays independent',()=>{
  for(const tags of [[['q','bad']],[['q',id(1)]],[['q',id(2)],['q',id(3)]],[['q','30023:'+id(2)+':test']],[['q',id(2),'', 'bad']], [['q',id(2),{}]]] as unknown[]){
    assert.equal(quotePresentation({id:id(1),kind:1,tags,content:noteUri}).target,undefined);
  }
  assert.equal(decodeQuoteLink(noteUri.slice(0,-1)+'x'),undefined);
  assert.equal(decodeQuoteLink(encode('nevent',Uint8Array.from([0,32,1]))),undefined);
  const event=note(1,[['e',id(3),'','reply'],['q',id(2)]]);assert.equal(replyTarget(event)?.id,id(3));assert.equal(quotePresentation(event).target?.id,id(2));
  assert.equal(replyTarget(note(1,[['q',id(2)]])),undefined);
});
test('PostCard renders red Quote and independent Reply, safe text, single non-recursive embed; render does not fetch',()=>{
  let calls=0;const event=note(1,[['q',id(2)],['e',id(3),'','reply']],`<script>alert(1)</script> ${noteUri}`);
  const html=renderToStaticMarkup(createElement(PostCard,{note:event,onReply:()=>{},onQuote:()=>{},getQuote:async()=>{calls++;return note(2,[['q',id(4)]]);}}));
  assert.match(html,/quote-badge/);assert.match(html,/↩\uFE0E Reply/);assert.match(html,/“ ” Quote/);assert.doesNotMatch(html,/↩\uFE0F/);assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/nostr:note1/);assert.equal((html.match(/class="quote-card"/g)??[]).length,1);assert.equal(calls,0);
  const ordinary=renderToStaticMarkup(createElement(PostCard,{note:note(4),onQuote:()=>{}}));assert.doesNotMatch(ordinary,/quote-card|quote-badge/);
});
test('automatic reference previews serialize, detail bypasses the queue, same-ID joins and cancellation keeps modal alive',async()=>{
  const {seckeySigner}=await import('@rx-nostr/crypto');const signer=seckeySigner('b'.repeat(64));const [one,two,three]=await Promise.all([1,2,3].map(created_at=>signer.signEvent({kind:1,created_at,content:'signed',tags:[]})));
  let calls=0;const pending=new Map<string,{resolve:(n:Note)=>void;signal:AbortSignal}>();
  const repo=new EventRepository(()=>undefined,(r,s)=>{calls++;return new Promise(resolve=>pending.set(r.id!,{resolve,signal:s}));});
  const {referenceLookup}=await import('../src/reference/lookup');const previews=referenceLookup(repo.getPreview),firstAbort=new AbortController(),first=previews({id:one.id},firstAbort.signal),second=previews({id:two.id},signal());
  const detail=new DetailController(repo.get);
  try{await tick();assert.equal(calls,1);detail.open({id:one.id},id(9),'quote');firstAbort.abort();await assert.rejects(first,{name:'AbortError'});assert.equal(pending.get(one.id)!.signal.aborted,false);assert.equal(calls,1);
  pending.get(one.id)!.resolve(one);for(let i=0;i<10&&!detail.getSnapshot().note;i++)await tick();assert.equal(detail.getSnapshot().note?.id,one.id);assert.equal(detail.getSnapshot().referenceType,'quote');
  await tick();assert.equal(calls,2);detail.follow({id:three.id});await tick();assert.equal(calls,3);assert.equal(pending.get(two.id)!.signal.aborted,false);
  pending.get(three.id)!.resolve(three);await tick();assert.equal(detail.getSnapshot().referenceType,'reply');detail.back();for(let i=0;i<10&&detail.getSnapshot().note?.id!==one.id;i++)await tick();assert.equal(detail.getSnapshot().note?.id,one.id);
  pending.get(two.id)!.resolve(two);await second;assert.equal((await previews({id:one.id},signal())).id,one.id);assert.equal(calls,3);
  }finally{detail.close();repo.dispose();}
});
test('bounded preview queue rejects overload and aborts queued/active work; late results cannot cache after clear',async()=>{
  let started=0;const queue=new PreviewQueue((_r,s)=>new Promise((_resolve,reject)=>{started++;s.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')));}),2);
  const a=new AbortController(),b=new AbortController(),c=new AbortController();const one=queue.get({id:id(1)},a.signal),two=queue.get({id:id(2)},b.signal),three=queue.get({id:id(3)},c.signal);
  await tick();assert.equal(started,1);await assert.rejects(queue.get({id:id(4)},signal()),/busy/);
  b.abort();await assert.rejects(two,{name:'AbortError'});a.abort();await assert.rejects(one,{name:'AbortError'});await tick();assert.equal(started,2);
  queue.dispose();await assert.rejects(three,{name:'AbortError'});
  let finish!:(n:Note)=>void,calls=0;const repo=new EventRepository(()=>undefined,()=>{calls++;return new Promise(resolve=>finish=resolve);});
  const old=repo.getPreview({id:id(1)},signal());await tick();repo.clear();await assert.rejects(old,{name:'AbortError'});finish(note(1));await tick();
  const fresh=repo.getPreview({id:id(1)},signal());await tick();assert.equal(calls,2);finish(note(1));await fresh;repo.dispose();
});

test('Primal iOS q-less quotes require a matching marked mention; no p tag required',()=>{
  const uri='nostr:nevent1qqsdhz7wqrgnvnh23zhhzc388l565rxu3savjnzfsrgctjfyxutt3wsrfgm6n';
  const target='db8bce00d1364eea88af7162273fe9aa0cdc8c3ac94c4980d185c9243716b8ba';
  const event=note(1,[['e',target,'','mention'],['client','Primal iOS']],`引用\n${uri}`);
  assert.equal(decodeQuoteLink(uri)?.id,target);
  assert.deepEqual(quotePresentation(event),{target:{id:target},content:'引用'});
  assert.equal(replyTarget(event),undefined);
  const html=renderToStaticMarkup(createElement(PostCard,{note:event,onQuote:()=>{}}));
  assert.match(html,/quote-badge/);assert.match(html,/quote-card/);assert.doesNotMatch(html,/nostr:nevent/);
  assert.equal(event.content,`引用\n${uri}`);
  for(const tags of [[['e',id(2),'','root']],[['e',id(2),'','reply']],[['e',id(2)]],[['e',id(3),'','mention']],[['e','bad','','mention']],[['e',id(2),null,'mention']]]){
    assert.equal(quotePresentation({...note(1),tags,content:noteUri}).target,undefined);
  }
  assert.equal(quotePresentation(note(1,[['e',id(2),'','mention']],'mention only')).target,undefined);
  assert.equal(quotePresentation(note(1,[['e',id(2),'','mention']],noteUri.slice(0,-1)+'x')).target,undefined);
  assert.equal(quotePresentation(note(1,[['e',id(2),'ws://127.0.0.1','mention']],nevent())).target?.relayHint,'wss://quote.example');
});
test('q precedence and ambiguous compatibility references do not invent targets or hide unrelated links',()=>{
  const other=encode('note',bytes(id(3)));
  const both=`${noteUri}\n${other}`;
  const conflict=note(1,[['q',id(3)],['e',id(2),'','mention']],both);
  assert.equal(quotePresentation(conflict).target?.id,id(3));assert.equal(quoteDisplayContent(conflict),noteUri);
  const malformed=note(1,[['q','bad'],['e',id(2),'','mention']],noteUri);
  assert.equal(quotePresentation(malformed).target,undefined);assert.equal(quoteDisplayContent(malformed),noteUri);
  for(const tags of [[['q',id(2)],['q',id(3)]],[['e',id(2),'','mention'],['e',id(3),'','mention']]]){
    const event=note(1,tags,`本文\n${both}\n残る本文`);
    assert.equal(quotePresentation(event).target,undefined);assert.equal(quoteDisplayContent(event),event.content,'ambiguous quote links retain an access path');
  }
});
test('shared inner/outer formatting strips matched links without recursive rendering or changing ordinary whitespace',()=>{
  for(const tags of [[['q',id(2)]],[['e',id(2),'','mention']]]){
    const event=note(4,tags,`引用を引用\n${noteUri}`);
    assert.equal(quoteDisplayContent(event),'引用を引用');assert.equal(quotePresentation(event).content,'引用を引用');
    assert.equal(quoteDisplayContent({...event,content:`前\r\n${noteUri}\r\n後`}), '前\r\n後');
    assert.equal(quoteDisplayContent({...event,content:`  本文  \n\n${noteUri}\n続き\n`}), '  本文  \n\n続き\n');
    const other=encode('note',bytes(id(3)));
    assert.equal(quoteDisplayContent({...event,content:`${noteUri}\n${other}`}),other);
    assert.equal(quoteDisplayContent({...event,content:'通常\n\nの本文  '}),'通常\n\nの本文  ');
  }
});

test('preview removes trailing blank lines after quote removal, preserving interior lines and source',()=>{
  for(const separator of ['\n','\r\n']){
    const content=`てすてす${separator}${separator}${noteUri}${separator}  ${separator}`;
    const event=note(4,[['q',id(2)]],content);
    assert.equal(quoteDisplayContent(event),'てすてす');assert.equal(event.content,content);
    const multiline=`1行目${separator}${separator}2行目${separator}${noteUri}${separator}`;
    assert.equal(quoteDisplayContent({...event,content:multiline}),`1行目${separator}${separator}2行目`);
    const long='長い本文'.repeat(1000);
    assert.equal(quoteDisplayContent({...event,content:long+separator+noteUri+separator}),long);
    const unchanged=`通常の本文${separator}${separator}`;
    assert.equal(quoteDisplayContent({...event,content:unchanged}),unchanged);
  }
});
