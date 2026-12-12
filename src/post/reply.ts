import type {Coordinate} from './coordinate';
import type {ArticleAddress,ArticleMode} from '../article/data';
import {nip10ReplyTarget} from './nip10';
import {commentThread,type CommentScope} from './comment';
export {isEventId} from './nip10';
export interface EventReference {id:string;relayHint?:string;relayHints?:readonly string[];embeddedEvent?:string;expectedAuthor?:string;expectedKind?:number;expectedCoordinate?:Coordinate;coordinate?:Coordinate;address?:ArticleAddress;articleMode?:ArticleMode;purpose?:'display'|'article'|'media'|'page'|'reference';lowPriority?:boolean;threadRoot?:CommentScope}
/** NIP-10 and NIP-22 deliberately have separate parsers. */
export function replyTarget(event:{kind:number;tags:unknown;content?:string}):EventReference|undefined{
 return event.kind===1111?commentThread(event)?.parent:nip10ReplyTarget(event);
}
