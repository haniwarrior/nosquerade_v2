import {isExpired} from 'rx-nostr';import type {Note} from '../timeline/store';import type {Lookup} from './repository';import {verifiedEvent} from './validation';import {parseGenericRepost,repostableTarget,genericRepostKind} from '../post/repost';import {rememberRepost,repostEvidence} from '../post/repostEvidence';import {protectedEvent} from '../compose/repost';
/** Validation/admission, separate from synchronous tag parsing and UI. No kind probing. */
export async function resolveGenericRepost(event:Note,lookup:Lookup|undefined,signal:AbortSignal,known?:(id:string)=>Note|undefined):Promise<boolean>{
 try{signal.throwIfAborted();const ref=parseGenericRepost(event);if(!ref||isExpired(event)||!await verifiedEvent(event))return false;
 let target:Note|undefined;
 if(event.content){try{target=JSON.parse(event.content);}catch{return false;}}
 else if(ref.expectedKind){target=known?.(ref.id);if(!target&&lookup)target=await lookup({...ref,lowPriority:true},signal);}
 signal.throwIfAborted();if(!target||!genericRepostKind(target.kind)||target.id!==ref.id||ref.expectedKind!==undefined&&target.kind!==ref.expectedKind||ref.expectedAuthor&&target.pubkey!==ref.expectedAuthor||!repostableTarget(target,known)||isExpired(target)||!await verifiedEvent(target)||event.content&&protectedEvent(target))return false;
 signal.throwIfAborted();rememberRepost(event,target);return true;
 }catch{return false;}
}
/** Candidate queue16, one worker, seen2000; at most20 non-embedded lookups/minute. */
export class GenericRepostResolver{
 private queue:{event:Note;signal:AbortSignal;done:(v:boolean)=>void}[]=[];private active=false;private ended=false;private seen=new Set<string>();private job=new AbortController();private starts:number[]=[];
 constructor(private lookup:Lookup,private known?:(id:string)=>Note|undefined){}
 resolve=(event:Note,signal:AbortSignal):Promise<boolean>=>{
  if(this.ended||signal.aborted)return Promise.resolve(false);if(repostEvidence(event))return Promise.resolve(repostableTarget(repostEvidence(event)!,this.known));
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
