import {validAward} from '../user/award';
import {addressTarget,targetKind} from '../post/addressTarget';
import {CoordinateReadiness} from './coordinateReadiness';
import type {Diagnostic} from '../diagnostics';
import {lookupContext,coordinateResult,type LookupContext} from './coordinateResult';
import {coordinateOf,coordinateKey,referenceKey,validCoordinate} from '../post/coordinate';
import {displayableEvent,markUnsupportedEvent} from '../event/display';
import {repostEvidence,rememberRepost,retainedBytes} from '../post/repostEvidence';
import {eventDisplaySupported} from '../event/data';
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
export type Lookup = ((reference: DisplayReference, signal: AbortSignal, context?:LookupContext) => Promise<Note>) & {subscribe?:(listener:()=>void)=>()=>void;peekReference?:(reference:DisplayReference)=>Note|undefined;networkRevision?:()=>number};
export const lookupKey=(reference:DisplayReference)=>coordinateOf(reference)?'a:'+coordinateKey(coordinateOf(reference)!):reference.purpose==='reference'?`reference:${reference.id}:${reference.expectedKind??'any'}:${reference.expectedAuthor??'any'}`:reference.purpose==='page'?`page:${reference.id}:${reference.expectedKind??'any'}`:reference.address?'a:'+addressKey(reference.address):`${reference.id}:${reference.expectedKind??1}:${reference.expectedKind===1111&&reference.purpose==='display'?'display':'thread'}`;
export class LookupError extends Error {
  constructor(public code: 'not-found' | 'network' | 'timeout' | 'invalid' | 'busy' | 'unsupported',public kind?:number,public reason?:'closed',public event?:Note) { super(code); }
}
export const aborted = () => new DOMException('Aborted', 'AbortError');
export class EventRepository {
  private listeners=new Set<()=>void>();
  private networkGeneration=0;
  networkRevision=()=>this.networkGeneration;
  /** Read only already-validated shared evidence; coordinates never fall back to an ID. */
  peekReference=(reference:DisplayReference):Note|undefined=>{const coordinate=coordinateOf(reference),alias=coordinate?this.coordinates.get(coordinateKey(coordinate)):undefined;const event=coordinate?(alias&&Date.now()-alias.checkedAt<60000?this.cache.get(alias.id)?.event:undefined):this.cache.get(reference.id!)?.event;return event&&!isExpired(event)&&referenceMatches(reference,event)?event:undefined;};
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};};
  peek=(id:string,display=false):Note|undefined=>{const held=this.held(id),event=held&&(held.kind===1||validAward(held)||validPoll(held)||held.kind===7&&validReaction(held)||held.kind===1111&&(display?displayableComment(held):supportedComment(held)))?held:this.cache.get(id)?.event;return event&&eventDisplaySupported(event)&&event.kind!==30023&&!isExpired(event)&&(event.kind!==1111||(display?displayableComment(event):supportedComment(event)))?event:undefined;};
  private cache = new Map<string, {event: Note; size: number}>();
  private size = 0;
  private coordinates=new Map<string,{id:string;checkedAt:number}>();
  private disposed = false;
  private operations=new Map<string,{controller:AbortController;promise:Promise<Note>;users:number}>();
  private detail?:{id:string;controller:AbortController};
  private readiness:CoordinateReadiness;
  private previews=new PreviewQueue((reference,signal,context)=>this.acquire(reference,signal,context),32,(phase,data)=>this.diagnostic?.(phase,data),reference=>!coordinateOf(reference)||this.readiness.ready);
  constructor(private held: (id:string)=>Note|undefined, private lookup: Lookup,
    private maxCount=50, private maxBytes=2*1024*1024,private diagnostic?:Diagnostic,coordinateReady=true) {this.readiness=new CoordinateReadiness(coordinateReady,this.diagnostic);for(const lookup of [this.get,this.getPage,this.getPreview,this.getBackground])Object.assign(lookup,{subscribe:this.subscribe,peekReference:this.peekReference,networkRevision:this.networkRevision});}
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
    if(!eventDisplaySupported(event)){markUnsupportedEvent(event);this.remember(event);throw new LookupError('unsupported',event.kind,undefined,event);}
    if(event.kind===16){const checked={...event};if(!await resolveGenericRepost(checked,this.getBackground,signal,id=>this.held(id)??this.cache.get(id)?.event))throw new LookupError('invalid');rememberRepost(event,repostEvidence(checked)!);}
    if(!displayableEvent(event))throw new LookupError('invalid');
    signal.throwIfAborted();return event;
  }
  private acquire = (reference: DisplayReference, signal: AbortSignal,context=lookupContext('background')): Promise<Note> => {
    if(this.disposed) return Promise.reject(new LookupError('network'));
    if(signal.aborted) return Promise.reject(aborted());
    if(coordinateOf(reference)&&!this.readiness.ready)return this.readiness.wait(signal,context).then(()=>this.acquire(reference,signal,context));
    context={...context,generation:this.networkGeneration};
    const generic=reference.purpose==='reference',page=reference.purpose==='page',coordinate=coordinateOf(reference);
    if(coordinate&&(!validCoordinate(coordinate)||reference.threadRoot||reference.expectedAuthor!==undefined&&reference.expectedAuthor!==coordinate.pubkey||reference.expectedKind!==undefined&&reference.expectedKind!==coordinate.kind))return Promise.reject(new LookupError('invalid'));
    if(generic&&(reference.threadRoot||!coordinate&&!isEventId(reference.id)||reference.expectedAuthor!==undefined&&!isEventId(reference.expectedAuthor)||reference.expectedKind!==undefined&&(!Number.isSafeInteger(reference.expectedKind)||reference.expectedKind<0||reference.expectedKind>0xffffffff)))return Promise.reject(new LookupError('invalid'));
    if(page&&(reference.address||reference.threadRoot||!coordinate&&!isEventId(reference.id)))return Promise.reject(new LookupError('invalid'));
    if(!page&&!generic&&((!reference.address&&!isEventId(reference.id))||(reference.address&&(!parseArticleAddress(addressKey(reference.address))||reference.purpose!=='article'||reference.expectedKind!==30023))||reference.expectedKind!==undefined&&![1,7,8,20,21,22,1068,1111,30023,30030,30078].includes(reference.expectedKind)||reference.expectedKind===30023&&reference.purpose!=='article'||reference.expectedKind!==undefined&&mediaPostKind(reference.expectedKind)&&reference.purpose!=='media')) return Promise.reject(new LookupError('invalid'));
    const alias=coordinate?this.coordinates.get(coordinateKey(coordinate)):undefined;
    const candidate=coordinate?(alias&&Date.now()-alias.checkedAt<60000?this.cache.get(alias.id)?.event:undefined):page||generic?(this.held(reference.id!)??this.cache.get(reference.id!)?.event):(reference.purpose==='article'||reference.purpose==='media')?this.cache.get(reference.id!)?.event:this.peek(reference.id!,reference.purpose==='display'||reference.threadRoot?.kind===7);
    const held=candidate;if(coordinate)this.diagnostic?.('coordinate.cache',{requestId:context.requestId,usage:context.usage,hit:!!held,complete:held?coordinateResult(held)?.complete:undefined});
    if((page||generic)&&held&&!isExpired(held))return this.validatePage(held,reference,signal).then(event=>{this.remember(event);return event;});
    if(held&&!isExpired(held)) {if(!referenceMatches(reference,held))return Promise.reject(new LookupError('invalid'));if(mediaPostKind(held.kind)||held.kind===8||held.kind===1068||held.kind===7||held.kind===1111)return verifiedEvent(held).then(valid=>{if(signal.aborted)throw aborted();if(!valid)throw new LookupError('invalid');this.remember(held);return held;});this.remember(held); return Promise.resolve(held);}
    const key=coordinate?lookupKey(reference):generic?`reference:${reference.id}`:lookupKey(reference);let operation=this.operations.get(key);
    if(!operation||operation.controller.signal.aborted){
      const controller=new AbortController(),current={controller,promise:undefined as unknown as Promise<Note>,users:0};operation=current;this.operations.set(key,current);
      current.promise=Promise.resolve().then(async()=>{
        if(controller.signal.aborted)throw aborted();
        const embedded=(!page&&!generic||generic&&targetKind(reference.expectedKind))&&reference.expectedKind!==6&&reference.expectedKind!==16&&!reference.address&&reference.embeddedEvent?await embeddedNote(reference.id!,reference.embeddedEvent,reference.expectedKind as Parameters<typeof embeddedNote>[2]??1):undefined;
        if(controller.signal.aborted)throw aborted();
        return embedded??this.lookup({...reference,expectedKind:generic&&!coordinate?undefined:reference.expectedKind,expectedAuthor:generic&&!coordinate?undefined:reference.expectedAuthor,expectedCoordinate:generic&&!coordinate?undefined:reference.expectedCoordinate},controller.signal,context);
      }).then(async event=>{
        if(controller.signal.aborted)throw aborted();
        if(page||generic){try{const checked=await this.validatePage(event,generic&&!coordinate?{...reference,expectedKind:undefined,expectedAuthor:undefined,expectedCoordinate:undefined}:reference,controller.signal);this.remember(checked);if(coordinate)this.rememberCoordinate(coordinateKey(coordinate),checked.id,context);return checked;}catch(error){if(coordinate&&error instanceof LookupError&&error.code==='unsupported'&&error.event)this.rememberCoordinate(coordinateKey(coordinate),error.event.id,context);throw error;}}
        if((!reference.address&&event.id!==reference.id)||![1,7,8,20,21,22,1068,1111,30023,30030,30078].includes(event.kind)||mediaPostKind(event.kind)&&(reference.purpose!=='media'||!validMediaPost(event)||!await verifiedEvent(event))||targetKind(event.kind)&&(!addressTarget(event)||!await verifiedEvent(event)||!referenceMatches(reference,event))||event.kind===8&&(!validAward(event)||!await verifiedEvent(event))||event.kind===1068&&(!validPoll(event)||!await verifiedEvent(event))||event.kind===7&&(!validReaction(event)||!await verifiedEvent(event))||event.kind===30023&&(reference.purpose!=='article'||!validArticle(event)||!await verifiedEvent(event)||!referenceMatches(reference,event))||event.kind===1111&&(!(reference.purpose==='display'?displayableComment(event):reference.threadRoot?.kind===7?replyableComment(event):supportedComment(event))||!await verifiedEvent(event))||isExpired(event))throw new LookupError('invalid');if((mediaPostKind(event.kind)||event.kind===30030||event.kind===30023||event.kind===1068||event.kind===7||event.kind===1111)&&reference.embeddedEvent&&!eventSource(event)){const hint=safeRelayHint(reference.relayHint);if(hint)recordEventSource(event,hint);}this.remember(event);if(reference.address){const address=addressKey(reference.address);this.coordinates.delete(address);this.coordinates.set(address,{id:event.id,checkedAt:Date.now()});while(this.coordinates.size>this.maxCount)this.coordinates.delete(this.coordinates.keys().next().value!);}return event;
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
  private rememberCoordinate(key:string,id:string,context?:LookupContext){this.coordinates.delete(key);this.coordinates.set(key,{id,checkedAt:Date.now()});while(this.coordinates.size>this.maxCount)this.coordinates.delete(this.coordinates.keys().next().value!);this.diagnostic?.('coordinate.cache.register',{requestId:context?.requestId,usage:context?.usage,complete:coordinateResult(this.cache.get(id)?.event)?.complete});this.listeners.forEach(fn=>fn());}
  getPage:Lookup=(reference,signal,context=lookupContext('page'))=>this.acquire({...reference,purpose:'page'},signal,context);
  get:Lookup=(reference,signal,context=lookupContext('foreground'))=>{
    if(this.detail?.id!==referenceKey(reference)||this.detail.controller.signal.aborted){this.detail?.controller.abort();this.detail={id:referenceKey(reference),controller:new AbortController()};}
    return this.acquire(reference,AbortSignal.any([signal,this.detail.controller.signal]),context);
  };
  /** One caller-bounded background read shares cache/in-flight IDs without occupying the UI preview queue. */
  getBackground:Lookup=(reference,signal,context=lookupContext('background'))=>this.acquire(reference,signal,context);
  getPreview:Lookup=(reference,signal,context=lookupContext('preview'))=>{
    if(!coordinateOf(reference)&&reference.id&&(this.held(reference.id)||this.cache.has(reference.id)))return this.acquire(reference,signal,context);
    return this.previews.get(reference,signal,context);
  };
  setCoordinateReady=(ready:boolean,reason:string)=>{const changed=this.readiness.ready!==ready;this.readiness.set(ready,reason);if(ready&&changed)this.previews.resume();};
  resetCoordinates=(reason='read-relays')=>{if(this.readiness.ready&&this.detail?.id.startsWith('a:')){this.detail.controller.abort();this.detail=undefined;}this.previews.clearCoordinates(!this.readiness.ready);for(const [key,op]of this.operations)if(key.startsWith('a:')){op.controller.abort();this.operations.delete(key);}this.coordinates.clear();this.networkGeneration++;this.diagnostic?.('coordinate.network.reset',{generation:this.networkGeneration,reason});this.listeners.forEach(fn=>fn());};
  clear = (reason='account-change') => {this.readiness.invalidate();this.detail?.controller.abort();this.detail=undefined;this.previews.clear();for(const op of this.operations.values())op.controller.abort();this.operations.clear();this.cache.clear();this.coordinates.clear();this.size=0;this.networkGeneration++;this.diagnostic?.('coordinate.network.reset',{generation:this.networkGeneration,reason});this.listeners.forEach(fn=>fn());};
  dispose = () => {this.disposed=true;this.readiness.dispose();this.previews.dispose();this.clear('dispose');this.listeners.clear();};
}
