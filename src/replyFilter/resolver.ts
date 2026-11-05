import type {Note,TimelineStore} from '../timeline/store';
import type {Lookup} from '../nostr/repository';
import {verifiedEvent} from '../nostr/validation';
import {isExpired} from 'rx-nostr';
import {replyRelation,directOwn,inboxEnabled,type ReplyFilterSettings,type Known,INBOX_BYTES} from './data';
/** One shared background consumer, 16 queued IDs, 20 starts/minute, no polling.
 * Network retries occur only after a new event/settings/known-data trigger. */
export class ReplyResolver{
 private controller=new AbortController();private active=false;private ended=false;private queue=new Map<string,import('../post/reply').EventReference>();private attempted=new Map<string,number>();private windowAt=0;private starts=0;
 private inbox=new Map<string,Note>();private scanning=false;private queued=false;
 constructor(private store:TimelineStore,private lookup:Lookup,private known:Known,private context:()=>{owner?:string;authors:readonly string[];settings:ReplyFilterSettings}){}
 reset=(clearBudget=false)=>{this.controller.abort();this.controller=new AbortController();this.queue.clear();this.inbox.clear();if(clearBudget){this.attempted.clear();this.starts=0;this.windowAt=0;}this.active=false;};
 offer=(event:Note)=>{
  if(this.ended)return;const {owner,authors,settings}=this.context();if(!owner||!inboxEnabled(settings)||authors.includes(event.pubkey))return;
  const relation=replyRelation(event,this.known);if(!relation.reply||relation.status==='invalid'||relation.reference?.expectedAuthor&&relation.reference.expectedAuthor!==owner)return;
  if(directOwn(event,owner,this.known)){this.store.receive(event);return;}
  if(relation.status==='verified')return;
  if(this.inbox.size>=32||new TextEncoder().encode(JSON.stringify([...this.inbox.values(),event])).length>INBOX_BYTES)return;
  this.inbox.set(event.id,event);this.schedule();
 };
 schedule=()=>{if(this.queued||this.ended)return;this.queued=true;queueMicrotask(()=>{this.queued=false;this.scan();});};
 private scan(){
  if(this.scanning||this.ended)return;this.scanning=true;
  try{const {owner,settings}=this.context();if(!owner)return;
   for(const [id,n]of this.inbox){const r=replyRelation(n,this.known);if(r.status!=='unknown'){this.inbox.delete(id);if(inboxEnabled(settings)&&directOwn(n,owner,this.known))this.store.receive(n);}}
   this.store.refreshReplyView();
   this.queue.clear();
   const events=[...(inboxEnabled(settings)?this.inbox.values():[]),...(settings.scope==='following'||settings.scope==='own'?this.store.retainedEvents():[])];
   for(const n of events){const r=replyRelation(n,this.known);if(r.status!=='unknown'||!r.reference||this.queue.size>=16)continue;const key=r.reference.id;if(Date.now()-(this.attempted.get(key)??-Infinity)<60_000)continue;this.queue.set(key,{...r.reference,relayHint:undefined});}
   this.drain();
  }finally{this.scanning=false;}
 }
 private drain(){
  if(this.active||this.ended)return;const now=Date.now();if(now-this.windowAt>=60_000){this.windowAt=now;this.starts=0;}
  if(this.starts>=20)return;const next=this.queue.entries().next().value;if(!next)return;const [id,ref]=next;this.queue.delete(id);this.attempted.delete(id);this.attempted.set(id,now);while(this.attempted.size>128)this.attempted.delete(this.attempted.keys().next().value!);
  this.starts++;this.active=true;const epoch=this.controller,signal=epoch.signal;
  // Constraints are applied per reply after the cryptographically valid parent is cached.
  Promise.resolve().then(()=>this.lookup({id:ref.id,expectedKind:ref.expectedKind},signal)).then(async parent=>{
   if(signal.aborted||isExpired(parent)||parent.id!==ref.id||parent.kind!==(ref.expectedKind??1)||!await verifiedEvent(parent))return;
   if(!signal.aborted)this.store.rememberReplyParent(parent);
  },()=>{}).finally(()=>{if(this.controller!==epoch)return;this.active=false;this.schedule();});
 }
 dispose=()=>{this.ended=true;this.reset();};
}
