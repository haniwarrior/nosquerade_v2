import {coordinateMatches} from '../post/coordinate';
import {validArticle,matchesAddress} from '../article/data';
import {isExpired} from 'rx-nostr';import type {Note} from '../timeline/store';import type {Lookup} from './repository';import {verifiedEvent} from './validation';import {parseGenericRepost,repostableTarget,displayableRepostTarget,genericRepostKind,genericRepostReceiveKind} from '../post/repost';import {rememberRepost,repostEvidence,forgetRepost} from '../post/repostEvidence';import {protectedEvent} from '../compose/repost';
/** Validation/admission, separate from synchronous tag parsing and UI. No kind probing. */
export async function resolveGenericRepost(event:Note,lookup:Lookup|undefined,signal:AbortSignal,known?:(id:string)=>Note|undefined,mode:'receive'|'publish'='receive'):Promise<boolean>{
 forgetRepost(event); // A fresh trust-boundary validation must not retain an earlier success.
 try{signal.throwIfAborted();const ref=parseGenericRepost(event,mode);if(!ref||isExpired(event)||!await verifiedEvent(event))return false;
 let target:Note|undefined,embedded:Note|undefined;
 if(event.content){try{embedded=JSON.parse(event.content);}catch{return false;}
  if(!embedded||!(mode==='publish'?genericRepostKind:genericRepostReceiveKind)(embedded.kind)||!ref.id.includes(':')&&embedded.id!==ref.id||ref.expectedKind!==undefined&&embedded.kind!==ref.expectedKind||ref.expectedAuthor&&embedded.pubkey!==ref.expectedAuthor||!(mode==='publish'?repostableTarget:displayableRepostTarget)(embedded,known)||isExpired(embedded)||!await verifiedEvent(embedded)||protectedEvent(embedded)||ref.address&&!matchesAddress(embedded,ref.address)||ref.sourceCoordinate&&!coordinateMatches(ref.sourceCoordinate,embedded))return false;
 }
 if(ref.sourceCoordinate){
  const snapshot=known?.(ref.id);if(snapshot&&!coordinateMatches(ref.sourceCoordinate,snapshot))return false;
  if(mode==='publish')target=embedded;
  else if(lookup)target=await lookup({coordinate:ref.sourceCoordinate,purpose:'reference',expectedKind:ref.sourceCoordinate.kind,expectedAuthor:ref.sourceCoordinate.pubkey,relayHint:ref.relayHint,lowPriority:true},signal);
  if(mode==='publish'&&!event.content)return true; // Protected/latest source was checked by the controller.
 }else if(ref.address){
  // A known historical e snapshot may be old, but cannot belong to another article.
  const snapshot=known?.(ref.id);if(snapshot&&!matchesAddress(snapshot,ref.address))return false;
  if(mode==='publish')target=embedded;
  else if(lookup)target=await lookup({...ref,expectedKind:30023,purpose:'article',lowPriority:true},signal);
  if(mode==='publish'&&!event.content)return true; // Composer already verified the protected source; no embedding is permitted.
 }else if(embedded)target=embedded;
 else if(ref.expectedKind&&ref.expectedKind!==30023&&ref.expectedKind!==30078){target=known?.(ref.id);if(!target&&lookup)target=await lookup({...ref,...(ref.expectedKind===1111?{purpose:'display' as const}:{}),lowPriority:true},signal);}
 signal.throwIfAborted();if(!target||!(mode==='publish'?genericRepostKind:genericRepostReceiveKind)(target.kind)||!ref.address&&!ref.sourceCoordinate&&target.id!==ref.id||ref.expectedKind!==undefined&&target.kind!==ref.expectedKind||ref.expectedAuthor&&target.pubkey!==ref.expectedAuthor||!(mode==='publish'?repostableTarget:displayableRepostTarget)(target,known)||isExpired(target)||!await verifiedEvent(target)||ref.address&&!matchesAddress(target,ref.address)||ref.sourceCoordinate&&!coordinateMatches(ref.sourceCoordinate,target)||target.kind===30023&&!validArticle(target))return false;
 signal.throwIfAborted();rememberRepost(event,target);return true;
 }catch{return false;}
}
/** Candidate queue16, one worker, seen2000; at most20 non-embedded lookups/minute. */
export class GenericRepostResolver{
 private queue:{event:Note;signal:AbortSignal;done:(v:boolean)=>void}[]=[];private active=false;private ended=false;private seen=new Set<string>();private job=new AbortController();private starts:number[]=[];
 constructor(private lookup:Lookup,private known?:(id:string)=>Note|undefined){}
 resolve=(event:Note,signal:AbortSignal):Promise<boolean>=>{
  if(this.ended||signal.aborted)return Promise.resolve(false);if(repostEvidence(event))return Promise.resolve(displayableRepostTarget(repostEvidence(event)!,this.known));
  if(this.seen.has(event.id))return Promise.resolve(false);this.seen.add(event.id);if(this.seen.size>2000)this.seen.delete(this.seen.values().next().value!);
  if(!parseGenericRepost(event)||this.queue.length>=16)return Promise.resolve(false);
  return new Promise(done=>{this.queue.push({event,signal,done});this.drain();});
 };
 private drain(){if(this.ended||this.active)return;const row=this.queue.shift();if(!row)return;this.active=true;
  const signal=AbortSignal.any([row.signal,this.job.signal]);
  const lookup:Lookup=async(ref,s)=>{const now=Date.now();this.starts=this.starts.filter(t=>now-t<60000);if(this.starts.length>=20)throw Error('budget');this.starts.push(now);return this.lookup(ref,s);};
  void resolveGenericRepost(row.event,lookup,signal,this.known).then(row.done).finally(()=>{this.active=false;this.drain();});
 }
 dispose(){this.ended=true;this.job.abort();for(const row of this.queue)row.done(false);this.queue=[];this.seen.clear();}
}
