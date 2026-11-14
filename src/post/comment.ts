import {validArticle,matchesAddress} from '../article/data';
import {repostEvidence} from './repostEvidence';
import {validCommentScope} from './commentDisplay';
import type {Note} from '../timeline/store';
import {isEventId,nip10ReplyTarget,nip10Root,nip10IsRoot} from './nip10';
import {safeRelayHint} from '../nostr/relayHint';
import type {EventReference} from './reply';
export interface CommentScope {id:string;kind:1;author:string;relayHint?:string}
export interface CommentThread {root:CommentScope;parent:EventReference & {expectedKind:1|1111;expectedAuthor:string}}
/** This client supports only unambiguous event scopes rooted in kind 1.
 * Extra p tags are mentions; e[3] disambiguates the parent author from them. */
export function commentThread(event:{kind:number;tags:unknown;id?:string}):CommentThread|undefined{
 if(event.kind!==1111||!Array.isArray(event.tags)||event.tags.some(t=>!Array.isArray(t)||!t.every((v:unknown)=>typeof v==='string')))return;
 const tags=event.tags as string[][];
 if(tags.some(t=>['A','I','a','i'].includes(t[0])))return;
 const one=(name:string)=>{const rows=tags.filter(t=>t[0]===name);return rows.length===1?rows[0]:undefined;};
 const E=one('E'),K=one('K'),P=one('P'),e=one('e'),k=one('k'),ps=tags.filter(t=>t[0]==='p');
 if(!E||!K||!P||!e||!k||K[1]!=='1'||!['1','1111'].includes(k[1])||!isEventId(E[1])||!isEventId(e[1])||!isEventId(P[1])||E[1]===event.id||e[1]===event.id)return;
 if(E[3]!==undefined&&(!isEventId(E[3])||E[3]!==P[1]))return;
 if(!ps.length||ps.some(t=>!isEventId(t[1])))return;
 const keys=new Set(ps.map(t=>t[1]));if(keys.size!==ps.length)return;
 const author=e[3]??(keys.size===1?[...keys][0]:undefined);
 if(!isEventId(author)||!keys.has(author))return;
 if(k[1]==='1111'&&e[1]===E[1]||e[1]===E[1]&&author!==P[1])return;
 const root:CommentScope={id:E[1],kind:1,author:P[1],...(safeRelayHint(E[2])?{relayHint:safeRelayHint(E[2])}:{})};
 return {root,parent:{id:e[1],expectedKind:Number(k[1]) as 1|1111,expectedAuthor:author,threadRoot:root,...(safeRelayHint(e[2])?{relayHint:safeRelayHint(e[2])}:{})}};
}
/** No network work: compare only available, previously validated parent/root data. */
export function referenceMatches(ref:EventReference,event:Note):boolean{
 if((!ref.address&&event.id!==ref.id)||event.kind!==(ref.expectedKind??1)||ref.expectedAuthor&&event.pubkey!==ref.expectedAuthor)return false;
 if(event.kind===30023)return ref.purpose==='article'&&!ref.threadRoot&&validArticle(event)&&(!ref.address||matchesAddress(event,ref.address));
 if(event.kind===1111&&ref.purpose==='display'&&!ref.threadRoot)return displayableComment(event);
 if(event.kind===1111){const thread=commentThread(event);if(!thread)return false;if(ref.threadRoot&&(thread.root.id!==ref.threadRoot.id||thread.root.author!==ref.threadRoot.author))return false;}
 if(ref.threadRoot&&event.kind===1){
  if(event.id===ref.threadRoot.id)return event.pubkey===ref.threadRoot.author&&nip10IsRoot(event);
  const root=nip10Root(event);
  const authors=root?event.tags.filter(t=>t[0]==='e'&&t[1]===root.id).map(t=>t[4]).filter(v=>v!==undefined):[];
  if(authors.some(a=>!isEventId(a))||new Set(authors).size>1)return false;
  // A known parent must actually be part of the declared kind:1 thread.
  if(!nip10ReplyTarget(event)||!root||root.id!==ref.threadRoot.id||root.author&&root.author!==ref.threadRoot.author)return false;
 }
 return true;
}
export function supportedComment(event:Note,known?:(id:string)=>Note|undefined):boolean{
 const t=commentThread(event);if(!t)return false;
 const root=known?.(t.root.id),parent=known?.(t.parent.id);
 return (!root||root.kind===1&&root.pubkey===t.root.author&&nip10IsRoot(root))&&(!parent||referenceMatches(t.parent,parent));
}
/** Structural scope guard, in addition to each transport/storage signature boundary. */
export const supportedPost=(event:Note,known?:(id:string)=>Note|undefined)=>event.kind===1||event.kind===6||event.kind===1111&&supportedComment(event,known)||event.kind===16&&!!repostEvidence(event)&&(repostEvidence(event)!.kind===30023?validArticle(repostEvidence(event)!):supportedComment(repostEvidence(event)!,known));

/** Quoted/referenced display does not imply reply-thread eligibility. */
export const displayableComment=(event:Note)=>supportedComment(event)||validCommentScope(event);
