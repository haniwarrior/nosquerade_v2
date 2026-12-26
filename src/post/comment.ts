import {validAward} from '../user/award';
import {addressTarget,targetAddress,targetKind} from '../post/addressTarget';
import {coordinateKey,type Coordinate} from './coordinate';

import {coordinateOf,coordinateMatches,type DisplayReference} from './coordinate';
import {validPoll} from '../poll/data';
import {mediaPostKind,validMediaPost} from './imeta';
import {validReaction} from './reactionEvent';
import {validArticle,matchesAddress} from '../article/data';
import {repostEvidence} from './repostEvidence';
import {validCommentScope} from './commentDisplay';
import type {Note} from '../timeline/store';
import {isEventId,nip10ReplyTarget,nip10Root,nip10IsRoot} from './nip10';
import {safeRelayHint} from '../nostr/relayHint';
import type {EventReference} from './reply';
export interface CommentScope {id:string;kind:1|7|8|1068|30030|30078;coordinate?:Coordinate;author:string;relayHint?:string}
export interface CommentThread {root:CommentScope;parent:EventReference & {expectedKind:1|7|8|1068|1111|30030|30078;expectedAuthor:string}}
/** This client supports unambiguous event scopes and the sfx-song address namespace.
 * Extra p tags are mentions; e[3] disambiguates the parent author from them. */
export function commentThread(event:{kind:number;tags:unknown;id?:string}):CommentThread|undefined{
 if(event.kind!==1111||!Array.isArray(event.tags)||event.tags.some(t=>!Array.isArray(t)||!t.every((v:unknown)=>typeof v==='string')))return;
 const tags=event.tags as string[][];
 if(tags.some(t=>t[0]==='A'))return addressCommentThread(event.id,tags);
 if(tags.some(t=>['A','I','a','i'].includes(t[0])))return;
 const one=(name:string)=>{const rows=tags.filter(t=>t[0]===name);return rows.length===1?rows[0]:undefined;};
 const E=one('E'),K=one('K'),P=one('P'),e=one('e'),k=one('k'),ps=tags.filter(t=>t[0]==='p');
 if(!E||!K||!P||!e||!k||!['1','7','8','1068'].includes(K[1])||![K[1],'1111'].includes(k[1])||!isEventId(E[1])||!isEventId(e[1])||!isEventId(P[1])||E[1]===event.id||e[1]===event.id)return;
 if(E[3]!==undefined&&(!isEventId(E[3])||E[3]!==P[1]))return;
 if(!ps.length||ps.some(t=>!isEventId(t[1])))return;
 const keys=new Set(ps.map(t=>t[1]));if(keys.size!==ps.length)return;
 const author=e[3]??(keys.size===1?[...keys][0]:undefined);
 if(!isEventId(author)||!keys.has(author))return;
 if(K[1]!=='1'&&k[1]===K[1]&&e[1]!==E[1])return;
 if(k[1]==='1111'&&e[1]===E[1]||e[1]===E[1]&&author!==P[1])return;
 const root:CommentScope={id:E[1],kind:Number(K[1]) as 1|7|8|1068,author:P[1],...(safeRelayHint(E[2])?{relayHint:safeRelayHint(E[2])}:{})};
 return {root,parent:{id:e[1],expectedKind:Number(k[1]) as 1|7|8|1068|1111,expectedAuthor:author,threadRoot:root,...(safeRelayHint(e[2])?{relayHint:safeRelayHint(e[2])}:{})}};
}
function addressCommentThread(id:string|undefined,tags:string[][]):CommentThread|undefined{
 const one=(name:string)=>{const rows=tags.filter(t=>t[0]===name);return rows.length===1?rows[0]:undefined;};
 const A=one('A'),K=one('K'),P=one('P'),e=one('e'),k=one('k'),a=one('a'),ps=tags.filter(t=>t[0]==='p'),root=A&&targetAddress(A[1]);
 if(!root||A!.length>3||tags.some(t=>['E','I','i'].includes(t[0]))||!K||K.length!==2||K[1]!==String(root.kind)||!P||P.length>3||P[1]!==root.pubkey||e&&(e.length>4||!isEventId(e[1])||e[1]===id)||tags.filter(t=>t[0]==='e').length>1||!k||k.length!==2||![String(root.kind),'1111'].includes(k[1])||!ps.length||ps.some(t=>!isEventId(t[1]))||new Set(ps.map(t=>t[1])).size!==ps.length)return;
 const author=e?.[3]??(k[1]===String(root.kind)?root.pubkey:ps.length===1?ps[0][1]:undefined);if(!isEventId(author)||!ps.some(t=>t[1]===author))return;
 if(k[1]===String(root.kind)){if(!a||a.length>3||a[1]!==coordinateKey(root)||author!==root.pubkey||tags.filter(t=>t[0]==='a').length!==1)return;}else if(!e||tags.some(t=>t[0]==='a'))return;
 const scope:CommentScope={id:coordinateKey(root),coordinate:root,kind:root.kind as 30030|30078,author:root.pubkey,relayHint:safeRelayHint(A![2])};
 return {root:scope,parent:{id:e?.[1]??coordinateKey(root),expectedKind:Number(k[1]) as 30030|30078|1111,expectedAuthor:author,...(!e?{coordinate:root,purpose:'reference' as const}:{threadRoot:scope}),relayHint:safeRelayHint(e?.[2]??a?.[2])}};
}
/** No network work: compare only available, previously validated parent/root data. */
export function referenceMatches(ref:DisplayReference,event:Note):boolean{
 if(ref.expectedCoordinate&&!coordinateMatches(ref.expectedCoordinate,event))return false;
 const a=coordinateOf(ref);if(a)return coordinateMatches(a,event)&&(ref.expectedKind===undefined||event.kind===ref.expectedKind)&&(!ref.expectedAuthor||event.pubkey===ref.expectedAuthor);
 if(ref.purpose==='page'||ref.purpose==='reference')return event.id===ref.id&&(ref.expectedKind===undefined||event.kind===ref.expectedKind)&&(!ref.expectedAuthor||event.pubkey===ref.expectedAuthor);
 if((!ref.address&&event.id!==ref.id)||event.kind!==(ref.expectedKind??1)||ref.expectedAuthor&&event.pubkey!==ref.expectedAuthor)return false;
 if(targetKind(event.kind))return addressTarget(event)&&(!ref.threadRoot||ref.threadRoot.kind===event.kind&&!!ref.threadRoot.coordinate&&coordinateMatches(ref.threadRoot.coordinate,event));
 if(event.kind===8)return validAward(event)&&(!ref.threadRoot||ref.threadRoot.kind===8&&event.id===ref.threadRoot.id&&event.pubkey===ref.threadRoot.author);
 if(event.kind===1068)return validPoll(event)&&(!ref.threadRoot||ref.threadRoot.kind===1068&&event.id===ref.threadRoot.id&&event.pubkey===ref.threadRoot.author);
 if(event.kind===7)return validReaction(event)&&(!ref.threadRoot||ref.threadRoot.kind===7&&event.id===ref.threadRoot.id&&event.pubkey===ref.threadRoot.author);
 if(mediaPostKind(event.kind))return ref.purpose==='media'&&!ref.threadRoot&&validMediaPost(event);
 if(event.kind===30023)return ref.purpose==='article'&&!ref.threadRoot&&validArticle(event)&&(!ref.address||matchesAddress(event,ref.address));
 if(event.kind===1111&&ref.purpose==='display'&&!ref.threadRoot)return displayableComment(event);
 if(event.kind===1111){const thread=commentThread(event);if(!thread)return false;if(ref.threadRoot&&(thread.root.id!==ref.threadRoot.id||thread.root.author!==ref.threadRoot.author||thread.root.kind!==ref.threadRoot.kind))return false;}
 if(ref.threadRoot&&event.kind===1){
  if(ref.threadRoot.kind!==1)return false;
  if(event.id===ref.threadRoot.id)return event.pubkey===ref.threadRoot.author&&nip10IsRoot(event);
  const root=nip10Root(event);
  const authors=root?event.tags.filter(t=>t[0]==='e'&&t[1]===root.id).map(t=>t[4]).filter(v=>v!==undefined):[];
  if(authors.some(a=>!isEventId(a))||new Set(authors).size>1)return false;
  // A known parent must actually be part of the declared kind:1 thread.
  if(!nip10ReplyTarget(event)||!root||root.id!==ref.threadRoot.id||root.author&&root.author!==ref.threadRoot.author)return false;
 }
 return true;
}
export function replyableComment(event:Note,known?:(id:string)=>Note|undefined):boolean{
 const t=commentThread(event);if(!t)return false;
 const root=known?.(t.root.id),parent=known?.(t.parent.id);
 return (!root||root.kind===t.root.kind&&root.pubkey===t.root.author&&(root.kind===7?validReaction(root):root.kind===8?validAward(root):root.kind===1068?validPoll(root):targetKind(root.kind)?addressTarget(root)&&!!t.root.coordinate&&coordinateMatches(t.root.coordinate,root):nip10IsRoot(root)))&&(!parent||referenceMatches(t.parent,parent));
}
/** Feed/detail admission: existing event roots plus the validated sfx-song namespace. */
export const supportedComment=replyableComment;
/** Existing Repost/Zap scope is deliberately narrower than feed display. */
export const kind1RootComment=(event:Note,known?:(id:string)=>Note|undefined)=>commentThread(event)?.root.kind===1&&replyableComment(event,known);
/** Structural scope guard, in addition to each transport/storage signature boundary. */
export const supportedPost=(event:Note,known?:(id:string)=>Note|undefined)=>event.kind===1||event.kind===6||event.kind===1068||event.kind===1111&&supportedComment(event,known)||event.kind===16&&!!repostEvidence(event)&&(validAward(repostEvidence(event)!)||validPoll(repostEvidence(event)!)||validMediaPost(repostEvidence(event)!)||addressTarget(repostEvidence(event)!)?true:repostEvidence(event)!.kind===30023?validArticle(repostEvidence(event)!):repostEvidence(event)!.kind===7?validReaction(repostEvidence(event)!):actionableComment(repostEvidence(event)!));

/** Quoted/referenced display does not imply reply-thread eligibility. */
export const displayableComment=(event:Note)=>replyableComment(event)||validCommentScope(event,true);
/** Self-target operations never require the root event to be fetched. Crypto is checked by callers. */
export const actionableComment=displayableComment;
