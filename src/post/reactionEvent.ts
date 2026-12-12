import {isEventId} from './nip10';
import {safeRelayHint} from '../nostr/relayHint';
import type {Note} from '../timeline/store';
/** Structural NIP-25 eligibility for displaying the reaction itself, not feed admission. */
export function reactionEventTarget(event:{kind:number;id?:string;tags:unknown}){
 if(event.kind!==7||!Array.isArray(event.tags)||!event.tags.every(t=>Array.isArray(t)&&t.every(v=>typeof v==='string')))return;
 const tags=event.tags as string[][],e=tags.filter(t=>t[0]==='e').at(-1),p=tags.filter(t=>t[0]==='p').at(-1),ks=tags.filter(t=>t[0]==='k'),as=tags.filter(t=>t[0]==='a');
 if(!e||!isEventId(e[1])||e[1]===event.id||p&&!isEventId(p[1])||e[3]!==undefined&&(!isEventId(e[3])||p&&e[3]!==p[1])||ks.length>1||ks.some(t=>t.length!==2||!/^(0|[1-9]\d*)$/.test(t[1])||Number(t[1])>65535)||as.length>1)return;
 let kind=Number(ks[0]?.[1]??1),addressAuthor:string|undefined;
 if(as.length){const m=/^(0|[1-9]\d*):([0-9a-f]{64}):(.*)$/.exec(as[0][1]??'');if(!m||as[0].length>4||as[0][3]!==undefined&&as[0][3]!==m[2]||/[\u0000-\u001f\u007f]/.test(m[3]))return;const k=Number(m[1]);if(!(k>=30000&&k<40000||k>=10000&&k<20000&&!m[3])||ks.length&&kind!==k)return;kind=k;addressAuthor=m[2];}
 const author=p?.[1]??e[3]??addressAuthor;if(addressAuthor&&author!==addressAuthor)return;
 return {id:e[1],author,kind,...(as.length?{coordinate:as[0][1]}:{}),relayHint:safeRelayHint(e[2])};
}
export const validReaction=(event:Pick<Note,'kind'|'id'|'tags'>)=>!!reactionEventTarget(event);
