import {validAward} from '../user/award';
import {addressTarget,targetCoordinate,targetKind} from '../post/addressTarget';
import {coordinateKey,coordinateMatches} from '../post/coordinate';
import {validPoll} from '../poll/data';
import {validReaction} from '../post/reactionEvent';
import {mentionReferences} from '../post/mention';
import type {Note} from '../timeline/store';
import type {Lookup} from '../nostr/repository';
import {isExpired} from 'rx-nostr';
import {verifiedEvent} from '../nostr/validation';
import {commentThread,referenceMatches,type CommentScope} from '../post/comment';
import {nip10ReplyTarget,nip10Root,nip10IsRoot} from '../post/nip10';
import {safeRelayHint} from '../nostr/relayHint';
import {eventSource} from '../nostr/eventSource';
import {isEventId} from '../post/reply';
import type {ComposeTarget} from './target';
/** At most one root lookup, through the existing shared finite repository.
 * Never walk an ambiguous legacy chain or synthesize an absent author. */
export async function commentPayload(draft:string,target:ComposeTarget,lookup:Lookup|undefined,signal:AbortSignal){
 const parent=target.event;
 if(isExpired(parent)||!await verifiedEvent(parent))throw Error('返信先を検証できませんでした。');signal.throwIfAborted();
 let root:CommentScope|undefined;
 if(parent.kind===1111){
  root=commentThread(parent)?.root;
  if(root){if(!lookup)throw Error('返信スレッドの起点を確認できませんでした。');const origin=await lookup(root.coordinate?{coordinate:root.coordinate,purpose:'reference',expectedKind:root.kind,expectedAuthor:root.author,relayHint:root.relayHint}:{id:root.id,expectedKind:root.kind,expectedAuthor:root.author,relayHint:root.relayHint},signal);signal.throwIfAborted();if((root.coordinate?!coordinateMatches(root.coordinate,origin):origin.id!==root.id)||origin.kind!==root.kind||origin.pubkey!==root.author||!(root.kind===7?validReaction(origin):root.kind===8?validAward(origin):root.kind===1068?validPoll(origin):targetKind(root.kind)?addressTarget(origin):nip10IsRoot(origin))||isExpired(origin)||!await verifiedEvent(origin))throw Error('返信スレッドの起点が一致しません。');}
 }
 else if(addressTarget(parent)){const coordinate=targetCoordinate(parent);if(!coordinate)throw Error('対象イベントの座標が不正です。');root={id:coordinateKey(coordinate),coordinate,kind:parent.kind as 30023|30030|30078,author:parent.pubkey,relayHint:target.relayHint};}
 else if(validAward(parent))root={id:parent.id,kind:8,author:parent.pubkey,relayHint:target.relayHint};
 else if(validPoll(parent))root={id:parent.id,kind:1068,author:parent.pubkey,relayHint:target.relayHint};
 else if(parent.kind===7&&validReaction(parent))root={id:parent.id,kind:7,author:parent.pubkey,relayHint:target.relayHint};
 else if(parent.kind===1){
  const inherited=nip10Root(parent),hasRefs=parent.tags.some(t=>t[0]==='e'&&t[3]!=='mention');
  if(inherited){
   const declared=parent.tags.filter(t=>t[0]==='e'&&t[1]===inherited.id),authors=declared.map(t=>t[4]).filter(v=>v!==undefined);
   if(authors.some(a=>!isEventId(a))||new Set(authors).size>1)throw Error('返信スレッドの起点著者が曖昧です。');
   if(!lookup)throw Error('返信スレッドの起点を確認できませんでした。');
   const event=await lookup({id:inherited.id,expectedKind:1,expectedAuthor:inherited.author,relayHint:inherited.hint},signal);signal.throwIfAborted();
   if(event.id!==inherited.id||event.kind!==1||inherited.author&&event.pubkey!==inherited.author||!nip10IsRoot(event)||isExpired(event)||!await verifiedEvent(event))throw Error('返信スレッドの起点が一致しません。');
   root={id:event.id,kind:1,author:event.pubkey,relayHint:eventSource(event)??inherited.hint};
  }else if(!nip10ReplyTarget(parent)&&!hasRefs){root={id:parent.id,kind:1,author:parent.pubkey,relayHint:target.relayHint};}
 }else throw Error('この種類の投稿には返信できません。');
 signal.throwIfAborted();
 if(!root||!isEventId(root.author))throw Error('返信スレッドの起点を安全に特定できませんでした。');
 const ref={id:parent.id,expectedKind:parent.kind as 1|7|8|1068|1111|30023|30030|30078,expectedAuthor:parent.pubkey,threadRoot:root};
 if(!referenceMatches(ref,parent))throw Error('返信先と起点が一致しません。');
 const mentions=mentionReferences({kind:1111,content:draft,tags:[]}).filter(r=>r.pubkey!==parent.pubkey).map(r=>['p',r.pubkey,...(r.relayHint?[r.relayHint]:[])]);
 return {kind:1111 as const,content:draft,tags:[root.coordinate?['A',coordinateKey(root.coordinate),safeRelayHint(root.relayHint)??'']:['E',root.id,safeRelayHint(root.relayHint)??'',root.author],['K',String(root.kind)],['P',root.author],...(addressTarget(parent)?[['a',coordinateKey(targetCoordinate(parent)!),safeRelayHint(target.relayHint)??'']]:[]),['e',parent.id,safeRelayHint(target.relayHint)??'',parent.pubkey],['k',String(parent.kind)],['p',parent.pubkey],...mentions]};
}
