import type {Note} from '../timeline/store';
import {isExpired} from 'rx-nostr';
// Evidence follows bounded wrapper lifetimes; never edits the signed event.
const targets=new WeakMap<Note,Note>();
export const repostEvidence=(event:Note)=>{const target=targets.get(event);return target&&!isExpired(target)?target:undefined;};
export const forgetRepost=(event:Note)=>{targets.delete(event);};
export const rememberRepost=(event:Note,target:Note)=>{targets.set(event,target);};
export const retainedBytes=(event:Note)=>new TextEncoder().encode(JSON.stringify(event)).length+(repostEvidence(event)?new TextEncoder().encode(JSON.stringify(repostEvidence(event))).length:0);
