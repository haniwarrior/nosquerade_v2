import emojiRegex from 'emoji-regex';
import {isEventId} from '../post/reply';
import {validKey} from '../account/preferences';
import {safeRelayHint} from '../nostr/relayHint';
import type {Note} from '../timeline/store';
export const DEFAULT_REACTION='❤️';
/** Unicode-data-generated sequences; require exactly one complete match. */
export function unicodeEmoji(value:unknown):value is string{
 if(typeof value!=='string'||value.length>64)return false;
 const match=emojiRegex().exec(value);return !!match&&match.index===0&&match[0]===value;
}
export function ownReactionTarget(event:Note,owner:string):string|undefined{
 if(event.kind!==7||event.pubkey!==owner)return;
 const e=event.tags.filter(t=>t[0]==='e').at(-1),p=event.tags.filter(t=>t[0]==='p').at(-1);
 if(!e||!isEventId(e[1])||p&&!validKey(p[1])||e[3]!==undefined&&(!validKey(e[3])||p&&e[3]!==p[1])||event.tags.some(t=>t[0]==='a'||t[0]==='k'&&t[1]!=='1'))return;
 return e[1];
}
export function reactionPayload(target:Note,emoji:string,hint?:string,after=0){
 if(target.kind!==1||!unicodeEmoji(emoji))throw Error('有効なUnicode絵文字を1つ選択してください。');
 const relay=safeRelayHint(hint)??'';
 return {kind:7 as const,created_at:Math.max(Math.floor(Date.now()/1000),after+1),content:emoji,tags:[['e',target.id,relay,target.pubkey],['p',target.pubkey,relay],['k','1']]};
}
export function deletionPayload(events:readonly Note[],owner:string,exclude:string){
 const ids=[...new Set(events.filter(e=>e.kind===7&&e.pubkey===owner&&e.id!==exclude).map(e=>e.id))];
 return ids.length?{kind:5 as const,created_at:Math.max(Math.floor(Date.now()/1000),...events.map(e=>e.created_at)),content:'',tags:[...ids.map(id=>['e',id]),['k','7']]}:undefined;
}
