import {GenericRepostResolver} from './genericReposts';
import type {Lookup} from './repository';
import {supportedPost} from '../post/comment';
import {recordEventSource} from './eventSource';
import {createRxForwardReq,Nip11Registry,type RxNostr} from 'rx-nostr';
import {Subscription} from 'rxjs';
import type {TimelineStore,TimelineReport} from '../timeline/store';
import type {Diagnostic} from '../diagnostics';
import {planTimeline,reqBytes,timelineFilters} from './timelinePlan';
let sequence=0;
/** A bounded group on each configured read relay. No polling or retry on CLOSED. */
export function subscribeTimeline(rx:RxNostr,store:TimelineStore,authors:readonly string[],urls:readonly string[],diagnostic?:Diagnostic,lookup?:Lookup,known=store.findEvent,unfiltered=false,accepted?:()=>void,page?:{external:boolean;challenge:()=>void;fail:(reason:'auth'|'failed')=>void}){
  const generic=lookup?new GenericRepostResolver(lookup,known):undefined;
  const admission=new AbortController();
  const historical=new WeakSet<object>();
  const all=new Subscription(),allowed=new Set(authors);let ended=false;
  const reports=new Map<string,TimelineReport>();
  const publish=(failed=false)=>{
    if(ended)return;
    store.setTimelineReports([...reports.values()]);
    if(page&&failed)queueMicrotask(()=>{if(!ended)page.fail('failed');});
  };
  for(const url of urls){
    const report:TimelineReport={url,totalAuthors:authors.length,parts:0,sent:0,confirmed:0,failedAuthors:0,waitingAuthors:authors.length};reports.set(url,report);
    const begin=async()=>{
      // Reuse rx-nostr's NIP-11 cache/fetch. Do not add a second HTTP request.
      let timer:ReturnType<typeof setTimeout>|undefined;
      const cached=Nip11Registry.get(url);
      diagnostic?.('timeline.nip11.start',{relay:url,cached:!!cached});
      const info=page?.external?cached:cached??await Promise.race([Nip11Registry.getOrFetch(url),new Promise<undefined>(r=>{timer=setTimeout(()=>r(undefined),1500);all.add(()=>clearTimeout(timer));})]);
      clearTimeout(timer);if(ended)return;
      diagnostic?.('timeline.nip11.end',{relay:url,available:!!info});
      const plan=planTimeline(authors,info?.limitation,unfiltered);
      diagnostic?.('timeline.plan',{relay:url,authors:authors.length,parts:plan.parts.length,maxBytes:plan.maxBytes,capacity:plan.capacity,nip11:!!info});
      if(plan.error){report.error=plan.error;report.failedAuthors=authors.length;report.waitingAuthors=0;publish(true);return;}
      const parts=plan.parts.map(part=>({part,id:`f${(++sequence).toString(36)}`,state:'queued' as 'queued'|'sent'|'live'|'closed',group:new Subscription(),reason:''}));
      const short=info?.limitation?.max_subid_length;
      if(parts.some(p=>(typeof short==='number'&&`${p.id}:0`.length>short)||reqBytes(`${p.id}:0`,p.part)>plan.maxBytes)){
        report.error=unfiltered?"闇鍋のREQサイズまたは購読ID長が上限を超えます。":`リレーのREQサイズまたは購読ID長の制約に適合しません。全${authors.length}人がこのリレーでは未購読です。`;report.failedAuthors=authors.length;report.waitingAuthors=0;publish(true);return;
      }
      report.parts=parts.length;
      let delayed=false,connectionIssue:string|undefined;
      const update=()=>{
        report.sent=parts.filter(p=>p.state==='sent'||p.state==='live').length;
        report.confirmed=parts.filter(p=>p.state==='live').length;
        report.failedAuthors=parts.filter(p=>p.state==='closed').reduce((n,p)=>n+p.part.authors.length,0);
        report.waitingAuthors=parts.filter(p=>p.state==='queued').reduce((n,p)=>n+p.part.authors.length,0);
        const rejected=parts.filter(p=>p.state==='closed');
        if(unfiltered)report.error=(connectionIssue??(rejected.length?'闇鍋の購読が拒否・終了されました。':delayed&&!report.confirmed?'闇鍋の購読開始を確認中です。':undefined));
        else report.error=connectionIssue?`${connectionIssue} 全${authors.length}人がこのリレーでは接続回復まで受信できません。`:rejected.length?`${rejected.length}/${parts.length}分割が拒否・終了し、${report.failedAuthors}/${authors.length}人がこのリレーでは未購読です。${[...new Set(rejected.map(p=>p.reason))].join(' / ').slice(0,240)}`:delayed&&(report.waitingAuthors||report.confirmed<parts.length)?`購読開始待ち${report.waitingAuthors}人、EOSE確認${report.confirmed}/${parts.length}分割です。接続・NIP-11待機やリレー応答を確認してください。`:undefined;
        publish(!!connectionIssue||!!rejected.length);
      };
      all.add(rx.createConnectionStateObservable().subscribe(({from,state})=>{
        if(!page?.external&&new URL(from).href!==new URL(url).href)return;
        if(state==='connected')connectionIssue=undefined;
        else if(['error','rejected','terminated','retrying','waiting-for-retrying'].includes(state))connectionIssue=`接続状態：${state}。`;
        update();
      }));
      const waiting=setTimeout(()=>{delayed=true;update();},8000);all.add(()=>clearTimeout(waiting));
      all.add(rx.createOutgoingMessageObservable().subscribe(({to,message})=>{
        if(!page?.external&&new URL(to).href!==new URL(url).href||message[0]!=='REQ')return;
        const part=parts.find(p=>message[1]===`${p.id}:0`);if(!part||part.state==='closed')return;
        part.state='sent';diagnostic?.('timeline.req',{relay:url,part:part.id,authors:part.part.authors.length,bytes:reqBytes(message[1],part.part),limit:part.part.limit+(part.part.genericLimit??0),baseLimit:part.part.limit,repostLimit:part.part.genericLimit});update();
      }));
      all.add(rx.createAllMessageObservable().subscribe(packet=>{
        if(!page?.external&&new URL(packet.from).href!==new URL(url).href)return;
        if(page&&packet.type==='AUTH'&&!report.confirmed){page.challenge();return;}
        if(!('subId'in packet))return;
        const part=parts.find(p=>packet.subId===`${p.id}:0`);if(!part||part.state==='closed')return;
        if(accepted&&packet.type==='EVENT'&&part.state!=='live')historical.add(packet.event);
        if(packet.type==='EOSE'){part.state='live';accepted?.();update();}
        if(packet.type==='CLOSED'){
          if(page&&/auth-required|authentication required/i.test(packet.notice)){page.fail('auth');return;}
          part.state='closed';part.reason=packet.notice.slice(0,160);part.group.unsubscribe();update();
          diagnostic?.('timeline.closed',{relay:url,part:part.id,authors:part.part.authors.length});
        }
      }));
      for(const part of parts){
        if(ended)break;
        all.add(part.group);
        const req=createRxForwardReq(part.id),filters=timelineFilters(part.part);
        part.group.add(rx.use(req,{on:{relays:[url]}}).subscribe(({event,from})=>{
          if(page&&(!page.external&&new URL(from).href!==new URL(url).href||!filters.some(f=>f.kinds.includes(event.kind))))return;
          if(ended||part.state==='closed'||(!unfiltered&&!allowed.has(event.pubkey)))return;
          const history=!!accepted&&(part.state!=='live'||historical.has(event));
          if(event.kind===16){void generic?.resolve(event,admission.signal).then(valid=>{if(valid&&!ended&&part.state!=='closed'){recordEventSource(event,url);accepted?.();store.receiveHome(event,history);}});}
          else if(supportedPost(event,store.findEvent)){recordEventSource(event,url);accepted?.();store.receiveHome(event,history);}
        }));
        req.emit(filters);
      }
      update();
    };
    void begin().catch(()=>{if(ended)return;report.error=unfiltered?"闇鍋の購読計画を開始できません。":`購読計画を開始できません。全${authors.length}人がこのリレーでは未購読です。`;report.failedAuthors=authors.length;report.waitingAuthors=0;publish(true);});
  }
  publish();
  return ()=>{ended=true;admission.abort();generic?.dispose();all.unsubscribe();store.setTimelineReports([]);};
}
