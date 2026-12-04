import type {Note} from '../timeline/store';
import {npub} from '../account/nip07';
import {encodeEventLink} from '../post/eventLink';
export type CopyChoice='author'|'event'|'json';
export type MoveChoice='author'|'event';
/** Input is the retained original event; display/evidence data lives outside it. No lookup. */
export function swipeCopyValue(event:Note,choice:CopyChoice){
 if(choice==='author')return npub(event.pubkey);
 if(choice==='event')return encodeEventLink(event);
 return JSON.stringify(event,null,2);
}
