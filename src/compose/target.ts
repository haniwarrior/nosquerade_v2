import {validAward} from '../user/award';
import {addressTarget,targetAddressKey,targetCoordinate} from '../post/addressTarget';
import {encodeCoordinate} from '../post/coordinate';
import {encodeEventLink} from '../post/eventLink';
import type {ArticleMode} from '../article/data';
import {validPoll} from '../poll/data';
import {actionableComment} from '../post/comment';
import {bech32} from '@scure/base';
import type {Note} from '../timeline/store';
import {replyTarget} from '../post/reply';
import {safeRelayHint} from '../nostr/relayHint';
import {validKey} from '../account/preferences';
export type ComposeMode='reply'|'quote';
export interface ComposeTarget {mode:ComposeMode;event:Note;relayHint?:string;articleMode?:ArticleMode}
export {nip10Root as threadRoot} from '../post/nip10';
import {nip10Root as threadRoot} from '../post/nip10';
export function composePayload(draft:string,owner:string,target?:ComposeTarget):{content:string;tags:string[][]}{
 if(!target)return {content:draft,tags:[]};
 const e=target.event,hint=safeRelayHint(target.relayHint)??'',tags:string[][]=[];
 if(target.mode==='quote'){
  if(addressTarget(e)){const coordinate=targetCoordinate(e),uri=target.articleMode==='fixed'?encodeEventLink(e):coordinate&&encodeCoordinate(coordinate);if(!uri)throw Error('引用先をエンコードできません。');tags.push(['q',target.articleMode==='fixed'?e.id:targetAddressKey(e)!,hint,...(target.articleMode==='fixed'?[e.pubkey]:[])]);if(e.pubkey!==owner)tags.push(['p',e.pubkey]);return {content:draft+(draft.endsWith('\n')?'':'\n')+'nostr:'+uri,tags};}

  if(!(([1,7].includes(e.kind)||validAward(e)||validPoll(e))||e.kind===1111&&actionableComment(e)))throw Error('この投稿形式は引用に対応していません。');
  tags.push(['q',e.id,hint,e.pubkey]);
  if(e.pubkey!==owner)tags.push(['p',e.pubkey]);
  const bytes=Uint8Array.from(e.id.match(/../g)!,h=>parseInt(h,16));
  const author=Uint8Array.from(e.pubkey.match(/../g)!,h=>parseInt(h,16));
  const uri='nostr:'+(e.kind!==1?bech32.encode('nevent',bech32.toWords(Uint8Array.from([0,32,...bytes,2,32,...author,3,4,0,0,(e.kind>>>8)&255,e.kind&255])),5000):bech32.encode('note',bech32.toWords(bytes)));
  return {content:draft+(draft.endsWith('\n')?'':'\n')+uri,tags};
 }
 if(e.kind!==1)throw Error('この投稿形式にはNIP-22の返信処理が必要です。');
 const root=threadRoot(e),parent=replyTarget(e);
 if(root)tags.push(['e',root.id,root.hint??'','root',...(root.author?[root.author]:[])]);
 if(!parent&&!e.tags.some(t=>t[0]==='e'))tags.push(['e',e.id,hint,'root',e.pubkey]);
 else tags.push(['e',e.id,hint,'reply',e.pubkey]);
 const participants=new Set([e.pubkey,...e.tags.filter(t=>t[0]==='p'&&validKey(t[1])).map(t=>t[1])]);
 for(const key of participants)if(key!==owner)tags.push(['p',key]);
 return {content:draft,tags};
}
