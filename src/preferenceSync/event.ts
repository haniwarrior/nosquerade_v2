import {isExpired} from 'rx-nostr';
import type {Note} from '../timeline/store';
import {verifiedEvent} from '../nostr/validation';

export const PREFERENCE_ID='nosquerade_preference';
export function preferenceAddress(event:Note){
 if(!Array.isArray(event.tags))return false;
 const identifiers=event.tags.filter(t=>Array.isArray(t)&&t[0]==='d');
 return event.kind===30078&&identifiers.length===1&&identifiers[0].length===2&&identifiers[0][1]===PREFERENCE_ID;
}
export async function validPreference(event:Note,owner:string){
 return event.pubkey===owner&&await verifiedEvent(event)&&!isExpired(event)&&event.tags.length<=4096&&preferenceAddress(event);
}
