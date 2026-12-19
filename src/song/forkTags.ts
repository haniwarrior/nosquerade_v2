import {isEventId} from '../post/nip10';
import {safeRelayHint} from '../nostr/relayHint';

export interface ForkTags {root:string;parent:string;hint?:string}
/** undefined is an ordinary song, null is an unusable reference. */
export function forkTags(tags:readonly (readonly string[])[]):ForkTags|null|undefined{
 let root:readonly string[]|undefined,parent:readonly string[]|undefined;
 for(const t of tags){
  if(t[0]!=='e')continue;
  if(t[3]!=='root'&&t[3]!=='parent'){
   if(t.slice(2).some(v=>v==='root'||v==='parent'))return null;
   continue;
  }
  if(t.length!==4||!isEventId(t[1]))return null;
  if(t[3]==='root'){if(root)return null;root=t;}
  else {if(parent)return null;parent=t;}
 }
 if(!parent&&!root)return;
 if(!parent||!root)return null;
 return {root:root[1],parent:parent[1],hint:safeRelayHint(parent[2])??(parent[1]===root[1]?safeRelayHint(root[2]):undefined)};
}

export function validNext(link:ForkTags,root:string,seen:ReadonlySet<string>){
 return link.root===root&&!seen.has(root)&&!seen.has(link.parent);
}
