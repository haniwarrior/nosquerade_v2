import type {ArticleAddress,ArticleMode} from '../article/data';
import {nip10ReplyTarget} from './nip10';
import {commentThread,type CommentScope} from './comment';
export {isEventId} from './nip10';
export interface EventReference {id:string;relayHint?:string;embeddedEvent?:string;expectedAuthor?:string;expectedKind?:1|7|20|21|22|1111|30023;address?:ArticleAddress;articleMode?:ArticleMode;purpose?:'display'|'article'|'media';lowPriority?:boolean;threadRoot?:CommentScope}
/** NIP-10 and NIP-22 deliberately have separate parsers. */
export function replyTarget(event:{kind:number;tags:unknown;content?:string}):EventReference|undefined{
 return event.kind===1111?commentThread(event)?.parent:nip10ReplyTarget(event);
}
