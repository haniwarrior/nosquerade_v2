import {validAward} from '../user/award';
import {addressTarget,targetAddress,targetAddressKey,targetKind} from '../post/addressTarget';
import {reactionEventTarget} from '../post/reactionEvent';

import {isPickerPresentationVariant} from '../emoji/unicode';
import {validPoll} from '../poll/data';
import {customEmoji,emojiTag,mergeEmojis,type CustomEmoji} from '../emoji/data';
import {actionableComment} from '../post/comment';
import {safeEmojiUrl,emojiTags} from '../post/body';
import emojiRegex from 'emoji-regex';
import {isEventId} from '../post/reply';
import {validKey} from '../account/preferences';
import {safeRelayHint} from '../nostr/relayHint';
import type {Note} from '../timeline/store';
export const DEFAULT_REACTION='❤️';
/** One complete emoji-regex match or an exact pinned CLDR presentation form. */
export function unicodeEmoji(value:unknown):value is string{
 if(typeof value!=='string'||value.length>64)return false;
 const match=emojiRegex().exec(value);return (!!match&&match.index===0&&match[0]===value)||isPickerPresentationVariant(value);
}
export function ownReactionTarget(event:Note,owner:string):string|undefined{
 if(event.kind!==7||event.pubkey!==owner||ownReactionKind(event)===undefined)return;
 if(targetKind(ownReactionKind(event))&&!reactionEventTarget(event))return;
 const e=event.tags.filter(t=>t[0]==='e').at(-1),p=event.tags.filter(t=>t[0]==='p').at(-1);
 if(!e||!isEventId(e[1])||p&&!validKey(p[1])||e[3]!==undefined&&(!validKey(e[3])||p&&e[3]!==p[1])||(targetKind(ownReactionKind(event))?(()=>{const as=event.tags.filter(t=>t[0]==='a'),a=as.length===1&&targetAddress(as[0][1]);return !a||a.pubkey!==(p?.[1]??e[3]);})():event.tags.some(t=>t[0]==='a')))return;
 return e[1];
}
export function ownReactionKind(event:Note):1|7|8|1068|1111|30023|30030|30078|undefined{const ks=event.tags.filter(t=>t[0]==='k');if(!ks.length&&reactionEventTarget(event)?.kind===30023)return;return ks.length===0?(targetKind(reactionEventTarget(event)?.kind)&&targetAddress(reactionEventTarget(event)?.coordinate)?reactionEventTarget(event)!.kind as 30023|30030|30078:1):ks.length===1&&ks[0].length===2&&['1','7','8','1068','1111','30023','30030','30078'].includes(ks[0][1])?Number(ks[0][1]) as 1|7|8|1068|1111|30023|30030|30078:undefined;}
export type CustomReaction=CustomEmoji;
export type ReactionSelection=string|CustomReaction;
/** Settings accept legacy Unicode strings or a complete, independently usable custom definition. */
export function reactionSelection(value:unknown):ReactionSelection|undefined{
 if(typeof value==='string')return unicodeEmoji(value)?value:undefined;
 const e=customEmoji(value as CustomReaction);return e?{shortcode:e.shortcode,url:e.url,...(e.coordinate?{coordinate:e.coordinate}:{})}:undefined;
}
export function reactionChoice(value:ReactionSelection):{content:string;tags:string[][]}|undefined{
 if(typeof value==='string')return unicodeEmoji(value)?{content:value,tags:[]}:undefined;
 const e=customEmoji(value);return e?{content:':'+e.shortcode+':',tags:[emojiTag(e)]}:undefined;
}
/** Bounded choices from already displayed event metadata, never fetches emoji sets. */
export function reactionCustomChoices(...events:(Note|undefined)[]):CustomReaction[]{return mergeEmojis(...events.filter((e):e is Note=>!!e).map(e=>e.tags.filter(t=>t[0]==='emoji'&&t.length>=3&&t.length<=4).map(t=>({shortcode:t[1],url:t[2],coordinate:t[3]})))).slice(0,16);}

export function reactionPayload(target:Note,emoji:ReactionSelection,hint?:string,after=0){
 const selection=reactionChoice(emoji);if(addressTarget(target)&&!targetAddressKey(target))throw Error('対象イベントの座標が不正です。');if(!(([1,7].includes(target.kind)||addressTarget(target)||validAward(target)||validPoll(target))||target.kind===1111&&actionableComment(target))||!selection)throw Error('有効な絵文字を選択してください。');
 const relay=safeRelayHint(hint)??'';
 return {kind:7 as const,created_at:Math.max(Math.floor(Date.now()/1000),after+1),content:selection.content,tags:[['e',target.id,relay,target.pubkey],['p',target.pubkey,relay],['k',String(target.kind)],...(addressTarget(target)?[['a',targetAddressKey(target)!,relay,target.pubkey]]:[]),...selection.tags]};
}
export function deletionPayload(events:readonly Note[],owner:string,exclude:string){
 const ids=[...new Set(events.filter(e=>e.kind===7&&e.pubkey===owner&&e.id!==exclude).map(e=>e.id))];
 return ids.length?{kind:5 as const,created_at:Math.max(Math.floor(Date.now()/1000),...events.map(e=>e.created_at)),content:'',tags:[...ids.map(id=>['e',id]),['k','7']]}:undefined;
}
