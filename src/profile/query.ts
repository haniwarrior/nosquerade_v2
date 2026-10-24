import {createRxBackwardReq,type RxNostr} from 'rx-nostr';
import {Subscription} from 'rxjs';
import {validKey} from '../account/preferences';
import {latestEvent} from '../account/events';
import type {Note} from '../timeline/store';
import type {ProfileReference} from '../post/body';
import {RelayHintBudget} from '../nostr/relayHint';
import {aborted} from '../nostr/repository';
import {validProfileContent,profileName} from './data';
export type ProfileLookup=(reference:ProfileReference,signal:AbortSignal)=>Promise<string|undefined>;
/** Latest verified metadata observed before all relays finish or the deadline. */
export function profileQuery(rx:RxNostr,budget=new RelayHintBudget(),timeoutMs=8000):ProfileLookup{
  return (reference,signal)=>new Promise((resolve,reject)=>{
    if(signal.aborted){reject(aborted());return;}
    if(!validKey(reference.pubkey)){resolve(undefined);return;}
    const urls=budget.candidates(Object.keys(rx.getDefaultRelays({filter:'read-all'})),reference.relayHint);
    if(!urls.length){resolve(undefined);return;}
    const req=createRxBackwardReq(),group=new Subscription();let done=false,newest:Note|undefined;
    const finish=(cancel=false)=>{if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',abort);group.unsubscribe();if(cancel)reject(aborted());else resolve(newest?profileName(newest):undefined);};
    const abort=()=>finish(true),timer=setTimeout(()=>finish(),timeoutMs);signal.addEventListener('abort',abort,{once:true});
    group.add(rx.use(req,{on:{relays:urls}}).subscribe({
      next:({event})=>{if(event.kind===0&&event.pubkey===reference.pubkey&&validProfileContent(event))newest=latestEvent(newest,event,reference.pubkey,0);},
      complete:()=>queueMicrotask(()=>finish()),error:()=>finish(),
    }));
    req.emit({authors:[reference.pubkey],kinds:[0],limit:3,until:Math.floor(Date.now()/1000)+600});req.over();
  });
}
