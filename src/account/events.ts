import type {Note} from '../timeline/store';
import {validKey} from './preferences';
import {normalizeRelay,type RelaySetting} from './relays';
export function latestEvent(previous:Note|undefined,event:Note,owner:string,kind:number):Note|undefined {
  if(event.pubkey!==owner||event.kind!==kind)return previous;
  return !previous||event.created_at>previous.created_at||(event.created_at===previous.created_at&&event.id<previous.id)?event:previous;
}
export function followKeys(event:Note):string[]{
  return [...new Set(event.tags.filter(t=>Array.isArray(t)&&t[0]==='p'&&validKey(t[1])).map(t=>t[1]))];
}
export function serverRelays(event:Note):{relays:RelaySetting[];excluded:number}{
  const map=new Map<string,RelaySetting>();let excluded=0;
  for(const tag of event.tags){
    if(!Array.isArray(tag)||tag[0]!=='r')continue;
    const url=normalizeRelay(tag[1]);const marker=tag[2];
    if(!url||(marker!==undefined&&marker!=='read'&&marker!=='write')||tag.length>3){excluded++;continue;}
    if(!map.has(url)&&map.size>=32){excluded++;continue;}
    const old=map.get(url);
    map.set(url,{url,read:!!old?.read||marker!=='write',write:!!old?.write||marker!=='read'});
  }
  return {relays:[...map.values()],excluded};
}
