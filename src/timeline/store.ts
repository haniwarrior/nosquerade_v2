import type { EventPacket, ConnectionState } from 'rx-nostr';
import { HISTORY_LIMIT, VISIBLE_LIMIT, PENDING_LIMIT, SEEN_LIMIT, LIST_BYTES } from '../nostr/config';
export type Note = EventPacket['event'];
export type RelayView = { url: string; state: ConnectionState; closed: boolean };
export interface TimelineReport {url:string;totalAuthors:number;parts:number;sent:number;confirmed:number;failedAuthors:number;waitingAuthors:number;error?:string}
export interface TimelineSnapshot {
  timelineReports:readonly TimelineReport[];
  revision: number;
  notes: readonly Note[];
  pendingCount: number;
  pendingOverflow: boolean;
  relays: readonly RelayView[];
}
const compare = (a: Note, b: Note) => b.created_at - a.created_at || a.id.localeCompare(b.id);
const bytes = (event: Note) => new TextEncoder().encode(JSON.stringify(event)).length;
function bounded(notes: Note[], count: number): Note[] {
  let size = 0;
  return notes.sort(compare).slice(0, count).filter(note => {
    size += bytes(note);
    return size <= LIST_BYTES;
  });
}

export class TimelineStore {
  private snapshot: TimelineSnapshot;
  private listeners = new Set<() => void>();
  private seen = new Set<string>();
  private pending: Note[] = [];
  private atTop = true;
  private paused = false;
  pause = (value: boolean) => {this.paused=value;};
  setRelayUrls = (urls: readonly string[], resetClosed=false) => {
    this.publish({relays:urls.map(url=>{
      const previous=this.snapshot.relays.find(r=>r.url===url);
      return {url,state:previous?.state??'initialized',closed:resetClosed?false:previous?.closed??false};
    })});
  };
  findEvent = (id: string) => this.snapshot.notes.find(n=>n.id===id) ?? this.pending.find(n=>n.id===id);
  constructor(private startedAt: number, urls: readonly string[]) {
    this.snapshot = { timelineReports:[], revision: 0, notes: [], pendingCount: 0, pendingOverflow: false,
      relays: urls.map(url => ({ url, state: 'initialized', closed: false })) };
  }
  setTimelineReports = (timelineReports:readonly TimelineReport[]) => this.publish({timelineReports});
  reset = () => {
    this.startedAt=Math.floor(Date.now()/1000);
    this.pending=[];this.seen.clear();
    this.publish({revision:this.snapshot.revision+1,notes:[],pendingCount:0,pendingOverflow:false,relays:this.snapshot.relays.map(r=>({...r,closed:false}))});
  };
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private publish(update: Partial<TimelineSnapshot>) {
    this.snapshot = { ...this.snapshot, ...update };
    this.listeners.forEach(listener => listener());
  }
  setAtTop = (value: boolean) => {
    this.atTop = value;
    if (value && !this.paused && this.pending.length > 0) this.revealPending();
  };
  receive = (event: Note) => {
    if ((event.kind !== 1 && event.kind !== 6) || this.seen.has(event.id) ||
        this.snapshot.notes.some(n => n.id === event.id) || this.pending.some(n => n.id === event.id)) return;
    this.seen.add(event.id);
    if (this.seen.size > SEEN_LIMIT) this.seen.delete(this.seen.values().next().value!);
    // Never mutate the visible array while the user is reading older posts.
    if (!this.atTop || this.paused) {
      const combined = [...this.pending, event];
      this.pending = bounded(combined, PENDING_LIMIT);
      this.publish({ pendingCount: this.pending.length,
        pendingOverflow: this.snapshot.pendingOverflow || this.pending.length < combined.length });
      return;
    }
    // All relays may each return 50 historical events. Keep only the newest 50
    // across relays initially; future events can grow the window to 200.
    const limit = event.created_at < this.startedAt
      ? Math.max(HISTORY_LIMIT, this.snapshot.notes.length) : VISIBLE_LIMIT;
    this.publish({ notes: bounded([...this.snapshot.notes, event], limit) });
  };
  revealPending = () => {
    this.atTop = true;
    const notes = bounded([...this.snapshot.notes, ...this.pending], VISIBLE_LIMIT);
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
