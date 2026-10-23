import type { Note } from '../timeline/store';
import { isEventId, type EventReference } from '../post/reply';
export type Lookup = (reference: EventReference, signal: AbortSignal) => Promise<Note>;
export class LookupError extends Error {
  constructor(public code: 'not-found' | 'network' | 'timeout' | 'invalid') { super(code); }
}
export const aborted = () => new DOMException('Aborted', 'AbortError');
export class EventRepository {
  private cache = new Map<string, {event: Note; size: number}>();
  private size = 0;
  private disposed = false;
  private active?: {id:string; controller:AbortController; promise:Promise<Note>; users:number};
  constructor(private held: (id:string)=>Note|undefined, private lookup: Lookup,
    private maxCount=50, private maxBytes=2*1024*1024) {}
  private remember(event: Note) {
    const size=new TextEncoder().encode(JSON.stringify(event)).length;
    if (size>this.maxBytes) return;
    const previous=this.cache.get(event.id);
    if(previous) { this.size-=previous.size;this.cache.delete(event.id); }
    this.cache.set(event.id,{event,size});this.size+=size;
    while(this.cache.size>this.maxCount || this.size>this.maxBytes) {
      const key=this.cache.keys().next().value!;this.size-=this.cache.get(key)!.size;this.cache.delete(key);
    }
  }
  get = (reference: EventReference, signal: AbortSignal): Promise<Note> => {
    if(this.disposed) return Promise.reject(new LookupError('network'));
    if(signal.aborted) return Promise.reject(aborted());
    if(!isEventId(reference.id)) return Promise.reject(new LookupError('invalid'));
    const held=this.held(reference.id) ?? this.cache.get(reference.id)?.event;
    if(held) {this.remember(held); return Promise.resolve(held);}
    if(this.active?.id!==reference.id || this.active.controller.signal.aborted) {
      this.active?.controller.abort();
      const controller=new AbortController();
      const operation={id:reference.id,controller,promise:undefined as unknown as Promise<Note>,users:0};
      this.active=operation;
      operation.promise=Promise.resolve().then(()=>{
        if(controller.signal.aborted) throw aborted();
        return this.lookup(reference,controller.signal);
      }).then(event=>{
        if(controller.signal.aborted) throw aborted();
        if(event.id!==reference.id || event.kind!==1) throw new LookupError('invalid');
        this.remember(event);return event;
      }).finally(()=>{if(this.active===operation) this.active=undefined;});
    }
    const operation=this.active;
    operation.users++;
    return new Promise((resolve,reject)=>{
      let done=false;
      const finish=(fn:()=>void)=>{
        if(done) return;done=true;signal.removeEventListener('abort',cancel);
        operation.users--;if(operation.users===0) operation.controller.abort();fn();
      };
      const cancel=()=>finish(()=>reject(aborted()));
      signal.addEventListener('abort',cancel,{once:true});
      operation.promise.then(value=>finish(()=>resolve(value)),error=>finish(()=>reject(error)));
    });
  };
  clear = () => {this.active?.controller.abort();this.active=undefined;this.cache.clear();this.size=0;};
  dispose = () => {this.disposed=true;this.clear();};
}
