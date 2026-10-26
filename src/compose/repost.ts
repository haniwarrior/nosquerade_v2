import type {Note} from '../timeline/store';
import {safeRelayHint} from '../nostr/relayHint';
export const protectedEvent=(event:Pick<Note,'tags'>)=>event.tags.some(tag=>tag.length===1&&tag[0]==='-');
/** The caller resolves and validates kind:1 first. NIP-18 requires a real relay hint. */
export function repostPayload(event:Note,hint:unknown){
 const relay=safeRelayHint(hint);
 if(!relay)throw Error('リポスト元の有効なリレーヒントがないため送信できません。');
 if(event.kind!==1)throw Error('リポスト対象がkind:1ではありません。');
 return {kind:6 as const,created_at:Math.floor(Date.now()/1000),tags:[['e',event.id,relay],['p',event.pubkey]],content:protectedEvent(event)?'':JSON.stringify(event)};
}
