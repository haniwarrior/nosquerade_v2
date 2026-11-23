import {decodeEventLink} from './eventLink';
import {isEventId,type EventReference} from './reply';
import {safeRelayHint} from '../nostr/relayHint';
/** Quote keeps its established kind allowlist; NIP-19 decoding is shared with pages. */
function decodeLink(token:string,strict=true):EventReference|undefined{const link=decodeEventLink(token);if(!link||strict&&link.kindHint!==undefined&&![1,7,1068,1111].includes(link.kindHint))return;return {id:link.id,...(link.relayHints[0]?{relayHint:link.relayHints[0]}:{}),...(link.expectedAuthor?{expectedAuthor:link.expectedAuthor}:{}),...(link.kindHint!==undefined?{expectedKind:link.kindHint as EventReference['expectedKind']}:{})};}
export function decodeQuoteLink(token:string,_reference=false){return decodeLink(token);}
type QuoteEvent={id?:string;kind:number;tags:unknown;content:string};
const linkPattern=()=>/(?<![\w/:])nostr:(?:note1|nevent1)[a-zA-Z0-9]+(?![\w])/gi;
/** Match references without guessing a single target. Presence of any q tag blocks fallback. */
function quoteReferences(event:QuoteEvent):EventReference[]{
  if(event.kind!==1||!Array.isArray(event.tags))return [];
  const hasQ=event.tags.some(t=>Array.isArray(t)&&t[0]==='q');
  const links=Array.from(event.content.matchAll(linkPattern()),m=>decodeLink(m[0],false)).filter((r):r is EventReference=>!!r);
  const linkedIds=new Set(links.filter(r=>r.expectedKind===undefined||[1,7,1068,1111].includes(r.expectedKind)).map(r=>r.id));
  const candidates:EventReference[]=[];
  for(const t of event.tags){
    if(!Array.isArray(t)||!isEventId(t[1])||t[1]===event.id)continue;
    if(hasQ){
      if(t[0]!=='q'||t.length<2||t.length>4||(t[2]!==undefined&&typeof t[2]!=='string')||(t[3]!==undefined&&!isEventId(t[3])))continue;
    }else if(t[0]!=='e'||t[3]!=='mention'||typeof t[2]!=='string'||!t.every(v=>typeof v==='string')||!linkedIds.has(t[1]))continue;
    const relayHint=safeRelayHint(t[2]);
    candidates.push({id:t[1],...(relayHint?{relayHint}:{}),...(hasQ&&t[3]?{expectedAuthor:t[3]}:{})});
  }
  const references:EventReference[]=[];
  for(const id of new Set(candidates.map(r=>r.id))){
    const tags=candidates.filter(r=>r.id===id),matched=links.filter(r=>r.id===id),all=[...tags,...matched];
    const authors=new Set(all.map(r=>r.expectedAuthor).filter(Boolean)),kinds=new Set(all.map(r=>r.expectedKind).filter(k=>k!==undefined));
    if(authors.size>1||kinds.size>1||[...kinds].some(k=>![1,7,1068,1111].includes(k))){if(hasQ)return [];continue;}
    const relayHint=all.find(r=>r.relayHint)?.relayHint,expectedAuthor=[...authors][0],expectedKind=[...kinds][0];
    references.push({id,...(relayHint?{relayHint}:{}),...(expectedAuthor?{expectedAuthor}:{}),...(expectedKind!==undefined?{expectedKind}:{})});
  }
  return references;
}
/** Remove only matched quote URIs; delete only lines made empty by that removal. */
function withoutQuoteLinks(content:string,ids:Set<string>,cleanTrailingLines=false):string{
  const lines=content.match(/[^\r\n]*(?:\r\n|\n|\r|$)/g)??[];
  const kept:string[]=[];
  const removedTail=cleanTrailingLines&&Array.from(content.matchAll(linkPattern())).some(m=>ids.has(decodeQuoteLink(m[0])?.id??'')&&!content.slice(m.index+m[0].length).trim());
  for(const line of lines){
    if(!line)continue;
    let removed=false;
    const cleaned=line.replace(linkPattern(),token=>{
      const ref=decodeQuoteLink(token);
      if(!ref||!ids.has(ref.id))return token;
      removed=true;return '';
    });
    if(removed&&!cleaned.trim()){
      // Removing a final link-only line also removes its preceding separator.
      if(!/[\r\n]$/.test(line)&&kept.length)kept[kept.length-1]=kept[kept.length-1].replace(/(?:\r\n|\n|\r)$/,'');
      continue;
    }
    kept.push(cleaned);
  }
  const result=kept.join('');
  // Preview-only cleanup: no change to ordinary cards or unmodified text.
  return removedTail?result.replace(/(?:\r\n|\n|\r)[\s]*$/,''):result;
}
/** Shared by the outer post and non-recursive inner preview. Never fetches events. */
export function quoteDisplayContent(event:QuoteEvent):string{
  return withoutQuoteLinks(event.content,new Set(quoteReferences(event).map(r=>r.id)),true);
}
export function quotePresentation(event:QuoteEvent):{target?:EventReference;content:string}{
  const references=quoteReferences(event),ids=new Set(references.map(r=>r.id));
  const content=withoutQuoteLinks(event.content,ids);
  // Unsupported address quotes and multiple event IDs never select an arbitrary card.
  if(ids.size!==1||Array.isArray(event.tags)&&event.tags.some(t=>Array.isArray(t)&&t[0]==='q'&&typeof t[1]==='string'&&t[1].includes(':')))return {content};
  const id=references[0].id;
  const relayHint=references.map(r=>r.relayHint).find(Boolean)??Array.from(event.content.matchAll(linkPattern()),m=>decodeQuoteLink(m[0])).find(r=>r?.id===id&&r.relayHint)?.relayHint;
  return {target:{...references[0],...(relayHint?{relayHint}:{})},content};
}

/** IDs already classified as quote links, including ambiguous multiple q tags. */
export function quoteReferenceIds(event:QuoteEvent){
 const ids=new Set(quoteReferences(event).map(r=>r.id));
 // Conflicting q metadata must remain text, never turn into a new Reference target.
 if(event.kind===1&&Array.isArray(event.tags))for(const t of event.tags)if(Array.isArray(t)&&t[0]==='q'&&isEventId(t[1]))ids.add(t[1]);
 return ids;
}
