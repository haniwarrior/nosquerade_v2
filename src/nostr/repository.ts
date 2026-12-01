import {coordinateOf,coordinateKey,referenceKey,validCoordinate} from '../post/coordinate';
import {displayableEvent,markUnsupportedEvent} from '../event/display';
import {repostEvidence,rememberRepost,retainedBytes} from '../post/repostEvidence';
import {eventPageKind} from '../event/data';
import {resolveGenericRepost} from './genericReposts';
import {validPoll} from '../poll/data';
import {mediaPostKind,validMediaPost} from '../post/mediaPost';
import {validReaction} from '../post/reactionEvent';
import {replyableComment} from '../post/comment';
import {recordEventSource,eventSource} from './eventSource';
import {safeRelayHint} from './relayHint';
import {validArticle,parseArticleAddress,addressKey} from '../article/data';
import {displayableComment} from '../post/comment';
import {isExpired} from 'rx-nostr';
import {supportedComment,referenceMatches} from '../post/comment';
import {verifiedEvent,embeddedNote} from './validation';
import {PreviewQueue} from './previewQueue';
import type { Note } from '../timeline/store';
import {isEventId} from '../post/reply';
import type {DisplayReference} from '../post/coordinate';
export type Lookup = (reference: DisplayReference, signal: AbortSignal) => Promise<Note>;
export const lookupKey=(reference:DisplayReference)=>coordinateOf(reference)?'a:'+coordinateKey(coordinateOf(reference)!):reference.purpose==='reference'?`reference:${reference.id}:${reference.expectedKind??'any'}:${reference.expectedAuthor??'any'}`:reference.purpose==='page'?`page:${reference.id}:${reference.expectedKind??'any'}`:reference.address?'a:'+addressKey(reference.address):`${reference.id}:${reference.expectedKind??1}:${reference.expectedKind===1111&&reference.purpose==='display'?'display':'thread'}`;
export class LookupError extends Error {
  constructor(public code: 'not-found' | 'network' | 'timeout' | 'invalid' | 'busy' | 'unsupported',public kind?:number,public reason?:'closed',public event?:Note) { super(code); }
}
export const aborted = () => new DOMException('Aborted', 'AbortError');
export class EventRepository {
  private listeners=new Set<()=>void>();
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};};
  peek=(id:string,display=false):Note|undefined=>{const held=this.held(id),event=held&&(held.kind===1||validPoll(held)||held.kind===7&&validReaction(held)||held.kind===1111&&(display?displayableComment(held):supportedComment(held)))?held:this.cache.get(id)?.event;return event&&eventPageKind(event.kind)&&event.kind!==30023&&!isExpired(event)&&(event.kind!==1111||(display?displayableComment(event):supportedComment(event)))?event:undefined;};
  private cache = new Map<string, {event: Note; size: number}>();
  private size = 0;
  private coordinates=new Map<string,{id:string;checkedAt:number}>();
  private disposed = false;
  private operations=new Map<string,{controller:AbortController;promise:Promise<Note>;users:number}>();
  private detail?:{id:string;controller:AbortController};
  private previews=new PreviewQueue((reference,signal)=>this.acquire(reference,signal));
  constructor(private held: (id:string)=>Note|undefined, private lookup: Lookup,
    private maxCount=50, private maxBytes=2*1024*1024) {}
  private remember(event: Note) {
    const size=retainedBytes(event);
    if (size>this.maxBytes) return;
    const previous=this.cache.get(event.id);
    if(previous) { this.size-=previous.size;this.cache.delete(event.id); }
    this.cache.set(event.id,{event,size});this.size+=size;
    if(previous?.event!==event)this.listeners.forEach(listener=>listener());
    while(this.cache.size>this.maxCount || this.size>this.maxBytes) {
      const key=this.cache.keys().next().value!;this.size-=this.cache.get(key)!.size;this.cache.delete(key);
    }
  }
  /** Page admission shares transport, cache, in-flight users and crypto boundaries. */
  private async validatePage(event:Note,reference:DisplayReference,signal:AbortSignal){
    if(!referenceMatches(reference,event)||isExpired(event)||!await verifiedEvent(event))throw new LookupError('invalid');signal.throwIfAborted();
    if(!eventPageKind(event.kind)){markUnsupportedEvent(event);this.remember(event);throw new LookupError('unsupported',event.kind,undefined,event);}
    if(event.kind===16){const checked={...event};if(!await resolveGenericRepost(checked,this.getBackground,signal,id=>this.held(id)??this.cache.get(id)?.event))throw new LookupError('invalid');rememberRepost(event,repostEvidence(checked)!);}
    if(!displayableEvent(event))throw new LookupError('invalid');
    signal.throwIfAborted();return event;
  }
  private acquire = (reference: DisplayReference, signal: AbortSignal): Promise<Note> => {
    if(this.disposed) return Promise.reject(new LookupError('network'));
    if(signal.aborted) return Promise.reject(aborted());
    const generic=reference.purpose==='reference',page=reference.purpose==='page',coordinate=coordinateOf(reference);
    if(coordinate&&(!validCoordinate(coordinate)||reference.threadRoot||reference.expectedAuthor!==undefined&&reference.expectedAuthor!==coordinate.pubkey||reference.expectedKind!==undefined&&reference.expectedKind!==coordinate.kind))return Promise.reject(new LookupError('invalid'));
    if(generic&&(reference.threadRoot||!coordinate&&!isEventId(reference.id)||reference.expectedAuthor!==undefined&&!isEventId(reference.expectedAuthor)||reference.expectedKind!==undefined&&(!Number.isSafeInteger(reference.expectedKind)||reference.expectedKind<0||reference.expectedKind>0xffffffff)))return Promise.reject(new LookupError('invalid'));
    if(page&&(reference.address||reference.threadRoot||!isEventId(reference.id)))return Promise.reject(new LookupError('invalid'));
    if(!page&&!generic&&((!reference.address&&!isEventId(reference.id))||(reference.address&&(!parseArticleAddress(addressKey(reference.address))||reference.purpose!=='article'||reference.expectedKind!==30023))||reference.expectedKind!==undefined&&![1,7,20,21,22,1068,1111,30023].includes(reference.expectedKind)||reference.expectedKind===30023&&reference.purpose!=='article'||reference.expectedKind!==undefined&&mediaPostKind(reference.expectedKind)&&reference.purpose!=='media')) return Promise.reject(new LookupError('invalid'));
    const alias=coordinate?this.coordinates.get(coordinateKey(coordinate)):undefined;
    const candidate=coordinate?(alias&&Date.now()-alias.checkedAt<60000?this.cache.get(alias.id)?.event:undefined):page||generic?(this.held(reference.id!)??this.cache.get(reference.id!)?.event):(reference.purpose==='article'||reference.purpose==='media')?this.cache.get(reference.id!)?.event:this.peek(reference.id!,reference.purpose==='display'||reference.threadRoot?.kind===7);
    const held=candidate;
    if((page||generic)&&held&&!isExpired(held))return this.validatePage(held,reference,signal).then(event=>{this.remember(event);return event;});
    if(held&&!isExpired(held)) {if(!referenceMatches(reference,held))return Promise.reject(new LookupError('invalid'));if(mediaPostKind(held.kind)||held.kind===1068||held.kind===7||held.kind===1111)return verifiedEvent(held).then(valid=>{if(signal.aborted)throw aborted();if(!valid)throw new LookupError('invalid');this.remember(held);return held;});this.remember(held); return Promise.resolve(held);}
    const key=coordinate?lookupKey(reference):generic?`reference:${reference.id}`:lookupKey(reference);let operation=this.operations.get(key);
    if(!operation||operation.controller.signal.aborted){
      const controller=new AbortController(),current={controller,promise:undefined as unknown as Promise<Note>,users:0};operation=current;this.operations.set(key,current);
      current.promise=Promise.resolve().then(async()=>{
        if(controller.signal.aborted)throw aborted();
        const embedded=!page&&!generic&&reference.expectedKind!==6&&reference.expectedKind!==16&&!reference.address&&reference.embeddedEvent?await embeddedNote(reference.id!,reference.embeddedEvent,reference.expectedKind as Parameters<typeof embeddedNote>[2]??1):undefined;
        if(controller.signal.aborted)throw aborted();
        return embedded??this.lookup({...reference,expectedKind:generic&&!coordinate?undefined:reference.expectedKind,expectedAuthor:generic&&!coordinate?undefined:reference.expectedAuthor},controller.signal);
      }).then(async event=>{
        if(controller.signal.aborted)throw aborted();
        if(page||generic){try{const checked=await this.validatePage(event,generic&&!coordinate?{...reference,expectedKind:undefined,expectedAuthor:undefined}:reference,controller.signal);this.remember(checked);if(coordinate)this.rememberCoordinate(coordinateKey(coordinate),checked.id);return checked;}catch(error){if(coordinate&&error instanceof LookupError&&error.code==='unsupported'&&error.event)this.rememberCoordinate(coordinateKey(coordinate),error.event.id);throw error;}}
        if((!reference.address&&event.id!==reference.id)||![1,7,20,21,22,1068,1111,30023].includes(event.kind)||mediaPostKind(event.kind)&&(reference.purpose!=='media'||!validMediaPost(event)||!await verifiedEvent(event))||event.kind===1068&&(!validPoll(event)||!await verifiedEvent(event))||event.kind===7&&(!validReaction(event)||!await verifiedEvent(event))||event.kind===30023&&(reference.purpose!=='article'||!validArticle(event)||!await verifiedEvent(event)||!referenceMatches(reference,event))||event.kind===1111&&(!(reference.purpose==='display'?displayableComment(event):reference.threadRoot?.kind===7?replyableComment(event):supportedComment(event))||!await verifiedEvent(event))||isExpired(event))throw new LookupError('invalid');if((mediaPostKind(event.kind)||event.kind===30023||event.kind===1068||event.kind===7||event.kind===1111)&&reference.embeddedEvent&&!eventSource(event)){const hint=safeRelayHint(reference.relayHint);if(hint)recordEventSource(event,hint);}this.remember(event);if(reference.address){const address=addressKey(reference.address);this.coordinates.delete(address);this.coordinates.set(address,{id:event.id,checkedAt:Date.now()});while(this.coordinates.size>this.maxCount)this.coordinates.delete(this.coordinates.keys().next().value!);}return event;
      }).finally(()=>{if(this.operations.get(key)===current)this.operations.delete(key);});
    }
    operation.users++;
    return new Promise((resolve,reject)=>{
      let done=false;
      const finish=(fn:()=>void)=>{
        if(done) return;done=true;signal.removeEventListener('abort',cancel);
        operation.users--;if(operation.users===0) operation.controller.abort();fn();
      };
      const cancel=()=>finish(()=>reject(aborted()));
      signal.addEventListener('abort',cancel,{once:true});
      operation.promise.then(value=>finish(()=>referenceMatches(reference,value)?resolve(value):reject(new LookupError('invalid'))),error=>finish(()=>reject(generic&&error instanceof LookupError&&error.event&&!referenceMatches(reference,error.event)?new LookupError('invalid'):error)));
    });
  };
  private rememberCoordinate(key:string,id:string){this.coordinates.delete(key);this.coordinates.set(key,{id,checkedAt:Date.now()});while(this.coordinates.size>this.maxCount)this.coordinates.delete(this.coordinates.keys().next().value!);}
  getPage:Lookup=(reference,signal)=>this.acquire({...reference,purpose:'page'},signal);
  get:Lookup=(reference,signal)=>{
    if(this.detail?.id!==referenceKey(reference)||this.detail.controller.signal.aborted){this.detail?.controller.abort();this.detail={id:referenceKey(reference),controller:new AbortController()};}
    return this.acquire(reference,AbortSignal.any([signal,this.detail.controller.signal]));
  };
  /** One caller-bounded background read shares cache/in-flight IDs without occupying the UI preview queue. */
  getBackground:Lookup=(reference,signal)=>this.acquire(reference,signal);
  getPreview:Lookup=(reference,signal)=>{
    if(!coordinateOf(reference)&&reference.id&&(this.held(reference.id)||this.cache.has(reference.id)))return this.acquire(reference,signal);
    return this.previews.get(reference,signal);
  };
  resetCoordinates=()=>{if(this.detail?.id.startsWith('a:')){this.detail.controller.abort();this.detail=undefined;}this.previews.clearCoordinates();for(const [key,op]of this.operations)if(key.startsWith('a:')){op.controller.abort();this.operations.delete(key);}this.coordinates.clear();};
  clear = () => {this.detail?.controller.abort();this.detail=undefined;this.previews.clear();for(const op of this.operations.values())op.controller.abort();this.operations.clear();this.cache.clear();this.coordinates.clear();this.size=0;};
  dispose = () => {this.disposed=true;this.previews.dispose();this.clear();this.listeners.clear();};
}
