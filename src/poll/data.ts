import {isExpired} from 'rx-nostr';
import {verifiedEvent} from '../nostr/validation';
import {safeRelayHint} from '../nostr/relayHint';
import type {Note} from '../timeline/store';
export interface Poll {event:Note;options:{id:string;label:string}[];multiple:boolean;relays:string[];endsAt?:number;error?:string}
export const POLL_LIMITS={options:64,relays:4,rows:64,ownEvents:100,resultEvents:1000,bytes:2*1024*1024,timeout:8000};
/** Fail closed for voting, while retaining the signed question for safe text display. */
export function parsePoll(event:Note):Poll{
 const poll:Poll={event,options:[],multiple:false,relays:[]};
 const fail=()=>poll.error='アンケートの形式または投票先が不正なため投票できません。';
 if(event.kind!==1068||!Number.isSafeInteger(event.created_at)||event.created_at<0||!Array.isArray(event.tags)||event.tags.some(t=>!Array.isArray(t)||!t.every(v=>typeof v==='string'))){fail();return poll;}
 const options=event.tags.filter(t=>t[0]==='option'),types=event.tags.filter(t=>t[0]==='polltype'),ends=event.tags.filter(t=>t[0]==='endsAt'),relays=event.tags.filter(t=>t[0]==='relay');
 const ids=new Set<string>();
 for(const tag of options.slice(0,POLL_LIMITS.options)){if(tag.length!==3||!/^[a-zA-Z0-9]+$/.test(tag[1])||tag[1].length>128||!tag[2]?.trim()||ids.has(tag[1])){fail();continue;}ids.add(tag[1]);poll.options.push({id:tag[1],label:tag[2]});}
 if(options.length<1||options.length>POLL_LIMITS.options)fail();
 if(types.length>1||types.length===1&&(types[0].length!==2||!['singlechoice','multiplechoice'].includes(types[0][1])))fail();
 poll.multiple=types[0]?.[1]==='multiplechoice';
 if(ends.length){const value=ends[0][1],n=Number(value);if(ends.length!==1||ends[0].length!==2||!/^\d+$/.test(value)||!Number.isSafeInteger(n)||n<event.created_at||n>8640000000000)fail();else poll.endsAt=n;}
 for(const tag of relays){const url=safeRelayHint(tag[1]);if(tag.length!==2||!url){fail();continue;}if(!poll.relays.includes(url)&&poll.relays.length<POLL_LIMITS.relays)poll.relays.push(url);}
 if(!poll.relays.length)fail();
 return poll;
}
export const validPoll=(event:Note)=>event.kind===1068&&!parsePoll(event).error;
export const pollOpen=(poll:Poll,now=Math.floor(Date.now()/1000))=>!poll.error&&now>=poll.event.created_at&&!isExpired(poll.event)&&(poll.endsAt===undefined||now<poll.endsAt);
export function selectedResponses(poll:Poll,event:Note,until=Math.floor(Date.now()/1000)):string[]|undefined{
 if(poll.error||!event||!Array.isArray(event.tags)||event.tags.some(t=>!Array.isArray(t)||!t.every(v=>typeof v==='string'))||!Number.isSafeInteger(event.created_at)||event.kind!==1018||event.created_at<poll.event.created_at||event.created_at>Math.min(until,poll.endsAt??until)||isExpired(event))return;
 const refs=event.tags.filter(t=>t[0]==='e');if(refs.length!==1||refs[0][1]!==poll.event.id)return;
 const responses=event.tags.filter(t=>t[0]==='response'),valid=new Set(poll.options.map(o=>o.id));
 if(!responses.length)return;
 if(!poll.multiple)return responses[0].length===2&&valid.has(responses[0][1])?[responses[0][1]]:undefined;
 const ids=[...new Set(responses.filter(t=>t.length===2&&valid.has(t[1])).map(t=>t[1]))];return ids.length?ids:undefined;
}
export interface PollTally {voters:number;counts:number[];latest:Map<string,Note>}
/** At equal seconds, lexicographically smaller IDs win, independent of relay arrival. */
export async function tallyPoll(poll:Poll,events:readonly Note[],until=Math.floor(Date.now()/1000),signal?:AbortSignal):Promise<PollTally>{
 signal?.throwIfAborted();const latest=new Map<string,Note>(),seen=new Set<string>();
 for(const event of events.slice(0,POLL_LIMITS.resultEvents)){signal?.throwIfAborted();if(!event||seen.has(event.id)||!selectedResponses(poll,event,until)||!await verifiedEvent(event))continue;seen.add(event.id);
  signal?.throwIfAborted();const old=latest.get(event.pubkey);if(!old||event.created_at>old.created_at||event.created_at===old.created_at&&event.id<old.id)latest.set(event.pubkey,event);
 }
 const counts=poll.options.map(()=>0);for(const event of latest.values())for(const id of selectedResponses(poll,event,until)!)counts[poll.options.findIndex(o=>o.id===id)]++;
 signal?.throwIfAborted();return {voters:latest.size,counts,latest};
}
