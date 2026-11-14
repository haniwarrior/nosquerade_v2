import {validArticle,type ArticleMode} from '../article/data';
import {repostEvidence} from '../post/repostEvidence';
import {supportedComment} from '../post/comment';
import {eventSource} from '../nostr/eventSource';
import {isExpired} from 'rx-nostr';
import type {Note} from '../timeline/store';
import {repostTarget} from '../post/repost';
import type {Lookup} from '../nostr/repository';
import {verifiedEvent} from '../nostr/validation';
/** Reuses the bounded repository; never targets the wrapper or starts subscriptions itself. */
export async function resolveComposeTarget(event:Note,lookup:Lookup,signal:AbortSignal,allowComment=false){
 signal.throwIfAborted();const reference=repostTarget(event);
 const target=(event.kind===1||allowComment&&event.kind===1111&&supportedComment(event))?event:reference?repostEvidence(event)??await lookup(reference,signal):undefined;
 signal.throwIfAborted();
 if(!target||(target.kind!==1&&!(allowComment&&target.kind===1111&&supportedComment(target)))||reference&&target.id!==reference.id||isExpired(target)||!await verifiedEvent(target))throw Error('対象の元投稿を確認できませんでした。');
 signal.throwIfAborted();return {event:target,relayHint:eventSource(target)??reference?.relayHint};
}

/** Repost-specific permission; Quote and Reaction keep their existing kind:1 scope. */
export async function resolveRepostTarget(event:Note,lookup:Lookup,signal:AbortSignal,mode?:ArticleMode):Promise<{event:Note;relayHint?:string;articleMode?:ArticleMode}>{
 const reference=repostTarget(event),article=event.kind===30023?event:repostEvidence(event);
 if(article?.kind===30023){signal.throwIfAborted();if(!validArticle(article)||!await verifiedEvent(article))throw Error('記事を検証できませんでした。');signal.throwIfAborted();return {event:article,relayHint:eventSource(article)??reference?.relayHint,articleMode:mode??reference?.articleMode??'latest'};}
 return resolveComposeTarget(event,lookup,signal,true);
}
