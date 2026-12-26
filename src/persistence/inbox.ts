import {validAward} from '../user/award';
import {addressTarget,targetAddressKey} from '../post/addressTarget';
import type {Note} from '../timeline/store';
import {directOwn,ownMention,replyRelation,INBOX_COUNT,INBOX_CACHE_BYTES,INBOX_PARENT_COUNT,type Known} from '../replyFilter/data';
import {supportedPost} from '../post/comment';
import {validReaction} from '../post/reactionEvent';
import {verifiedEvent} from '../nostr/validation';
import {isExpired} from 'rx-nostr';
export interface InboxCache {notes:Note[];parents:Note[]}
const bytes=(v:unknown)=>new TextEncoder().encode(JSON.stringify(v)).length;
/** A separate, bounded payload in the existing account record; never takes home slots. */
export function packInbox(owner:string,events:readonly Note[],known:Known):InboxCache{
 const result:InboxCache={notes:[],parents:[]},ids=new Set<string>(),proofs=new Set<string>();let size=bytes(result);
 for(const note of [...events].sort((a,b)=>b.created_at-a.created_at||a.id.localeCompare(b.id))){
  if(ids.has(note.id)||result.notes.length>=INBOX_COUNT||![1,1111].includes(note.kind)||isExpired(note)||!supportedPost(note,known)||!(directOwn(note,owner,known)||ownMention(note,owner)))continue;
  const relation=replyRelation(note,known),parent=relation.status==='verified'&&relation.reference?known(relation.reference.id):undefined,newParent=parent&&!proofs.has(parent.id)?parent:undefined;
  const added=bytes(note)+1+(newParent?bytes(newParent)+1:0);if(size+added>INBOX_CACHE_BYTES||newParent&&proofs.size>=INBOX_PARENT_COUNT)continue;
  size+=added;ids.add(note.id);result.notes.push(note);if(newParent){proofs.add(newParent.id);result.parents.push(newParent);}
 }
 return result;
}
export async function validateInbox(value:unknown,owner:string,signal:AbortSignal):Promise<InboxCache|undefined>{
 try{const raw=value as InboxCache;if(!raw||!Array.isArray(raw.notes)||!Array.isArray(raw.parents)||raw.notes.length>INBOX_COUNT||raw.parents.length>INBOX_PARENT_COUNT||bytes(raw)>INBOX_CACHE_BYTES)return;
 const checked:Note[]=[],parents:Note[]=[];
 for(const [i,event]of [...raw.parents,...raw.notes].entries()){
  if(i&&i%8===0)await new Promise<void>(r=>setTimeout(r,0));signal.throwIfAborted();
  if(!event||isExpired(event)||!await verifiedEvent(event))continue;
  if(i<raw.parents.length){if(event.kind===8?validAward(event):event.kind===7?validReaction(event):(addressTarget(event)||[1,1068,1111].includes(event.kind)&&supportedPost(event)))parents.push(event);}else if([1,1111].includes(event.kind))checked.push(event);
 }
 const known=new Map([...parents,...checked].map(n=>[n.id,n]));for(const n of parents){const a=targetAddressKey(n);if(a)known.set(a,n);}signal.throwIfAborted();return packInbox(owner,checked,id=>known.get(id));
 }catch{return;}
}
