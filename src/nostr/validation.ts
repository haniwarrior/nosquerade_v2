import {validAward} from '../user/award';
import {addressTarget} from '../post/addressTarget';
import {validPoll} from '../poll/data';
import {validMediaPost} from '../post/mediaPost';
import {validReaction} from '../post/reactionEvent';
import {validArticle} from '../article/data';
import {displayableComment} from '../post/comment';
import {isExpired} from 'rx-nostr';
import {verifier,getEventHash} from '@rx-nostr/crypto';
import type {Note} from '../timeline/store';
import {MAX_EVENT_BYTES} from './config';
/** Shared transport/embedded-event trust boundary. */
export async function verifiedEvent(value:unknown):Promise<boolean>{
  try{
    const e=value as Note;
    if(!e||typeof e!=='object'||!Number.isSafeInteger(e.kind)||typeof e.content!=='string'||!Array.isArray(e.tags)||!e.tags.every(t=>Array.isArray(t)&&t.every(v=>typeof v==='string')))return false;
    if(!/^[0-9a-f]{64}$/.test(e.id)||!/^[0-9a-f]{64}$/.test(e.pubkey)||!/^[0-9a-f]{128}$/.test(e.sig)||e.kind<0)return false;
    if(!Number.isSafeInteger(e.created_at)||e.created_at<0||e.created_at>Math.floor(Date.now()/1000)+600)return false;
    if(new TextEncoder().encode(JSON.stringify(e)).length>(e.kind===3?512*1024:MAX_EVENT_BYTES))return false;
    return getEventHash(e)===e.id&&await verifier(e);
  }catch{return false;}
}
export async function embeddedNote(id:string,json:string,kind:1|7|8|20|21|22|1068|1111|30023|30030|30078=1):Promise<Note|undefined>{
  try{
    if(new TextEncoder().encode(json).length>MAX_EVENT_BYTES)return;
    const event=JSON.parse(json) as Note;
    if(event?.kind===kind&&(kind===1||addressTarget(event)||validAward(event)||validPoll(event)||validMediaPost(event)||kind===7&&validReaction(event)||kind===30023&&validArticle(event)||kind===1111&&displayableComment(event))&&event.id===id&&await verifiedEvent(event)&&!isExpired(event))return event;
  }catch{/* Invalid content falls back to the ID-limited lookup. */}
}
