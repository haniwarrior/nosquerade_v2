import {actionableComment} from '../post/comment';
import {safeEmojiUrl,emojiTags} from '../post/body';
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
 if(event.kind!==7||event.pubkey!==owner||ownReactionKind(event)===undefined)return;
 const e=event.tags.filter(t=>t[0]==='e').at(-1),p=event.tags.filter(t=>t[0]==='p').at(-1);
 if(!e||!isEventId(e[1])||p&&!validKey(p[1])||e[3]!==undefined&&(!validKey(e[3])||p&&e[3]!==p[1])||event.tags.some(t=>t[0]==='a'))return;
 return e[1];
}
export function ownReactionKind(event:Note):1|7|1111|undefined{const ks=event.tags.filter(t=>t[0]==='k');return ks.length===0?1:ks.length===1&&ks[0].length===2&&['1','7','1111'].includes(ks[0][1])?Number(ks[0][1]) as 1|7|1111:undefined;}
export interface CustomReaction {shortcode:string;url:string}
export type ReactionSelection=string|CustomReaction;
export function reactionChoice(value:ReactionSelection):{content:string;tags:string[][]}|undefined{
 if(typeof value==='string')return unicodeEmoji(value)?{content:value,tags:[]}:undefined;
 if(!value||!/^[A-Za-z0-9_-]{1,100}$/.test(value.shortcode))return;const url=safeEmojiUrl(value.url);return url?{content:':'+value.shortcode+':',tags:[['emoji',value.shortcode,url]]}:undefined;
}
/** Bounded choices from already displayed event metadata, never fetches emoji sets. */
export function reactionCustomChoices(...events:(Note|undefined)[]):CustomReaction[]{const values=new Map<string,CustomReaction>();for(const e of events)if(e)for(const [shortcode,url] of emojiTags(e.tags)){if(!values.has(shortcode)&&values.size<16)values.set(shortcode,{shortcode,url});}return [...values.values()];}
export function reactionPayload(target:Note,emoji:ReactionSelection,hint?:string,after=0){
 const selection=reactionChoice(emoji);if(!([1,7].includes(target.kind)||target.kind===1111&&actionableComment(target))||!selection)throw Error('有効なUnicode絵文字を1つ選択してください。');
 const relay=safeRelayHint(hint)??'';
 return {kind:7 as const,created_at:Math.max(Math.floor(Date.now()/1000),after+1),content:selection.content,tags:[['e',target.id,relay,target.pubkey],['p',target.pubkey,relay],['k',String(target.kind)],...selection.tags]};
}
export function deletionPayload(events:readonly Note[],owner:string,exclude:string){
 const ids=[...new Set(events.filter(e=>e.kind===7&&e.pubkey===owner&&e.id!==exclude).map(e=>e.id))];
 return ids.length?{kind:5 as const,created_at:Math.max(Math.floor(Date.now()/1000),...events.map(e=>e.created_at)),content:'',tags:[...ids.map(id=>['e',id]),['k','7']]}:undefined;
}
