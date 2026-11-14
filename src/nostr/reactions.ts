import {createRxForwardReq,Nip11Registry,type RxNostr} from 'rx-nostr';
import {Subscription} from 'rxjs';
import {isExpired} from 'rx-nostr';
import {planTimeline,MAX_REQ_BYTES,FALLBACK_REQ_BYTES} from './timelinePlan';
import {reactionTarget,type KnownEvent} from '../post/reaction';
import {recordEventSource} from './eventSource';
import {HISTORY_LIMIT} from './config';
import type {TimelineStore,ReactionReport} from '../timeline/store';
import type {Diagnostic} from '../diagnostics';
let sequence=0;
/** At most one recipient subscription per read relay, sharing rx's existing sockets. */
export function subscribeReactions(rx:RxNostr,store:TimelineStore,viewer:string,authors:readonly string[],urls:readonly string[],known:KnownEvent,diagnostic?:Diagnostic){
  const all=new Subscription(),reports=new Map<string,ReactionReport>();let ended=false;
  const publish=()=>{if(!ended)store.setReactionReports([...reports.values()]);};
  for(const url of urls){
    const report:ReactionReport={url,status:'planning'};reports.set(url,report);
    const begin=async()=>{
      let timer:ReturnType<typeof setTimeout>|undefined;
      const cached=Nip11Registry.get(url);
      const info=cached??await Promise.race([Nip11Registry.getOrFetch(url),new Promise<undefined>(r=>{timer=setTimeout(()=>r(undefined),1500);all.add(()=>clearTimeout(timer));})]);
      clearTimeout(timer);if(ended)return;
      const limits=info?.limitation,follow=planTimeline(authors,limits);
      const max=limits?.max_subscriptions;
      // Keep the existing follow capacity and its three transient query slots intact.
      if(follow.error||(typeof max==='number'&&Number.isFinite(max)&&follow.parts.length+4>max)){
        report.status='skipped';report.message='Reaction購読枠が不足しています。フォロー購読と個別取得の枠を優先しました。';publish();return;
      }
      const id=`r${(++sequence).toString(36)}`,subId=`${id}:0`;
      const limit=Math.min(HISTORY_LIMIT,typeof limits?.max_limit==='number'?Math.max(0,Math.floor(limits.max_limit)):HISTORY_LIMIT);
      if(limit<1){report.status='skipped';report.message='リレーのmax_limitが0のためReactionは購読しません。';publish();return;}
      const filter={kinds:[7],'#p':[viewer],limit};
      const maxBytes=Math.min(limits?.max_message_length??FALLBACK_REQ_BYTES,MAX_REQ_BYTES);
      if((limits?.max_subid_length!==undefined&&subId.length>limits.max_subid_length)||new TextEncoder().encode(JSON.stringify(['REQ',subId,filter])).length>maxBytes){
        report.status='skipped';report.message='リレーのREQサイズまたは購読ID長の制限でReactionは購読できません。';publish();return;
      }
      const group=new Subscription();all.add(group);
      all.add(rx.createOutgoingMessageObservable().subscribe(({to,message})=>{
        if(!ended&&new URL(to).href===new URL(url).href&&message[0]==='REQ'&&message[1]===subId){report.status='sent';publish();diagnostic?.('reaction.req',{relay:url,limit});}
      }));
      all.add(rx.createAllMessageObservable().subscribe(packet=>{
        if(ended||new URL(packet.from).href!==new URL(url).href||!('subId'in packet)||packet.subId!==subId||report.status==='closed')return;
        if(packet.type==='EOSE'){report.status='live';report.message=undefined;publish();}
        if(packet.type==='CLOSED'){report.status='closed';report.message=`Reaction購読が終了しました：${packet.notice.slice(0,160)}`;group.unsubscribe();publish();}
      }));
      const wait=setTimeout(()=>{if(!ended&&report.status!=='live'&&report.status!=='closed'){report.message='Reaction購読の開始またはEOSEを確認できていません。';publish();}},8000);all.add(()=>clearTimeout(wait));
      const req=createRxForwardReq(id);
      group.add(rx.use(req,{on:{relays:[url]}}).subscribe(({event,from})=>{
        if(!ended&&report.status!=='closed'&&!isExpired(event)&&reactionTarget(event,viewer,known)){recordEventSource(event,from);store.receive(event);}
      }));
      req.emit(filter);
    };
    void begin().catch(()=>{if(!ended){report.status='error';report.message='Reaction購読を開始できませんでした。';publish();}});
  }
  publish();return ()=>{ended=true;all.unsubscribe();store.setReactionReports([]);};
}
