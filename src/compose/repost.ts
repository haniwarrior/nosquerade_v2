import {articleAddress,addressKey,type ArticleMode} from '../article/data';
import {repostableTarget} from '../post/repost';
import type {Note} from '../timeline/store';
import {safeRelayHint} from '../nostr/relayHint';
export const protectedEvent=(event:Pick<Note,'tags'>)=>event.tags.some(tag=>tag.length===1&&tag[0]==='-');
/** The caller resolves and validates a normal-card target first. NIP-18 requires a real relay hint. */
export function repostPayload(event:Note,hint:unknown,mode:ArticleMode='latest'){
 const relay=safeRelayHint(hint);
 if(!relay)throw Error('リポスト元の有効なリレーヒントがないため送信できません。');
 if(!repostableTarget(event))throw Error('この投稿形式はリポストに対応していません。');
 if(event.kind===30023){const address=articleAddress(event)!;if(mode==='fixed'&&protectedEvent(event))throw Error('保護された記事は特定バージョン固定でリポストできません。');return {kind:16,created_at:Math.floor(Date.now()/1000),tags:[['e',event.id,relay],...(mode==='latest'?[['a',addressKey(address),relay]]:[]),['p',event.pubkey],['k','30023']],content:mode==='latest'?'':JSON.stringify(event)};}
 return {kind:event.kind===1?6:16,created_at:Math.floor(Date.now()/1000),tags:[['e',event.id,relay],['p',event.pubkey],...(event.kind===1?[]:[['k',String(event.kind)]])],content:protectedEvent(event)?'':JSON.stringify(event)};
}
