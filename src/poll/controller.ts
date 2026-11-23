import type {AccountController} from '../account/controller';
import {signerCall} from '../account/signer';
import type {Publish} from '../nostr/publish';
import {verifiedEvent} from '../nostr/validation';
import type {Note} from '../timeline/store';
import {parsePoll,pollOpen,tallyPoll,POLL_LIMITS,type Poll,type PollTally} from './data';
export type PollQuery=(poll:Poll,owner:string|undefined,signal:AbortSignal)=>Promise<{events:Note[];complete:boolean}>;
export interface VoteState {phase:'idle'|'loading'|'ready'|'error';vote?:Note;busy:boolean;error?:string}
const idle:VoteState=Object.freeze({phase:'idle',busy:false});
type Account=Pick<AccountController,'getSnapshot'|'subscribe'|'getSigner'>;
/** Session-bounded own votes; result queries never enter the timeline or local send history. */
export class PollController{
 private rows=new Map<string,VoteState>();private listeners=new Set<()=>void>();private jobs=new Set<AbortController>();private queue:{poll:Poll;signal:AbortSignal}[]=[];private ownJob?:AbortController;private ownId?:string;private running=false;private resultRunning=false;private generation=0;private config='';private off:()=>void;private ended=false;private suspended=false;private signing=false;
 private watchers=new Map<string,{job:AbortController;users:Map<AbortSignal,()=>void>}>();
 private releaseWatch(id:string,signal:AbortSignal){const row=this.watchers.get(id);if(row?.job.signal!==signal)return;for(const off of row.users.values())off();this.watchers.delete(id);}
 private clearWatchers(){for(const row of this.watchers.values()){for(const off of row.users.values())off();row.job.abort();}this.watchers.clear();}
 private cached=new Map<string,{key:string;event:Note}>();
 constructor(private account:Account,private query:PollQuery,private publish:Publish){this.sync();this.off=account.subscribe(this.sync);}
 subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};};
 snapshot=(id:string)=>this.rows.get(id)??idle;
 revision=()=>this.generation;
 private set(id:string,value:Partial<VoteState>){this.rows.set(id,{...this.snapshot(id),...value});this.listeners.forEach(fn=>fn());}
 private sync=()=>{const s=this.account.getSnapshot(),config=JSON.stringify([s.pubkey,s.method,s.relays,s.relaysReady]);if(config===this.config)return;this.config=config;this.generation++;this.clearWatchers();this.jobs.forEach(j=>j.abort());this.ownJob?.abort();this.queue=[];this.rows.clear();this.cached.clear();this.listeners.forEach(fn=>fn());};
 private admit(poll:Poll){if(this.rows.has(poll.event.id))return true;if(this.rows.size>=POLL_LIMITS.rows){const key=[...this.rows].find(([,v])=>!v.busy&&v.phase!=='loading')?.[0];if(!key)return false;this.rows.delete(key);this.cached.delete(key);}return true;}
 watch=(event:Note,signal:AbortSignal)=>{
  const poll=parsePoll(event),id=event.id,owner=this.account.getSnapshot().pubkey;
  if(event.created_at>Math.floor(Date.now()/1000)||!owner||this.account.getSnapshot().relaysReady===false||poll.error||signal.aborted||this.ended||this.suspended||!['idle','loading'].includes(this.snapshot(id).phase))return;
  let row=this.watchers.get(id);
  if(!row){if(this.snapshot(id).phase!=='idle'||!this.admit(poll))return;row={job:new AbortController(),users:new Map()};this.watchers.set(id,row);}
  if(row.users.has(signal))return;
  const current=row,remove=()=>{signal.removeEventListener('abort',remove);current.users.delete(signal);if(!current.users.size&&this.watchers.get(id)===current){this.watchers.delete(id);current.job.abort();}};
  row.users.set(signal,()=>signal.removeEventListener('abort',remove));signal.addEventListener('abort',remove,{once:true});
  if(this.snapshot(id).phase==='loading')return;
  this.queue.push({poll,signal:row.job.signal});this.set(id,{phase:'loading'});void this.pump();
 };
 private async pump(){if(this.running||this.ended||this.suspended||this.resultRunning)return;this.running=true;try{while(this.queue.length&&!this.resultRunning){const {poll,signal}=this.queue.shift()!;if(signal.aborted){this.set(poll.event.id,{phase:'idle'});continue;}const job=new AbortController(),combined=AbortSignal.any([job.signal,signal]),epoch=this.generation,owner=this.account.getSnapshot().pubkey;this.ownJob=job;this.ownId=poll.event.id;this.jobs.add(job);
   try{if(!await verifiedEvent(poll.event))throw Error('アンケートを検証できません。');combined.throwIfAborted();const result=await this.query(poll,owner,combined);combined.throwIfAborted();const tally=await tallyPoll(poll,result.events,Math.floor(Date.now()/1000),combined);combined.throwIfAborted();if(epoch!==this.generation)continue;const vote=owner?tally.latest.get(owner):undefined;this.set(poll.event.id,{phase:result.complete?'ready':'error',...(vote?{vote}:{})});}
   catch{this.releaseWatch(poll.event.id,signal);if(epoch===this.generation&&this.snapshot(poll.event.id).phase==='loading')this.set(poll.event.id,{phase:signal.aborted||job.signal.aborted?'idle':'error'});}finally{this.jobs.delete(job);if(this.ownJob===job)this.ownJob=undefined;this.releaseWatch(poll.event.id,signal);}
  }}finally{this.running=false;}}
 send=async(event:Note,choices:readonly string[])=>{
  const poll=parsePoll(event),id=event.id,s=this.account.getSnapshot(),owner=s.pubkey,old=this.snapshot(id);
  if(this.ended||this.suspended||old.busy||this.signing||!owner||s.busy||s.relaysReady===false||!pollOpen(poll)||!this.admit(poll))return;
  const ids=poll.options.filter(o=>choices.includes(o.id)).map(o=>o.id);
  if(!ids.length||new Set(choices).size!==ids.length||!poll.multiple&&ids.length!==1){this.set(id,{error:'選択肢を確認してください。'});return;}
  const epoch=this.generation,job=new AbortController();this.jobs.add(job);this.set(id,{busy:true,error:undefined});
  const current=()=>!this.ended&&!job.signal.aborted&&epoch===this.generation&&this.account.getSnapshot().pubkey===owner;
  try{
   if(!await verifiedEvent(event))throw Error('アンケートを検証できません。');
   const signer=this.account.getSigner();if(!signer?.signEvent)throw Error('署名機能が見つかりません。');
   const key=JSON.stringify([owner,ids]),cached=this.cached.get(id);let signed=cached?.key===key?cached.event:undefined;
   if(!signed){const unsigned={kind:1018,content:'',created_at:Math.max(Math.floor(Date.now()/1000),(old.vote?.created_at??0)+1),tags:[['e',id],...ids.map(choice=>['response',choice])]};
     if(await signerCall(signer,()=>signer.getPublicKey(),job.signal)!==owner)throw Error('ログインアカウントが変更されました。');
     if(poll.endsAt!==undefined&&unsigned.created_at>=poll.endsAt)throw Error('締切を過ぎているため投票できません');
     this.signing=true;const pending=Promise.resolve().then(()=>signer.signEvent!(structuredClone(unsigned)));void pending.finally(()=>{this.signing=false;}).catch(()=>{});
     signed=await signerCall(signer,()=>pending,job.signal) as Note;
     if(!current())return;
     if(signed.pubkey!==owner||signed.kind!==1018||signed.created_at!==unsigned.created_at||signed.content!==''||JSON.stringify(signed.tags)!==JSON.stringify(unsigned.tags)||!await verifiedEvent(signed))throw Error('署名結果が一致しません。');
     if(!current())return;this.cached.set(id,{key,event:structuredClone(signed)});
   }
   if(!signed)throw Error('署名結果を取得できません。');
   const identity=await signerCall(signer,()=>signer.getPublicKey(),job.signal);
   if(!current())return;if(identity!==owner||this.account.getSigner()!==signer)throw Error('署名アカウントが変更されました。ログインし直してください。');
   if(!pollOpen(poll))throw Error('締切を過ぎているため投票できません');
   const result=await this.publish(structuredClone(signed),poll.relays,job.signal);if(!current())return;if(!result.accepted)throw Error('投票の受理を確認できません。同じ選択で再試行できます。');
   if(this.ownId===id)this.ownJob?.abort();this.set(id,{phase:'ready',vote:structuredClone(signed),error:undefined});this.cached.delete(id);
  }catch(error){if(current())this.set(id,{error:error instanceof Error?error.message:'投票できませんでした。'});}
  finally{this.jobs.delete(job);if(current())this.set(id,{busy:false});}
 };
 results=async(event:Note,signal:AbortSignal):Promise<PollTally>=>{
  const poll=parsePoll(event);if(poll.error||!await verifiedEvent(event))throw Error(poll.error??'アンケートを検証できません。');
  signal.throwIfAborted();if(this.suspended||this.ended)throw new DOMException('Aborted','AbortError');if(this.resultRunning)throw Error('別の結果を取得中です。');this.resultRunning=true;this.ownJob?.abort();const job=new AbortController(),epoch=this.generation,combined=AbortSignal.any([signal,job.signal]);this.jobs.add(job);
  try{const until=Math.min(Math.floor(Date.now()/1000),poll.endsAt??Infinity),result=await this.query(poll,undefined,combined);combined.throwIfAborted();const tally=await tallyPoll(poll,result.events,until,combined);combined.throwIfAborted();if(epoch!==this.generation)throw Error('アカウントが変更されました。');
   const owner=this.account.getSnapshot().pubkey,vote=owner?tally.latest.get(owner):undefined;if(vote&&this.admit(poll)&&(!this.snapshot(event.id).vote||vote.created_at>this.snapshot(event.id).vote!.created_at||vote.created_at===this.snapshot(event.id).vote!.created_at&&vote.id<this.snapshot(event.id).vote!.id))this.set(event.id,{phase:'ready',vote});return tally;
  }finally{this.jobs.delete(job);this.resultRunning=false;void this.pump();}
 };
 suspend=()=>{this.suspended=true;this.clearWatchers();this.jobs.forEach(j=>j.abort());this.queue=[];for(const [id,row] of this.rows)if(row.phase==='loading'||row.busy)this.set(id,{phase:row.phase==='loading'?'idle':row.phase,busy:false,...(row.busy?{error:'投票処理を中止しました。届いている可能性があります。同じ選択で再試行できます。'}:{})});};
 resume=()=>{if(this.ended)return;this.suspended=false;this.listeners.forEach(fn=>fn());void this.pump();};
 dispose=()=>{this.ended=true;this.suspend();this.off();this.listeners.clear();this.rows.clear();this.cached.clear();};
}
