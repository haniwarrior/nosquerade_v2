import {addressTarget,targetAddressKey} from '../post/addressTarget';
import {articleAddress,addressKey,type ArticleMode} from '../article/data';
import {repostableTarget} from '../post/repost';
import type {Note} from '../timeline/store';
import {safeRelayHint} from '../nostr/relayHint';
export const protectedEvent=(event:Pick<Note,'tags'>)=>event.tags.some(tag=>tag.length===1&&tag[0]==='-');
/** The caller resolves and validates a normal-card target first. NIP-18 requires a real relay hint. */
export function repostPayload(event:Note,hint:unknown,mode:ArticleMode='latest',emptyRepostContent=true){
 const relay=safeRelayHint(hint);
 if(!relay)throw Error('リポスト元の有効なリレーヒントがないため送信できません。');
 if(!repostableTarget(event))throw Error('この投稿形式はリポストに対応していません。');
 if(event.kind===30023||addressTarget(event)){const address=event.kind===30023?addressKey(articleAddress(event)!):targetAddressKey(event);if(!address)throw Error('座標を確認できませんでした。');if(mode==='fixed'&&protectedEvent(event))throw Error(event.kind===30030?'保護された絵文字セットは特定バージョン固定でリポストできません。':'保護された記事は特定バージョン固定でリポストできません。');return {kind:16,created_at:Math.floor(Date.now()/1000),tags:[['e',event.id,relay],...(mode==='latest'?[['a',address,relay]]:[]),['p',event.pubkey],['k',String(event.kind)]],content:mode==='latest'?'':JSON.stringify(event)};}
 return {kind:event.kind===1?6:16,created_at:Math.floor(Date.now()/1000),tags:[['e',event.id,relay],['p',event.pubkey],...(event.kind===1?[]:[['k',String(event.kind)]])],content:protectedEvent(event)||(event.kind===1&&emptyRepostContent)?'':JSON.stringify(event)};
}
