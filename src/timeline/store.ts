import {parseCoordinate,coordinateMatches} from '../post/coordinate';
import {retainedBytes} from '../post/repostEvidence';
import {showHome,showInbox,ownMention,replyFilterSettings,directOwn,replyRelation,limitForeign,PARENT_BYTES,PARENT_COUNT,INBOX_PARENT_BYTES,INBOX_PARENT_COUNT,type ReplyFilterSettings,type Known} from '../replyFilter/data';
import {supportedPost,supportedComment} from '../post/comment';
import type {ScrollPosition} from '../persistence/data';
import {reactionTarget,type KnownEvent} from '../post/reaction';
import {isExpired} from 'rx-nostr';
import type { EventPacket, ConnectionState } from 'rx-nostr';
import { HISTORY_LIMIT, VISIBLE_LIMIT, PENDING_LIMIT, SEEN_LIMIT, LIST_BYTES } from '../nostr/config';
export type Note = EventPacket['event'];
export type RelayView = { url: string; state: ConnectionState; closed: boolean };
export interface TimelineReport {url:string;totalAuthors:number;parts:number;sent:number;confirmed:number;failedAuthors:number;waitingAuthors:number;error?:string}
export interface ReactionReport {url:string;status:'planning'|'sent'|'live'|'skipped'|'closed'|'error';message?:string}
export interface TimelineSnapshot {
  yaminabe?:boolean;
  inboxNotes?:readonly Note[];inboxPendingCount?:number;
  visibleNotes?:readonly Note[];visiblePendingCount?:number;
  owner?:string; restoration?:{token:number;position?:ScrollPosition};
  reactionReports:readonly ReactionReport[];
  timelineReports:readonly TimelineReport[];
  revision: number;
  notes: readonly Note[];
  pendingCount: number;
  pendingOverflow: boolean;
  relays: readonly RelayView[];
}
const compare = (a: Note, b: Note) => b.created_at - a.created_at || a.id.localeCompare(b.id);
const bytes = retainedBytes;
function bounded(notes: Note[], count: number, maxBytes=LIST_BYTES): Note[] {
  let size = 0;
  return notes.sort(compare).slice(0, count).filter(note => {
    size += bytes(note);
    return size <= maxBytes;
  });
}

export class TimelineStore {
  private snapshot: TimelineSnapshot;
  private listeners = new Set<() => void>();
  private seen = new Set<string>();
  private pending: Note[] = [];
  private reactionOwner?:string;
  private knownReactionTarget?:KnownEvent;
  private mute?:{owner?:string;show:(key:string)=>boolean};
  setMuteFilter=(owner:string|undefined,show?:((key:string)=>boolean))=>{this.mute=show?{owner,show}:undefined;this.refreshReplyView();};
  private showMute=(note:Note)=>!this.mute||this.mute.owner!==this.snapshot.owner||this.mute.show(note.pubkey);
  private filter?:{owner?:string;authors:Set<string>;settings:ReplyFilterSettings;mentions:ReplyFilterSettings;known?:Known};
  private feedTab:'home'|'inbox'='home';private inboxAtTop=false;private inboxVisited=false;private inboxShown:Note[]=[];private inboxPending:Note[]=[];
  private parents=new Map<string,Note>();
  knownEvent=(id:string):Note|undefined=>{const a=parseCoordinate(id);return a?[...this.parents.values()].filter(n=>coordinateMatches(a,n)&&!isExpired(n)).sort(compare)[0]:this.findEvent(id)??this.parents.get(id)??this.filter?.known?.(id);};
  replyParents=()=>[...this.parents.values()];
  inboxEvents=()=>[...new Map([...this.inboxShown,...this.inboxPending].map(n=>[n.id,n])).values()];
  restoreInbox=(owner:string,notes:readonly Note[],parents:readonly Note[]=[])=>{
    if(this.snapshot.owner!==owner)return;
    for(const parent of parents)this.rememberReplyParent(parent);
    const valid=notes.filter(n=>[1,1111].includes(n.kind)&&!isExpired(n)&&supportedPost(n,this.knownEvent)&&(directOwn(n,owner,this.knownEvent)||ownMention(n,owner)));
    this.inboxPending=bounded([...new Map([...valid,...this.inboxPending].map(n=>[n.id,n])).values()].filter(n=>!this.inboxShown.some(e=>e.id===n.id)),100,2*1024*1024);this.publish({});
  };
  // Do not project pre-refresh home rows back into a replaced inbox.
  private homeOnly=new WeakSet<Note>();
  private historyLimit=HISTORY_LIMIT;
  // Explicit older pages extend the local display window only on the requesting store.
  appendHistory=(older:Note[])=>{
    const previous=this.snapshot.notes;
    const rows=new Map([...previous,...older.filter(n=>!this.pending.some(p=>p.id===n.id))].map(n=>[n.id,n]));
    const notes=bounded([...rows.values()],VISIBLE_LIMIT);
    if(notes.length<=previous.length)return false;
    this.historyLimit=Math.max(this.historyLimit,notes.filter(n=>n.created_at<=this.startedAt).length);
    this.publish({notes});
    return true;
  };
  replaceFeed=(tab:'home'|'inbox')=>{
    if(tab==='inbox'){
      this.homeOnly=new WeakSet([...this.snapshot.notes,...this.pending,...this.normalHome]);
      this.inboxShown=[];this.inboxPending=[];this.inboxVisited=true;this.awardQueue.inbox.clear();
      this.inboxAtTop=this.feedTab==='inbox';
      this.publish({});
      return;
    }
    this.awardQueue.home.clear();
    this.historyLimit=HISTORY_LIMIT;
    this.startedAt=Math.floor(Date.now()/1000);
    this.restoring=false;
    this.atTop=this.feedTab==='home';
    const notes=this.snapshot.notes.filter(n=>n.kind===7);
    this.pending=this.pending.filter(n=>n.kind===7);
    this.seen=new Set([...notes,...this.pending].map(n=>n.id));
    this.publish({notes,pendingCount:this.pending.length,pendingOverflow:false,restoration:undefined});
  };
  private inboxSource=(n:Note)=>!this.homeOnly.has(n)&&(!this.snapshot.yaminabe||this.filter?.authors.has(n.pubkey));
  retainedEvents=()=>[...new Map([...[...this.snapshot.notes,...this.pending].filter(n=>!this.snapshot.yaminabe||this.filter?.authors.has(n.pubkey)),...this.inboxShown,...this.inboxPending].map(n=>[n.id,n])).values()];
  setReplyFilter=(owner:string|undefined,authors:readonly string[],settings:ReplyFilterSettings,known?:Known,mentions:ReplyFilterSettings=replyFilterSettings(null))=>{this.filter={owner,authors:new Set(authors),settings,mentions,known};this.refreshReplyView();};
  rememberReplyParent=(event:Note)=>{this.parents.delete(event.id);this.parents.set(event.id,event);let size=[...this.parents.values()].reduce((n,e)=>n+bytes(e),0);while(this.parents.size>PARENT_COUNT+INBOX_PARENT_COUNT||size>PARENT_BYTES+INBOX_PARENT_BYTES){const id=this.parents.keys().next().value!;size-=bytes(this.parents.get(id)!);this.parents.delete(id);}this.refreshReplyView();};
  private visible=(notes:readonly Note[])=>notes.filter(n=>this.showMute(n)&&(this.snapshot.yaminabe||!this.filter||showHome(n,this.filter.owner,this.filter.authors,this.filter.settings,this.filter.mentions,this.knownEvent)));
  refreshReplyView=()=>{
    const view=this.projectFeeds(true),old=this.snapshot;
    if(old.visibleNotes===view.visibleNotes&&old.visiblePendingCount===view.visiblePendingCount&&
       old.inboxNotes===view.inboxNotes&&old.inboxPendingCount===view.inboxPendingCount)return;
    this.snapshot={...old,...view};
    this.listeners.forEach(listener=>listener());
  };
  private foreign=(n:Note)=>!this.snapshot.yaminabe&&!!this.filter&&n.kind!==7&&n.pubkey!==this.filter.owner&&!this.filter.authors.has(n.pubkey);
  private atTop = true;
  private updateHolds=new Set<symbol>();
  /** Additional UI reasons share the existing pending buffers; pause(false) cannot release them. */
  holdUpdates=()=>{const token=Symbol();this.updateHolds.add(token);return ()=>{this.updateHolds.delete(token);};};
  updatesHeld=()=>this.updateHolds.size>0;
  private paused = false;private restoring=false;private restoreSequence=0;
  pause = (value: boolean) => {this.paused=value;};
  setRelayUrls = (urls: readonly string[], resetClosed=false) => {
    this.publish({relays:urls.map(url=>{
      const previous=this.snapshot.relays.find(r=>r.url===url);
      return {url,state:previous?.state??'initialized',closed:resetClosed?false:previous?.closed??false};
    })});
  };
  findEvent = (id: string) => this.snapshot.notes.find(n=>n.id===id) ?? this.pending.find(n=>n.id===id) ?? this.inboxShown.find(n=>n.id===id) ?? this.inboxPending.find(n=>n.id===id) ?? this.awards.find(n=>n.id===id&&!isExpired(n));
  constructor(private startedAt: number, urls: readonly string[]) {
    this.snapshot = { reactionReports:[], timelineReports:[], revision: 0, notes: [], pendingCount: 0, pendingOverflow: false,
      relays: urls.map(url => ({ url, state: 'initialized', closed: false })) };
  }
  setTimelineReports = (timelineReports:readonly TimelineReport[]) => this.publish({timelineReports});
  setReactionReports=(reactionReports:readonly ReactionReport[])=>this.publish({reactionReports});
  setReactionOwner=(owner:string|undefined,known?:KnownEvent)=>{
    this.knownReactionTarget=known;if(this.reactionOwner===owner)return;this.reactionOwner=owner;
    const removed=[...this.snapshot.notes,...this.pending].filter(n=>n.kind===7&&(!owner||!reactionTarget(n,owner,known??this.findEvent)));
    const invalid=new Set(removed.map(n=>n.id));for(const note of removed)this.seen.delete(note.id);
    this.pending=this.pending.filter(n=>!invalid.has(n.id));
    if(removed.length)this.publish({notes:this.snapshot.notes.filter(n=>!invalid.has(n.id)),pendingCount:this.pending.length,pendingOverflow:this.pending.length>0&&this.snapshot.pendingOverflow});
  };
  revalidateReactions=()=>{
    const valid=(n:Note)=>n.kind===16?supportedPost(n,this.knownReactionTarget??this.findEvent):n.kind===1111?supportedComment(n,this.knownReactionTarget??this.findEvent):n.kind!==7||!!reactionTarget(n,this.reactionOwner,this.knownReactionTarget??this.findEvent);
    const notes=this.snapshot.notes.filter(valid),pending=this.pending.filter(valid);
    if(notes.length!==this.snapshot.notes.length||pending.length!==this.pending.length){this.pending=pending;this.publish({notes,pendingCount:pending.length,pendingOverflow:pending.length>0&&this.snapshot.pendingOverflow});}
  };
  // Only the normal home can enter IndexedDB. Keep at most one cache-sized slice
  // while the open feed is active; inbox and personal reactions stay live.
  private normalHome:readonly Note[]=[];
  cacheNotes=()=>this.snapshot.yaminabe?[...this.normalHome,...this.snapshot.notes.filter(n=>n.kind===7)]:this.snapshot.notes;
  setYaminabe=(value:boolean)=>{
    if(!!this.snapshot.yaminabe===value)return;
    this.restoring=false;
    if(value)this.normalHome=bounded(this.snapshot.notes.filter(n=>n.kind!==7),HISTORY_LIMIT);
    const notes=this.select([...this.snapshot.notes.filter(n=>n.kind===7),...(value?[]:this.normalHome.filter(n=>!isExpired(n)))],VISIBLE_LIMIT);
    if(!value)this.normalHome=[];
    this.pending=this.pending.filter(n=>n.kind===7);
    this.seen=new Set([...notes,...this.pending].map(n=>n.id));
    this.publish({yaminabe:value,notes,pendingCount:this.pending.length,pendingOverflow:false,restoration:undefined});
  };
  reset = (keepReactions=false,owner=this.snapshot.owner) => {
    this.homeOnly=new WeakSet();this.normalHome=[];this.restoring=false;this.parents.clear();this.inboxShown=[];this.inboxPending=[];this.inboxVisited=false;this.inboxAtTop=false;this.feedTab='home';
    this.pending=keepReactions?this.pending.filter(n=>n.kind===7):[];this.seen.clear();
    const notes=keepReactions?this.snapshot.notes.filter(n=>n.kind===7):[];
    for(const n of [...notes,...this.pending])this.seen.add(n.id);
    this.publish({owner,restoration:undefined,revision:this.snapshot.revision+1,notes,pendingCount:this.pending.length,pendingOverflow:keepReactions&&this.pending.length>0&&this.snapshot.pendingOverflow,relays:this.snapshot.relays.map(r=>({...r,closed:false}))});
  };
  /** Same-account changes retain visible intersection and pending state; never bump revision. */
  retainAuthors=(authors:readonly string[])=>{
    const allowed=new Set(authors),keep=(n:Note)=>n.kind===7||allowed.has(n.pubkey)||n.pubkey===this.snapshot.owner&&replyRelation(n,this.knownEvent).reply||directOwn(n,this.snapshot.owner,this.knownEvent)||ownMention(n,this.snapshot.owner);
    const removed=[...this.snapshot.notes,...this.pending].filter(n=>!keep(n));for(const n of removed)this.seen.delete(n.id);
    this.pending=this.pending.filter(keep);this.publish({notes:this.snapshot.notes.filter(keep),pendingCount:this.pending.length,pendingOverflow:!!this.pending.length&&this.snapshot.pendingOverflow});
  };
  restore=(notes:readonly Note[],position?:ScrollPosition,parents:readonly Note[]=[],separateInbox=false)=>{
    if(separateInbox)for(const note of notes)this.homeOnly.add(note);
    for(const parent of parents)this.rememberReplyParent(parent);
    notes=notes.filter(n=>n.kind===7||supportedPost(n,id=>notes.find(e=>e.id===id)));
    if(this.snapshot.yaminabe){
      this.normalHome=bounded(notes.filter(n=>n.kind!==7),HISTORY_LIMIT);
      notes=notes.filter(n=>n.kind===7);position=undefined;
    }
    if(!notes.length)return;
    this.restoring=true;this.atTop=false;
    const known=new Map([...this.snapshot.notes,...notes].map(n=>[n.id,n]));
    const merged=bounded(limitForeign([...known.values()].filter(n=>n.kind===7||supportedPost(n,id=>known.get(id))).sort(compare),this.foreign),VISIBLE_LIMIT);
    for(const note of merged)this.seen.add(note.id);
    while(this.seen.size>SEEN_LIMIT)this.seen.delete(this.seen.values().next().value!);
    this.publish({notes:merged,restoration:{token:++this.restoreSequence,position}});
  };
  finishRestore=()=>{this.restoring=false;};
  isRestoring=()=>this.restoring;
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  // Award membership is shared, but each tab reveals live arrivals independently.
  private awards:Note[]=[];
  private awardQueue={home:new Set<string>(),inbox:new Set<string>()};
  setAwards=(events:Note[],fresh?:string)=>{
    this.awards=bounded([...new Map(events.map(n=>[n.id,n])).values()],32,2*1024*1024);
    for(const tab of ['home','inbox'] as const){
      const queue=this.awardQueue[tab];
      if(fresh&&(this.feedTab!==tab||this.paused||this.updatesHeld()||!(tab==='home'?this.atTop:this.inboxAtTop)))queue.add(fresh);
      for(const id of queue)if(!this.awards.some(n=>n.id===id))queue.delete(id);
    }
    this.publish({});
  };
  private awardRows(tab:'inbox'|'home',pending=false){
    return this.awards.filter(e=>this.awardQueue[tab].has(e.id)===pending&&!isExpired(e)&&this.showMute(e)&&e.tags.some(t=>t[0]==='p'&&t[1]===this.snapshot.owner));
  }
  private addInbox(event:Note){
    if(!this.filter?.owner||![1,1111].includes(event.kind)||isExpired(event)||!supportedPost(event,this.knownEvent)||!(directOwn(event,this.filter.owner,this.knownEvent)||ownMention(event,this.filter.owner))||[...this.inboxShown,...this.inboxPending].some(n=>n.id===event.id))return;
    if(this.feedTab==='inbox'&&this.inboxAtTop&&!this.paused&&!this.updatesHeld())this.inboxShown=bounded([...this.inboxShown,event],100,2*1024*1024);
    else this.inboxPending=bounded([...this.inboxPending,event],100,2*1024*1024);
  }
  receiveInbox=(event:Note)=>{this.addInbox(event);this.publish({});};
  setFeedTab=(tab:'home'|'inbox')=>{this.feedTab=tab;if(tab==='home')this.atTop=false;else{this.inboxAtTop=false;if(!this.inboxVisited){this.inboxVisited=true;this.awardQueue.inbox.clear();this.inboxShown=bounded([...this.inboxShown,...this.inboxPending],100,2*1024*1024);this.inboxPending=[];}}this.publish({});};
  private inboxVisible=(notes:readonly Note[])=>this.filter?notes.filter(n=>this.showMute(n)&&!isExpired(n)&&showInbox(n,this.filter!.owner,this.filter!.authors,this.filter!.settings,this.filter!.mentions,this.knownEvent)):[];
  // ReplyResolver rechecks after every publication. Compare exactly the rows and
  // pending counts that subscribers see, including the independent award queues.
  private projectFeeds(includeHome:boolean){
    for(const n of [...this.snapshot.notes,...this.pending])if(this.inboxSource(n))this.addInbox(n);
    const rows=(tab:'home'|'inbox',notes:Note[],previous?:readonly Note[])=>{
      // Awards have independent storage, but no extra display slots. Preserve
      // live home arrivals outside the history budget, as in select().
      const awards=this.awardRows(tab);
      let next=notes;
      if(awards.length){
        const merged=[...notes,...awards].sort(compare);
        let count=HISTORY_LIMIT;
        if(tab==='home'){
          const live=merged.findIndex(n=>n.created_at<=this.startedAt);
          // Do not shrink a wider range already held by the tab.
          count=Math.min(VISIBLE_LIMIT,Math.max(notes.length,live<0?merged.length:live+HISTORY_LIMIT));
        }
        next=merged.slice(0,count);
      }
      return previous?.length===next.length&&previous.every((n,i)=>n===next[i])?previous:next;
    };
    return {
      inboxNotes:rows('inbox',this.inboxVisible(this.inboxShown),this.snapshot.inboxNotes),
      inboxPendingCount:this.inboxVisible(this.inboxPending).length+this.awardRows('inbox',true).length,
      ...(includeHome?{
        visibleNotes:rows('home',this.visible(this.snapshot.notes),this.snapshot.visibleNotes),
        visiblePendingCount:this.visible(this.pending).length+this.awardRows('home',true).length,
      }:{})
    };
  }
  private publish(update: Partial<TimelineSnapshot>) {
    this.snapshot = { ...this.snapshot, ...update };
    const includeHome=!!(this.filter||this.mute||this.awards.length||this.snapshot.visibleNotes);
    this.snapshot={...this.snapshot,...this.projectFeeds(includeHome)};
    this.listeners.forEach(listener => listener());
  }
  setAtTop = (value: boolean) => {
    if(this.restoring)return;
    if(this.feedTab==='inbox'){this.inboxAtTop=value;if(value&&!this.paused&&!this.updatesHeld()&&(this.inboxPending.length||this.awardQueue.inbox.size))this.revealPending();return;}
    this.atTop = value;
    if (value && !this.paused&&!this.updatesHeld() && (this.pending.length > 0||this.awardQueue.home.size)) this.revealPending();
  };
  /** History stays capped across all kinds, independently of EOSE and arrival order. */
  private select(notes:Note[],count:number){
    notes=limitForeign([...notes].sort(compare),this.foreign);
    const history=notes.filter(n=>n.created_at<=this.startedAt).sort(compare).slice(0,this.historyLimit);
    return bounded([...history,...notes.filter(n=>n.created_at>this.startedAt)],count);
  }
  receive = (event: Note) => this.receiveHome(event);
  receiveHome = (event: Note,homeOnly=false) => {
    if(homeOnly)this.homeOnly.add(event);
    if(this.inboxSource(event))this.addInbox(event);
    if (isExpired(event) || (!supportedPost(event,this.knownReactionTarget??this.findEvent) && event.kind!==7) || this.seen.has(event.id) ||
        this.snapshot.notes.some(n => n.id === event.id) || this.pending.some(n => n.id === event.id)) return;
    if(event.kind===7&&!reactionTarget(event,this.reactionOwner,this.knownReactionTarget??this.findEvent))return;
    this.seen.add(event.id);
    if (this.seen.size > SEEN_LIMIT) this.seen.delete(this.seen.values().next().value!);
    // Never mutate the visible array while the user is reading older posts.
    if (!(homeOnly&&this.feedTab!=='home')&&(this.feedTab!=='home' || !this.atTop || this.paused || this.updatesHeld())) {
      const history=new Set(limitForeign([...this.snapshot.notes,...this.pending,event].sort(compare),this.foreign).filter(n=>n.created_at<=this.startedAt).slice(0,this.historyLimit).map(n=>n.id));
      const combined = limitForeign([...this.pending, event].sort(compare),this.foreign).filter(n=>n.created_at>this.startedAt||history.has(n.id));
      this.pending = bounded(combined, PENDING_LIMIT);
      this.publish({ pendingCount: this.pending.length,
        pendingOverflow: this.snapshot.pendingOverflow || this.pending.length < combined.length });
      if(event.kind===1||event.kind===1068||event.kind===1111)this.revalidateReactions();
      return;
    }
    this.publish({notes:this.select([...this.snapshot.notes,event],VISIBLE_LIMIT)});
    if(event.kind===1||event.kind===1068||event.kind===1111)this.revalidateReactions();
  };
  revealPending = () => {
    if(this.updatesHeld())return;
    this.awardQueue[this.feedTab].clear();
    if(this.feedTab==='inbox'){this.inboxAtTop=true;this.inboxShown=bounded([...this.inboxShown,...this.inboxPending],100,2*1024*1024);this.inboxPending=[];this.publish({});return;}
    this.atTop = true;
    const notes = this.select([...this.snapshot.notes, ...this.pending], VISIBLE_LIMIT);
    this.pending = [];
    this.publish({ notes, pendingCount: 0, pendingOverflow: false });
  };
  connection = (url: string, state: ConnectionState) => {
    this.publish({ relays: this.snapshot.relays.map(relay => relay.url.replace(/\/$/, '') === url.replace(/\/$/, '')
      ? { ...relay, state, closed: state === 'connected' ? false : relay.closed } : relay) });
  };
  closeSubscription = (url: string) => {
    this.publish({ relays: this.snapshot.relays.map(relay => relay.url.replace(/\/$/, '') === url.replace(/\/$/, '')
      ? { ...relay, closed: true } : relay) });
  };
}
