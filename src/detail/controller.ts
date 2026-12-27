import {addressTarget} from '../post/addressTarget';
import {lookupContext} from '../nostr/coordinateResult';
import {isExpired} from 'rx-nostr';
import {displayableEvent} from '../event/display';
import {eventDisplaySupported} from '../event/data';
import {referenceLookup,unsupportedFromError,referenceFailure} from '../reference/lookup';
import {referenceMatches} from '../post/comment';
import {MAX_REFERENCES} from '../post/reference';
import {isEventId} from '../post/reply';
import {referenceKey,validDisplayReference,coordinateOf,type DisplayReference} from '../post/coordinate';
import type {Note} from '../timeline/store';
import {LookupError,type Lookup} from '../nostr/repository';
export type DetailReferenceType='reply'|'quote'|'repost'|'reaction'|'reference';
export interface ReferenceItem {reference:DisplayReference;status:'idle'|'loading'|'ready'|'error';note?:Note;message?:string}
export interface DetailState {fixedReference?:boolean;pageKey?:string;articleMode?:import('../article/data').ArticleMode;referenceType?:DetailReferenceType;open:boolean;status:'loading'|'ready'|'error';note?:Note;message?:string;canBack:boolean;list?:{key:string;items:readonly ReferenceItem[];total:number}}
const initial:DetailState={open:false,status:'loading',canBack:false};
type PostPage=DisplayReference&{mode:'post';referenceType:DetailReferenceType;resolved?:Note};
type ListPage={mode:'list';key:string;origin:string;targets:DisplayReference[];items:ReferenceItem[]};
type Page=PostPage|ListPage;
export class DetailController {
 private state=initial;private listeners=new Set<()=>void>();private trail:Page[]=[];private origin='';private abort?:AbortController;private revision=0;private listRunning?:ListPage;
 constructor(private lookup:Lookup,private previews:Lookup=lookup){}
 getSnapshot=()=>this.state;
 subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};};
 private publish(state:DetailState){this.state=state;this.listeners.forEach(fn=>fn());}
 open=(target:DisplayReference,origin:string,referenceType:DetailReferenceType='reply')=>{this.origin=origin;this.trail=[{...target,mode:'post',referenceType}];this.load(this.trail[0]);};
 follow=(target:DisplayReference,referenceType:DetailReferenceType='reply')=>{
  if(this.state.status!=='ready')return;
  if(referenceKey(target)===this.origin||this.trail.some(p=>p.mode==='post'&&referenceKey(p)===referenceKey(target))){this.publish({...this.state,message:'循環した参照のため、これ以上さかのぼれません。'});return;}
  if(!this.canPush())return;this.trail.push({...target,mode:'post',referenceType});this.load(this.trail.at(-1)!);
 };
 openReferences=(targets:readonly DisplayReference[],origin:string)=>{
  const unique=new Map<string,DisplayReference>();for(const ref of targets){if(validDisplayReference(ref)&&!unique.has(referenceKey(ref))&&unique.size<MAX_REFERENCES)unique.set(referenceKey(ref),{...ref});}
  if(!unique.size)return;const key=origin+':'+[...unique.keys()].join(',');
  if(this.state.open&&this.trail.some(p=>p.mode==='list'&&p.key===key)){this.publish({...this.state,message:'循環した参照のため、これ以上さかのぼれません。'});return;}
  if(this.state.open&&!this.canPush())return;
  const page:ListPage={mode:'list',key,origin,targets:[...unique.values()],items:[]};
  if(this.state.open)this.trail.push(page);else{this.origin=origin;this.trail=[page];}
  this.append(page);this.load(page);
 };
 moreReferences=()=>{const page=this.trail.at(-1);if(page?.mode!=='list')return;this.append(page);this.showList(page);if(!this.listRunning)this.loadList(page);};
 private append(page:ListPage){for(const reference of page.targets.slice(page.items.length,page.items.length+5))page.items.push({reference,status:'idle'});}
 private canPush(){if(this.trail.length<32)return true;this.publish({...this.state,message:'32件までさかのぼりました。戻るか、モーダルを閉じてください。'});return false;}
 back=()=>{if(this.trail.length<2)return;this.trail.pop();this.load(this.trail.at(-1)!);};
 // Temporarily park a bounded trail while viewing the surrounding timeline.
 park(){
  if(!this.state.open)return;
  const {trail,origin}=this;
  this.close();
  return ()=>{
   if(!trail.length)return;
   this.origin=origin;this.trail=trail;
   this.load(trail.at(-1)!);
  };
 }
 close=()=>{this.revision++;this.abort?.abort();this.abort=undefined;this.listRunning=undefined;this.trail=[];this.publish(initial);};
 private showList(page:ListPage){this.publish({open:true,status:'ready',referenceType:'reference',canBack:this.trail.length>1,list:{key:page.key,items:page.items.map(row=>({...row})),total:page.targets.length}});}
 private load(page:Page){
  this.abort?.abort();this.listRunning=undefined;
  if(page.mode==='list'){this.loadList(page);return;}
  if(coordinateOf(page)&&page.resolved&&!isExpired(page.resolved)){this.publish({open:true,status:'ready',referenceType:page.referenceType,note:page.resolved,pageKey:referenceKey(page)+'@'+page.resolved.id,articleMode:page.articleMode,canBack:this.trail.length>1});return;}
  const job=new AbortController();this.abort=job;const revision=++this.revision;
  let pending:Promise<Note>;try{pending=(page.referenceType==='quote'||page.referenceType==='reference'?referenceLookup(this.lookup):this.lookup)(page,job.signal);}catch(error){pending=Promise.reject(error);}
  this.publish({open:true,referenceType:page.referenceType,status:'loading',canBack:this.trail.length>1});
  pending.then(note=>{
   const display=page.referenceType==='quote'||page.referenceType==='reference';
   if(display){if(!referenceMatches({...page,purpose:'reference'},note))throw new LookupError('invalid');if(!eventDisplaySupported(note))throw new LookupError('unsupported',note.kind,undefined,note);if(!displayableEvent(note))throw new LookupError('invalid');}
   else if(coordinateOf(page)&&!(addressTarget(note)&&page.referenceType==='reply')||(![1,7,8,20,21,22,1068,1111,30023].includes(note.kind)&&!addressTarget(note))||([20,21,22,30023].includes(note.kind)||addressTarget(note))&&page.referenceType!=='repost'&&!(addressTarget(note)&&['reply','reaction'].includes(page.referenceType))||!referenceMatches(page,note)||page.referenceType==='reaction'&&((![1,7,8,1068,1111].includes(note.kind)&&!addressTarget(note))||!page.expectedAuthor||note.pubkey!==page.expectedAuthor))throw new LookupError('invalid');
   return note;
  }).then(note=>{
   if(revision!==this.revision||job.signal.aborted)return;if(coordinateOf(page))page.resolved=note;this.publish({open:true,referenceType:page.referenceType,status:'ready',note,fixedReference:!coordinateOf(page),pageKey:coordinateOf(page)?referenceKey(page)+'@'+note.id:undefined,articleMode:page.articleMode??(note.kind===30023||addressTarget(note)?(coordinateOf(page)?'latest':'fixed'):undefined),canBack:this.trail.length>1});
  },error=>{if(revision!==this.revision||job.signal.aborted)return;void unsupportedFromError(error,page,job.signal).then(note=>{if(revision!==this.revision||job.signal.aborted)return;if(note&&coordinateOf(page))page.resolved=note;this.publish(note?{open:true,referenceType:page.referenceType,status:'ready',note,fixedReference:!coordinateOf(page),pageKey:coordinateOf(page)?referenceKey(page)+'@'+note.id:undefined,canBack:this.trail.length>1}:{open:true,referenceType:page.referenceType,status:'error',message:this.failure(error,page.referenceType),canBack:this.trail.length>1});});});
 }
 private loadList(page:ListPage){
  const job=new AbortController();this.abort=job;const revision=++this.revision;this.listRunning=page;
  const live=()=>!job.signal.aborted&&revision===this.revision&&this.trail.at(-1)===page;
  void (async()=>{for(let i=0;i<page.items.length;i++){
   const row=page.items[i];if(!live())return;if(row.status==='ready'||row.status==='error')continue;
   row.status='loading';let pending:Promise<Note>;try{pending=referenceLookup(this.previews)(row.reference,job.signal,lookupContext('foreground'));}catch(error){pending=Promise.reject(error);}this.showList(page);
   try{const note=await pending;if(!live())return;if(!referenceMatches({...row.reference,purpose:'reference'},note))throw new LookupError('invalid');if(!eventDisplaySupported(note))throw new LookupError('unsupported',note.kind,undefined,note);if(!displayableEvent(note))throw new LookupError('invalid');row.note=note;row.status='ready';}
   catch(error){if(!live())return;const note=await unsupportedFromError(error,row.reference,job.signal);if(!live())return;if(note){row.note=note;row.status='ready';}else{row.status='error';row.message=this.failure(error,'reference');}}
   this.trimLists(page);this.showList(page);
  }if(live())this.showList(page);})().finally(()=>{if(this.listRunning===page&&revision===this.revision)this.listRunning=undefined;});
 }
 private trimLists(active:ListPage){const pages=this.trail.filter((p):p is ListPage=>p.mode==='list');let bytes=0,count=0;for(const p of pages)for(const row of p.items)if(row.note){bytes+=new TextEncoder().encode(JSON.stringify(row.note)).length;count++;}
  for(const p of pages)if(p!==active)for(const row of p.items){if(bytes<=2*1024*1024&&count<=50)return;if(row.note){bytes-=new TextEncoder().encode(JSON.stringify(row.note)).length;count--;delete row.note;row.status='idle';}}
 }
 private failure(error:unknown,type:DetailReferenceType){const label=type==='reference'?'参照先':type==='reaction'?'リアクション対象':type==='quote'?'引用元':type==='repost'?'元投稿':'返信先';return referenceFailure(error,label);}
}
