import {coordinateOf} from '../post/coordinate';
import {referenceMatches} from '../post/comment';
import type {Note,TimelineStore} from '../timeline/store';
import type {Lookup} from '../nostr/repository';
import {LookupError} from '../nostr/repository';
import type {Diagnostic} from '../diagnostics';
import {verifiedEvent} from '../nostr/validation';
import {isExpired} from 'rx-nostr';
import {replyRelation,directOwn,ownMention,type ReplyFilterSettings,type Known,INBOX_CACHE_BYTES,INBOX_COUNT} from './data';
export const PARENT_LIMITS={starts:120,windowMs:60_000,timeoutMs:8000,retryMs:1000,attempts:2};
/** One low-priority shared-queue consumer. Finite retries, bounded candidates and starts. */
export class ReplyResolver{
 private controller=new AbortController();private active=false;private ended=false;private queue=new Map<string,import('../post/reply').EventReference>();
 private attempted=new Map<string,{count:number;next:number}>();private windowAt=0;private starts=0;private wake?:ReturnType<typeof setTimeout>;
 private inbox=new Map<string,Note>();private scanning=false;private queued=false;
 constructor(private store:TimelineStore,private lookup:Lookup,private known:Known,private context:()=>{owner?:string;authors:readonly string[];settings:ReplyFilterSettings;mentions?:ReplyFilterSettings},private diagnostic?:Diagnostic,private limits=PARENT_LIMITS){}
 reset=(clearBudget=false)=>{this.controller.abort();clearTimeout(this.wake);this.wake=undefined;this.controller=new AbortController();this.queue.clear();this.inbox.clear();this.attempted.clear();if(clearBudget){this.starts=0;this.windowAt=0;}this.active=false;};
 private inboxOnly=new WeakSet<Note>();
 isolateInbox=()=>{this.inbox.clear();this.schedule();};
 isolateHome=()=>{for(const n of this.inbox.values())this.inboxOnly.add(n);};
 offer=(event:Note,inboxOnly=false)=>{
  if(inboxOnly)this.inboxOnly.add(event);
  if(this.ended)return;const {owner}=this.context();if(!owner)return;
  if(ownMention(event,owner)){this.store.receiveInbox(event);if(!inboxOnly)this.store.receive(event);return;}
  const relation=replyRelation(event,this.known);if(!relation.reply||relation.status==='invalid'||relation.reference?.expectedAuthor&&relation.reference.expectedAuthor!==owner)return;
  if(directOwn(event,owner,this.known)){this.store.receiveInbox(event);if(!inboxOnly)this.store.receive(event);return;}
  if(relation.status==='verified'||this.inbox.has(event.id))return;
  const candidates=[...this.inbox.values(),event].sort((a,b)=>b.created_at-a.created_at||a.id.localeCompare(b.id));
  this.inbox.clear();let bytes=2;
  for(const n of candidates){const size=new TextEncoder().encode(JSON.stringify(n)).length+1;if(this.inbox.size>=INBOX_COUNT||bytes+size>INBOX_CACHE_BYTES)continue;bytes+=size;this.inbox.set(n.id,n);}
  if(!this.inbox.has(event.id))this.diagnostic?.('reply-parent.candidate-budget');this.schedule();
 };
 schedule=()=>{if(this.queued||this.ended)return;this.queued=true;queueMicrotask(()=>{this.queued=false;this.scan();});};
 private scan(){
  if(this.scanning||this.ended)return;this.scanning=true;
  try{const {owner}=this.context();if(!owner)return;
   for(const [id,n]of this.inbox){const r=replyRelation(n,this.known);if(r.status!=='unknown'){this.inbox.delete(id);if(directOwn(n,owner,this.known)){this.store.receiveInbox(n);if(!this.inboxOnly.has(n))this.store.receive(n);}}}
   this.store.refreshReplyView();this.queue.clear();
   const events=[...this.inbox.values(),...this.store.retainedEvents()];let next=Infinity;const now=Date.now();
   for(const n of events){const r=replyRelation(n,this.known);if(r.status!=='unknown'||!r.reference||this.queue.size>=INBOX_COUNT)continue;const key=r.reference.id,attempt=this.attempted.get(key);if(attempt&&attempt.count>=this.limits.attempts)continue;if(attempt&&attempt.next>now){next=Math.min(next,attempt.next);continue;}this.queue.set(key,{...r.reference,relayHint:undefined});}
   // Only IDs still needed by bounded candidates/retained events retain retry bookkeeping.
   const needed=new Set(events.map(n=>replyRelation(n,this.known).reference?.id));for(const id of this.attempted.keys())if(!needed.has(id))this.attempted.delete(id);
   if(Number.isFinite(next))this.wakeAt(next);this.drain();
  }finally{this.scanning=false;}
 }
 private wakeAt(at:number){if(this.wake)return;this.wake=setTimeout(()=>{this.wake=undefined;this.schedule();},Math.max(1,at-Date.now()));}
 private drain(){
  if(this.active||this.ended)return;const now=Date.now();if(now-this.windowAt>=this.limits.windowMs){this.windowAt=now;this.starts=0;}
  if(!this.queue.size)return;
  if(this.starts>=this.limits.starts){this.diagnostic?.('reply-parent.budget',{pending:this.queue.size});this.wakeAt(this.windowAt+this.limits.windowMs);return;}
  const [id,ref]=this.queue.entries().next().value!;this.queue.delete(id);const count=(this.attempted.get(id)?.count??0)+1;this.attempted.set(id,{count,next:now+this.limits.retryMs});
  this.starts++;this.active=true;const epoch=this.controller,operation=new AbortController(),signal=AbortSignal.any([epoch.signal,operation.signal]);let timedOut=false;
  const timer=setTimeout(()=>{timedOut=true;operation.abort();},this.limits.timeoutMs);
  // Article ID lookups need the article purpose and the original coordinate proof.
  const preserveReference=!!coordinateOf(ref)||ref.expectedKind===30023;
  Promise.resolve().then(()=>this.lookup(preserveReference?{...ref,lowPriority:true}:{id:ref.id,expectedKind:ref.expectedKind,lowPriority:true},signal)).then(async parent=>{
   if(signal.aborted||isExpired(parent)||(preserveReference?!referenceMatches(ref,parent):parent.id!==ref.id)||parent.kind!==(ref.expectedKind??1)||!await verifiedEvent(parent)){if(!signal.aborted)this.diagnostic?.('reply-parent.invalid');return;}
   if(!signal.aborted)this.store.rememberReplyParent(parent);
  },error=>{if(epoch.signal.aborted)return;const reason=timedOut?'timeout':error instanceof LookupError?(error.reason??error.code):'network';this.diagnostic?.('reply-parent.failed',{reason,attempt:count});if(reason==='not-found'||reason==='invalid')this.attempted.set(id,{count:this.limits.attempts,next:Infinity});}).finally(()=>{clearTimeout(timer);if(this.controller!==epoch)return;this.active=false;this.schedule();});
 }
 dispose=()=>{this.ended=true;this.reset();};
}
