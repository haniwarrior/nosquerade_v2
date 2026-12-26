import {awardPair,validAward} from '../user/award';
import {addressTarget} from '../post/addressTarget';
import {coordinateMatches} from './coordinate';
import {coordinateOf,type DisplayReference} from './coordinate';
import {validPoll} from '../poll/data';
import {validReaction} from './reactionEvent';
import {commentThread,referenceMatches,actionableComment} from './comment';
import type {Note} from '../timeline/store';
import {replyTarget,type EventReference} from './reply';
import {hasMention,mentionTargets} from './mention';
import {quotePresentation} from './quote';
import {repostTarget} from './repost';
import {validKey} from '../account/preferences';
import {reactionTarget,type KnownEvent} from './reaction';
export interface PostDisplayState {header:'standard'|'directed'}
function directedReply(note:Note,viewer:string,parent:string,known?:KnownEvent){
  const tags=note.tags.filter(t=>Array.isArray(t)&&t[0]==='e'&&t[1]===parent);
  if(tags.some(t=>!t.every(v=>typeof v==='string')||(t[4]!==undefined&&!validKey(t[4]))))return false;
  const authors=new Set(tags.map(t=>t[4]).filter(validKey));if(authors.size>1)return false;
  const target=known?.(parent);if(target&&(target.id!==parent||target.kind!==1||(authors.size>0&&!authors.has(target.pubkey))))return false;
  return authors.has(viewer)||target?.pubkey===viewer||note.tags.some(t=>Array.isArray(t)&&t[0]==='p'&&t.every(v=>typeof v==='string')&&validKey(t[1])&&t[1]===viewer);
}
/** Classification is independent of React and CSS values, and does no fetching. */
export function postPresentation(note:Note,viewer?:string,reference?:Note,known?:KnownEvent,targets?:{quote?:DisplayReference;repost?:EventReference}){
  if(note.kind===8)return {
    state:{header:validKey(viewer)&&awardPair(note,viewer)?'directed':'standard'} satisfies PostDisplayState,
    reply:undefined,mention:false
  };
  const reply=replyTarget(note),mention=hasMention(note);
  let directed=false;
  if(validKey(viewer)){
    if(note.kind===7)directed=!!reactionTarget(note,viewer,known);
    else if(note.kind===1111){
      const thread=commentThread(note),parent=thread&&known?.(thread.parent.id);
      directed=mentionTargets(note).has(viewer)||!!thread&&thread.parent.expectedAuthor===viewer&&(!parent||referenceMatches(thread.parent,parent));
    }else if(note.kind===1){
      directed=mentionTargets(note).has(viewer)||!!reply&&directedReply(note,viewer,reply.id,known);
      const quote=targets?targets.quote:quotePresentation(note).target;
      const a=quote&&coordinateOf(quote),source=a?(reference&&coordinateMatches(a,reference)?reference:undefined):quote?.id&&(reference?.id===quote.id?reference:known?.(quote.id));
      directed ||=!!source&&(a?coordinateMatches(a,source):source.id===quote!.id)&&(source.kind===1||addressTarget(source)||validAward(source)||validPoll(source)||source.kind===7&&validReaction(source)||source.kind===1111&&actionableComment(source))&&source.pubkey===viewer;
    }else if(note.kind===6||note.kind===16){
      const target=targets?targets.repost:repostTarget(note);const source=target&&(reference?.id===target.id?reference:known?.(target.id));
      directed=!!source&&source.id===target!.id&&(source.kind===1||addressTarget(source)||validAward(source)||validPoll(source)||source.kind===1111||source.kind===7&&validReaction(source)||source.kind===1111&&actionableComment(source))&&source.pubkey===viewer;
    }
  }
  return {state:{header:directed?'directed':'standard'} satisfies PostDisplayState,reply,mention};
}
