import {validAward} from '../user/award';
import {addressTarget} from '../post/addressTarget';
import type {Note} from '../timeline/store';
import {eventDisplaySupported} from './data';
import {repostTarget} from '../post/repost';
import {repostEvidence} from '../post/repostEvidence';
import {validPoll} from '../poll/data';
import {validReaction} from '../post/reactionEvent';
import {displayableComment} from '../post/comment';
import {validArticle} from '../article/data';
import {mediaPostKind,validMediaPost} from '../post/mediaPost';
/** Display admission only; signatures and wrapper evidence are checked by the repository. */
export function displayableEvent(event:Note){
 if(!eventDisplaySupported(event))return false;
 return event.kind===8?validAward(event):event.kind===30030?addressTarget(event):event.kind===6?!!repostTarget(event):event.kind===16?!!repostEvidence(event):event.kind===7?validReaction(event):event.kind===1111?displayableComment(event):event.kind===1068?validPoll(event):event.kind===30023?validArticle(event):mediaPostKind(event.kind)?validMediaPost(event):true;
}

// Only trust-boundary validation may mark an unsupported original for card rendering.
const unsupported=new WeakSet<Note>();
export const markUnsupportedEvent=(event:Note)=>{unsupported.add(event);return event;};
export const isUnsupportedEvent=(event:Note)=>unsupported.has(event)&&!eventDisplaySupported(event);
