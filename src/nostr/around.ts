import {isExpired,type RxNostr} from 'rx-nostr';
import {finitePage,orderPosts,tagLimits,type TimeSlice} from '../user/pageQuery';
import {planTimeline,timelineFilters} from './timelinePlan';
import {supportedPost,referenceMatches} from '../post/comment';
import {showHome,replyRelation,type ReplyFilterSettings} from '../replyFilter/data';
import {GenericRepostResolver} from './genericReposts';
import {verifiedEvent} from './validation';
import type {Lookup} from './repository';
import type {Note} from '../timeline/store';

export type Direction='older'|'newer';
export type Span={since:number;until:number;part?:number;size?:number};
export type Edge={at:number;pending?:Span[];end?:boolean;warning?:string};
export type AroundState={older:Edge;newer:Edge;notes:Note[];loaded:boolean};
export type AroundQuery=(anchor:Note,state:AroundState,direction:Direction|'initial',signal:AbortSignal)=>Promise<AroundState>;
export function initialAround(anchor:Note):AroundState{
 return {notes:[anchor],loaded:false,older:{at:anchor.created_at,pending:[{since:Math.max(0,anchor.created_at-3600),until:Math.min(anchor.created_at,Math.floor(Date.now()/1000))}]},newer:{at:anchor.created_at}};
}
export function nextSpan(edge:Edge,d:Direction,now:number):Span|undefined{
 if(edge.end)return;
 if(edge.pending?.length)return edge.pending[0];
 const since=d==='older'?Math.max(0,edge.at-3600):edge.at+1;
 const until=Math.min(now,d==='older'?edge.at-1:edge.at+3600);
 return since<=until?{since,until}:undefined;
}
type Scope={owner:string;authors:readonly string[];open:boolean;urls:string[];reply:ReplyFilterSettings;mention:ReplyFilterSettings};
type Known=(id:string)=>Note|undefined;
const kinds=timelineFilters({unfiltered:true,authors:[],limit:90}).flatMap(f=>f.kinds);
const MAX_REQUESTS=8,MAX_BYTES=2*1024*1024;
export function aroundQuery(rx:RxNostr,scope:()=>Scope,lookup:Lookup,known:Known):AroundQuery{
 return async(anchor,state,direction,signal)=>{
  const {owner,authors,open,urls,reply,mention}=scope();
  if(!owner)throw Error('ログインが必要です。');
  if(!open&&!authors.length)return {...state,loaded:true,
   older:{...state.older,end:true,warning:'フォロー先がないか、まだ取得できていません。'},newer:{...state.newer,end:true}};
  const now=Math.floor(Date.now()/1000);
  const destinations=urls.slice(0,8);
  const caps=await Promise.all(destinations.map(tagLimits));
  signal.throwIfAborted();
  // One author plan across eligible relays keeps continuation offsets stable.
  const peers=destinations.flatMap((url,i)=>{
   const c=caps[i];
   const plan=planTimeline(authors,c,open);
   return !plan.parts.length||(c.max_limit??1)<1||(c.max_subid_length??16)<16||plan.maxBytes<160?[]:[{url,max:plan.maxBytes,limit:c.max_limit??300}];
  });
  if(!peers.length)throw Error('照会できるリレーがありません。');
  const max=Math.min(...peers.map(p=>p.max));
  const limit=Math.min(300,...peers.map(p=>p.limit));
  const parts=planTimeline(authors,{max_message_length:max},open).parts;
  const rows=new Map(state.notes.map(n=>[n.id,n]));
  const allowed=new Set(authors);
  const find=(id:string)=>rows.get(id)??known(id);
  const generic=new GenericRepostResolver(lookup,find);
  let parents=0;
  const read=async(d:Direction):Promise<Edge>=>{
   const edge=state[d],span=nextSpan(edge,d,now);
   if(!span)return {...edge,end:true};
   const queue=edge.pending?.slice()??[span];
   let remaining=MAX_BYTES,partial=peers.length!==urls.length,failed=false,dense=false;
   const deadline=AbortSignal.timeout(8000),job=AbortSignal.any([signal,deadline]);
   const collected=new Map<string,Note>();
   const samples=new Map<string,Note>();
   let at=edge.at;
   for(let i=0;i<MAX_REQUESTS&&queue.length&&!job.aborted&&remaining>0;i++){
    const current=queue[0],{since,until,part=0}=current;
    const size=Math.min(current.size??60,limit);
    const slice:TimeSlice={initialBatch:direction==='initial'&&i===0,since,remaining,counts:new Map(),limited:false,responded:false};
    const batch=await finitePage(rx,peers.map(p=>p.url),3500,{authors:parts[part].authors},kinds,size,Math.min(now,until),job,true,slice).catch(()=>undefined);
    signal.throwIfAborted();
    // A local stop leaves the slice pending, even when no event has passed verification yet.
    if(!batch||!slice.responded){
     failed=!slice.limited&&(!deadline.aborted||i===0);
     break;
    }
    remaining=slice.remaining;
    partial ||= !batch.complete;
    const full=slice.limited||[...slice.counts.values()].some(n=>n>=size);
    if(full&&since<until){
     // Saturation cannot advance the cursor. Keep a bounded sample in case
     // the budget expires before the smaller intervals finish.
     for(const e of batch.events)if(!rows.has(e.id)&&(open||allowed.has(e.pubkey)))samples.set(e.id,e);
     if(samples.size>120){
      const nearest=[...samples.values()].sort((a,b)=>d==='older'?orderPosts(a,b):orderPosts(b,a));
      for(const e of nearest.slice(120))samples.delete(e.id);
     }
     const near=Math.max(1,Math.floor((until-since+1)/8));
     const mid=d==='older'?until-near:since+near-1;
     const left={since,until:mid,part},right={since:mid+1,until,part};
     queue.splice(0,1,...(d==='older'?[right,left]:[left,right]));
     continue;
    }
    for(const e of batch.events){
     if(!rows.has(e.id)&&!collected.has(e.id)&&(open||allowed.has(e.pubkey))&&await verifiedEvent(e))collected.set(e.id,e);
    }
    // Preserve the last partial batch, but do not mark its interval complete.
    if(deadline.aborted||slice.remaining<0)break;
    if(full&&size<limit&&!slice.limited){queue[0]={...current,size:limit};continue;}
    dense ||= full;
    queue.shift();
    if(part+1<parts.length)queue.unshift({since,until,part:part+1});
    else at=d==='older'?since:until;
    if(collected.size>=120)break;
   }
   if(queue.length)for(const e of samples.values()){
    if(collected.size>=120)break;
    signal.throwIfAborted();
    if(!collected.has(e.id)&&await verifiedEvent(e))collected.set(e.id,e);
   }
   const ordered=[...collected.values()].sort(orderPosts);
   const local=new Map(ordered.map(n=>[n.id,n]));
   const evidence=(id:string)=>local.get(id)??find(id);
   for(const note of ordered){
    signal.throwIfAborted();
    if(note.kind===16&&!await generic.resolve(note,job)){partial=true;continue;}
    if(!supportedPost(note,evidence)||isExpired(note))continue;
    if(!open&&!showHome(note,owner,allowed,reply,mention,evidence)){
     const relation=replyRelation(note,evidence),ref=relation.reference;
     if(!ref||relation.status!=='unknown'||!['following','own'].includes(reply.scope))continue;
     if(parents++>=12||job.aborted){partial=true;continue;}
     try{
      const p=await lookup({...ref,lowPriority:true},job);
      if(!referenceMatches(ref,p)||!await verifiedEvent(p))continue;
      local.set(ref.id,p);
     }catch{partial=true;continue;}
     if(!showHome(note,owner,allowed,reply,mention,evidence))continue;
    }
    rows.set(note.id,note);
   }
   signal.throwIfAborted();
   const pending=queue.length?queue:undefined;
   const message=failed?'取得できませんでした。同じ範囲を再試行できます。':
    pending?'取得上限に達しました。同じ時間帯の続きを取得できます。':
    partial?'一部の投稿またはリレーを確認できませんでした。':undefined;
   const warning=dense?'同秒の投稿が上限に達したため、一部を取得できなかった可能性があります。'+(message??''):message;
   return {at,pending,warning,end:!pending&&(d==='older'?at===0:at>=now)};
  };
  try{
   const [older,newer]=await Promise.all([
    direction==='newer'?state.older:read('older'),
    direction==='older'?state.newer:read('newer')
   ]);
   return {older,newer,loaded:true,notes:[...rows.values()].sort(orderPosts)};
  }finally{generic.dispose();}
 };
}
