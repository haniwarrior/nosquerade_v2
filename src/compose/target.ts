import {bech32} from '@scure/base';
import type {Note} from '../timeline/store';
import {replyTarget,isEventId} from '../post/reply';
import {safeRelayHint} from '../nostr/relayHint';
import {validKey} from '../account/preferences';
export type ComposeMode='reply'|'quote';
export interface ComposeTarget {mode:ComposeMode;event:Note;relayHint?:string}
/** Root inheritance is conservative: marked ambiguity never becomes a positional root. */
export function threadRoot(event:Note):{id:string;hint?:string;author?:string}|undefined {
 const es=event.tags.filter(t=>t[0]==='e');
 const marked=es.filter(t=>t[3]==='root');
 let roots=marked;
 if(!roots.length){if(es.some(t=>!!t[3])||!replyTarget(event)||event.content.includes(`#[${event.tags.indexOf(es[0])}]`))return;roots=es.slice(0,1);}
 if(!roots.length||roots.some(t=>!isEventId(t[1])||t[1]===event.id)||new Set(roots.map(t=>t[1])).size!==1)return;
 const authors=roots.map(t=>t[4]).filter(validKey);
 return {id:roots[0][1],hint:roots.map(t=>safeRelayHint(t[2])).find(Boolean),author:new Set(authors).size===1?authors[0]:undefined};
}
export function composePayload(draft:string,owner:string,target?:ComposeTarget):{content:string;tags:string[][]}{
 if(!target)return {content:draft,tags:[]};
 const e=target.event,hint=safeRelayHint(target.relayHint)??'',tags:string[][]=[];
 if(target.mode==='quote'){
  tags.push(['q',e.id,hint,e.pubkey]);
  if(e.pubkey!==owner)tags.push(['p',e.pubkey]);
  const bytes=Uint8Array.from(e.id.match(/../g)!,h=>parseInt(h,16));
  const uri='nostr:'+bech32.encode('note',bech32.toWords(bytes));
  return {content:draft+(draft.endsWith('\n')?'':'\n')+uri,tags};
 }
 const root=threadRoot(e),parent=replyTarget(e);
 if(root)tags.push(['e',root.id,root.hint??'','root',...(root.author?[root.author]:[])]);
 if(!parent&&!e.tags.some(t=>t[0]==='e'))tags.push(['e',e.id,hint,'root',e.pubkey]);
 else tags.push(['e',e.id,hint,'reply',e.pubkey]);
 const participants=new Set([e.pubkey,...e.tags.filter(t=>t[0]==='p'&&validKey(t[1])).map(t=>t[1])]);
 for(const key of participants)if(key!==owner)tags.push(['p',key]);
 return {content:draft,tags};
}
