import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bech32} from '@scure/base';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {postPresentation} from '../src/post/presentation';
import {mentionTargets} from '../src/post/mention';
import {reactionTarget,reactionContent} from '../src/post/reaction';
import {PostCard} from '../src/components/PostCard';
import {TimelineStore,type Note} from '../src/timeline/store';
import {watchFollowTimeline} from '../src/timeline/follow';
import type {AccountController,AccountState} from '../src/account/controller';
import {EventRepository} from '../src/nostr/repository';
const self='a'.repeat(64),other='b'.repeat(64),id='c'.repeat(64);
const note=(tags:string[][]=[],content='本文',kind=1):Note=>({id:'d'.repeat(64),pubkey:other,kind,tags,content,created_at:10,sig:'e'.repeat(128)});
const parent={...note(),id,pubkey:self};
const uri=(key:string,prefix='npub')=>{const bytes=Uint8Array.from(key.match(/../g)!.map(v=>parseInt(v,16)));return 'nostr:'+bech32.encode(prefix,bech32.toWords(prefix==='npub'?bytes:Uint8Array.from([0,32,...bytes])),5000);};
const state=(event:Note,viewer:string|undefined=self,source?:Note)=>postPresentation(event,viewer,source).state.header;
const reaction=(tags:string[][]=[['e',id],['p',self]],content='+')=>note(tags,content,7);
test('directed Reply requires valid thread; p participants, root replies, consistent author hints and held parent work',()=>{
  for(const tags of [[['e',id,'','reply'],['p',self]],[['e',id,'','root'],['p',self]],[['e',id,'','reply',self]],[['e',id],['p',self]]])assert.equal(state(note(tags)),'directed');
  assert.equal(postPresentation(note([['e',id,'','reply']]),self,undefined,()=>parent).state.header,'directed');
  for(const tags of [[['p',self]],[['e',id,'','reply'],['p',other]],[['e','bad','','reply'],['p',self]],[['e',id,'','reply',self],['e',id,'','reply',other],['p',self]],[['e',id,'','reply','bad'],['p',self]]])assert.equal(state(note(tags)),'standard');
  assert.equal(postPresentation(note([['e',id,'','reply',self]]),self,undefined,()=>({...parent,pubkey:other})).state.header,'standard');
});
test('directed Mention checks all explicit target keys, NIP27 and indexed p tags, independent of notifications/names',()=>{
  for(const content of [uri(self),uri(other)+' '+uri(self,'nprofile'),'#[1]']){
    const event=note([['p',other],['p',self]],content);
    assert.ok(mentionTargets(event).has(self));assert.equal(state(event),'directed');assert.equal(state(event,other),content==='#[1]'?'standard':content.includes(uri(other))?'directed':'standard');
  }
  for(const event of [note([['p',self]],'hello'),note([['p',self]],uri(other)),note([],'nostr:npub1bad')])assert.equal(state(event),'standard');
});
test('Quote including Primal and Repost require verified resolved/held original author, not event/p-tag author',()=>{
  const noteLink='nostr:'+bech32.encode('note',bech32.toWords(Uint8Array.from(id.match(/../g)!.map(v=>parseInt(v,16)))));
  const quotes=[note([['q',id],['p',self]]),note([['e',id,'','mention'],['p',self]],noteLink)];
  const repost=note([['e',id],['p',self]],JSON.stringify(parent),6);
  for(const event of [...quotes,repost]){
    assert.equal(state(event),'standard');assert.equal(state(event,self,parent),'directed');
    assert.equal(state(event,self,{...parent,pubkey:other}),'standard');assert.equal(state(event,self,{...parent,id:'f'.repeat(64)}),'standard');
    assert.equal(postPresentation(event,undefined,parent).state.header,'standard');assert.equal(state(event,other,parent),'standard');
    assert.equal(postPresentation(event,self,undefined,()=>parent).state.header,'directed');
  }
  assert.equal(state({...note(),pubkey:self}),'standard');
});
test('NIP25 uses final p/e tags, rejects missing/malformed/conflicting kinds and known target authors',()=>{
  assert.equal(reactionTarget(reaction(),self),id);
  assert.equal(reactionTarget(reaction([['e','f'.repeat(64)],['e',id],['p',other],['p',self],['k','1']]),self),id);
  for(const tags of [[],[['p',self]],[['e',id]],[['e',id],['p',self],['p',other]],[['e',id],['e','bad'],['p',self]],[['e',id],['p',self],['p','bad']],[['e',id],['p',self],['k','6']],[['e',id],['p',self],['k','1'],['k','6']],[['e',id,'',other],['p',self]],[['e',id],['p',self],['a','30023:'+self+':x']]])assert.equal(reactionTarget(reaction(tags),self),undefined);
  assert.equal(reactionTarget(reaction(),undefined),undefined);assert.equal(reactionTarget(reaction(),other),undefined);
  assert.equal(reactionTarget(reaction(),self,()=>({...parent,pubkey:other})),undefined);
  assert.equal(reactionTarget(reaction(),self,()=>({...parent,kind:6})),undefined);
  assert.equal(reactionTarget(reaction(),self,()=>parent),id);
  assert.equal(reactionTarget({...reaction(),tags:[['e',id],['p',self,{}]]},self),undefined);
});
test('Reaction values are bounded, custom emoji use own safe tags, no profile lookups or HTML injection',()=>{
  for(const [content,text] of [['+','❤️'],['','❤️'],['-','👎'],['🔥','🔥'],['😂','😂'],[':cat:',':cat:']])assert.equal(reactionContent(content),text);
  for(const value of ['x'.repeat(10000),'{"event":1}','[1,2]','a\nb'])assert.equal(reactionContent(value),'リアクション内容を表示できません');
  for(const content of ['+', '', '-', '🔥', '<script>x</script>', ':cat:']){
    const event=reaction([['e',id],['p',self],['emoji','cat','https://emoji.example/cat.png']],content),original=JSON.stringify(event);
    const html=renderToStaticMarkup(createElement(PostCard,{note:event,viewer:self}));
    assert.match(html,/data-state="directed"/);assert.match(html,/♡ Reaction/);assert.match(html,/reaction-body/);
    assert.doesNotMatch(html,/<a |<script|post-profile/);assert.equal(JSON.stringify(event),original);
    if(content===':cat:'){assert.match(html,/alt=":cat:"/);assert.match(html,/loading="lazy"/);assert.doesNotMatch(html,/src=/);}
  }
});
test('Reaction store shares ordering/dedup/pending/200 bounds and retains reactions on follow-only reset',()=>{
  const store=new TimelineStore(0,[]);store.setReactionOwner(self);
  store.receive(parent);const r={...reaction(),created_at:20};store.receive(r);store.receive(r);
  assert.deepEqual(store.getSnapshot().notes.map(n=>n.kind),[7,1]);store.setAtTop(false);
  store.receive({...r,id:'f'.repeat(64),created_at:21});assert.equal(store.getSnapshot().pendingCount,1);
  store.reset(true);assert.equal(store.getSnapshot().notes.length,1);assert.equal(store.getSnapshot().pendingCount,1);
  store.setAtTop(true);assert.equal(store.getSnapshot().notes.length,2);
  for(let n=100;n<400;n++)store.receive({...r,id:n.toString(16).padStart(64,'0'),created_at:Math.floor(Date.now()/1000)+n});assert.equal(store.getSnapshot().notes.length,200);
  store.setAtTop(false);for(let n=500;n<800;n++)store.receive({...r,id:n.toString(16).padStart(64,'0'),created_at:n});assert.equal(store.getSnapshot().pendingCount,200);
  store.setReactionOwner(other);assert.equal(store.getSnapshot().notes.length,0);assert.equal(store.getSnapshot().pendingCount,0);
  store.receive(r);assert.equal(store.getSnapshot().pendingCount,0);
});
test('combined initial history stays 100, combined lists remain byte/count bounded, late held contradictions remove reactions',()=>{
  const store=new TimelineStore(1000,[]);store.setReactionOwner(self);
  for(let n=1;n<=80;n++){
    store.receive({...note(),id:n.toString(16).padStart(64,'0'),created_at:n});
    store.receive({...reaction(),id:(n+100).toString(16).padStart(64,'0'),created_at:n});
  }
  assert.equal(store.getSnapshot().notes.length,100);assert.ok(store.getSnapshot().notes.every(n=>n.created_at>=31));
  store.receive({...parent,pubkey:other,created_at:999});assert.equal(store.getSnapshot().notes.some(n=>n.kind===7),false);
});
test('repository peek never fetches and notifying a new cached target can revalidate already held reactions',async()=>{
  const store=new TimelineStore(0,[]),repo=new EventRepository(store.findEvent,async()=>({...parent,pubkey:other}));
  store.setReactionOwner(self,repo.peek);const end=repo.subscribe(store.revalidateReactions);
  store.receive(reaction());assert.equal(repo.peek(id),undefined);assert.equal(store.getSnapshot().notes.length,1);
  await repo.get({id},new AbortController().signal);assert.equal(store.getSnapshot().notes.length,0);assert.equal(repo.peek(id)?.pubkey,other);
  end();repo.dispose();
});
test('account binding enables recipient subscription only when follow result settles, including empty/missing/error, and clears on logout',()=>{
  let state={pubkey:self,busy:false,follow:{status:'loading',keys:[]}} as unknown as AccountState;
  let changed=()=>{};const targets:(string|undefined)[]=[];
  const fake={getSnapshot:()=>state,subscribe:(fn:()=>void)=>{changed=fn;return ()=>{};}} as AccountController;
  const binding=watchFollowTimeline(fake,()=>{},owner=>targets.push(owner));assert.equal(targets.at(-1),undefined);
  for(const status of ['missing','error'] as const){state={...state,follow:{status,keys:[]}};changed();assert.equal(targets.at(-1),self);}
  state={...state,pubkey:undefined};changed();assert.equal(targets.at(-1),undefined);binding.unsubscribe();
});

test('mixed Reaction/follow payloads keep original byte budget',()=>{
  const store=new TimelineStore(0,[]);store.setReactionOwner(self);
  for(let n=1;n<200;n++)store.receive({...reaction(),id:n.toString(16).padStart(64,'0'),created_at:n,content:'x'.repeat(60000)});
  assert.ok(store.getSnapshot().notes.length<200);assert.ok(new TextEncoder().encode(JSON.stringify(store.getSnapshot().notes)).length<=4*1024*1024+201);
});

test('all directed types share one whole header band in timeline and detail, standard posts stay standard',()=>{
 const cases=[reaction(),note([['e',id,'','reply',self]]),note([],uri(self)),note([['q',id]]),note([['e',id],['p',self]],JSON.stringify(parent),6)];
 for(const event of cases)for(const detail of [false,true]){
  const html=renderToStaticMarkup(createElement(PostCard,{note:event,viewer:self,getKnownEvent:()=>parent,detail,onReply:()=>{},onQuote:()=>{},onRepost:()=>{},onReaction:()=>{}}));
  assert.equal((html.match(/class="post-top" data-state="directed"/g)??[]).length,1);
  assert.match(html,/<div class="post-top" data-state="directed"><time[\s\S]*<span class="post-badges">/);
 }
 const standard=renderToStaticMarkup(createElement(PostCard,{note:note(),viewer:self}));assert.match(standard,/class="post-top" data-state="standard"/);
});

test('received reaction preview accepts only complete emoji and NIP-25 defaults',()=>{
 for(const value of ['+','','-','❤️','👩🏽‍💻','🏳️‍🌈','plain','hello😀',':missing:']){
  const event=reaction([['e',id],['p',self]],value);
  const html=renderToStaticMarkup(createElement(PostCard,{note:event,viewer:self}));
  const expected=['plain','hello😀',':missing:'].includes(value)?0:1;
  assert.equal(html.match(/data-emoji-preview=/g)?.length??0,expected,value);
  assert.ok(html.includes(reactionContent(value)));
  assert.doesNotMatch(html,/custom-emoji-preview/);
 }
});
