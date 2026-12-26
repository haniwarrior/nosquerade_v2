import {validAward} from '../user/award';
import {addressTarget} from '../post/addressTarget';
import {validPoll} from '../poll/data';
import {validReaction} from '../post/reactionEvent';
import {validArticle,type ArticleMode} from '../article/data';
import {repostEvidence} from '../post/repostEvidence';
import {replyableComment,actionableComment} from '../post/comment';
import {eventSource} from '../nostr/eventSource';
import {isExpired} from 'rx-nostr';
import type {Note} from '../timeline/store';
import {repostableTarget} from '../post/repost';
import {repostTarget} from '../post/repost';
import type {Lookup} from '../nostr/repository';
import {verifiedEvent} from '../nostr/validation';
/** Reuses the bounded repository; never targets the wrapper or starts subscriptions itself. */
export async function resolveComposeTarget(event:Note,lookup:Lookup,signal:AbortSignal,allowComment:boolean|'self'=false){
 signal.throwIfAborted();const reference=repostTarget(event);
 const target=(event.kind===1||addressTarget(event)||validAward(event)||validPoll(event)||event.kind===7&&validReaction(event)||allowComment&&event.kind===1111&&(allowComment==='self'?actionableComment(event):replyableComment(event)))?event:reference?repostEvidence(event)??await lookup(reference.expectedKind===1111&&allowComment==='self'?{...reference,purpose:'display'}:reference,signal):undefined;
 signal.throwIfAborted();
 if(!target||(target.kind!==1&&!addressTarget(target)&&!validAward(target)&&!validPoll(target)&&!(target.kind===7&&validReaction(target))&&!(allowComment&&target.kind===1111&&(allowComment==='self'?actionableComment(target):replyableComment(target))))||reference&&target.id!==reference.id||isExpired(target)||!await verifiedEvent(target))throw Error('対象の元投稿を確認できませんでした。');
 signal.throwIfAborted();return {event:target,relayHint:eventSource(target)??reference?.relayHint};
}

/** Repost-specific article permission; Quote/Reaction share self-target resolution for kind:1/7/1111. */
export async function resolveRepostTarget(event:Note,lookup:Lookup,signal:AbortSignal,mode?:ArticleMode):Promise<{event:Note;relayHint?:string;articleMode?:ArticleMode}>{
 const reference=repostTarget(event),article=event.kind===30023||addressTarget(event)?event:repostEvidence(event);
 if(article&&(article.kind===30023||addressTarget(article))){signal.throwIfAborted();if(!(validArticle(article)||addressTarget(article))||isExpired(article)||!await verifiedEvent(article))throw Error('リポスト対象を検証できませんでした。');signal.throwIfAborted();return {event:article,relayHint:eventSource(article)??reference?.relayHint,articleMode:mode??reference?.articleMode??'latest'};}
 const target=await resolveComposeTarget(event,lookup,signal,'self');
 if(!repostableTarget(target.event))throw Error('この投稿形式はリポストに対応していません。');
 return target;
}
