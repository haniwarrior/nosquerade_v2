import {parseCoordinate,referenceKey,coordinateOf,type DisplayReference} from './coordinate';
import {decodeEventReference} from './eventLink';
import {isEventId} from './reply';
import {safeRelayHint} from '../nostr/relayHint';
/** Quote classification is independent of display support and send capabilities. */
export const decodeQuoteLink=decodeEventReference;
type QuoteEvent={id?:string;kind:number;tags:unknown;content:string};
const linkPattern=()=>/(?<![\w/:?&=.#%+@-])(?:nostr:(?:note1|nevent1|naddr1)|naddr1)[a-zA-Z0-9]+(?![\w/:?&=#%+@-]|\.[a-z0-9])/gi;
/** Match references without guessing a single target. Presence of any q tag blocks fallback. */
function quoteReferences(event:QuoteEvent):DisplayReference[]{
 if(event.kind!==1||!Array.isArray(event.tags))return [];
 const hasQ=event.tags.some(t=>Array.isArray(t)&&t[0]==='q'),links=Array.from(event.content.matchAll(linkPattern()),m=>decodeEventReference(m[0])).filter((r):r is DisplayReference=>!!r),candidates:DisplayReference[]=[];
 for(const t of event.tags){if(!Array.isArray(t))continue;
  const a=parseCoordinate(t[1]);if(a){if(t[0]!=='q'||!hasQ)continue;if(t.length>4||t[2]!==undefined&&typeof t[2]!=='string'||t[3]!==undefined&&t[3]!==a.pubkey)return [];candidates.push({coordinate:a,expectedAuthor:a.pubkey,expectedKind:a.kind,articleMode:a.kind===30023?'latest':undefined,relayHint:safeRelayHint(t[2])});continue;}
  if(!isEventId(t[1])||t[1]===event.id)continue;
  if(hasQ){if(t[0]!=='q'||t.length>4||t[2]!==undefined&&typeof t[2]!=='string'||t[3]!==undefined&&!isEventId(t[3]))continue;}
  else if(t[0]!=='e'||t[3]!=='mention'||typeof t[2]!=='string'||!t.every(v=>typeof v==='string')||!links.some(r=>r.id===t[1]))continue;
  candidates.push({id:t[1],relayHint:safeRelayHint(t[2]),...(hasQ&&t[3]?{expectedAuthor:t[3]}:{})});
 }
 const result:DisplayReference[]=[];for(const key of new Set(candidates.map(referenceKey))){const all=[...candidates,...links].filter(r=>referenceKey(r)===key),authors=new Set(all.map(r=>r.expectedAuthor).filter(Boolean)),kinds=new Set(all.map(r=>r.expectedKind).filter(k=>k!==undefined));if(authors.size>1||kinds.size>1){if(hasQ)return [];continue;}const merged={...all[0]},hint=all.find(r=>r.relayHint)?.relayHint;if(hint)merged.relayHint=hint;else delete merged.relayHint;if(authors.size)merged.expectedAuthor=[...authors][0];else delete merged.expectedAuthor;if(kinds.size)merged.expectedKind=[...kinds][0];else delete merged.expectedKind;result.push(merged);}return result;
}
/** Remove only matched quote URIs; delete only lines made empty by that removal. */
function withoutQuoteLinks(content:string,ids:Set<string>,cleanTrailingLines=false):string{
  const lines=content.match(/[^\r\n]*(?:\r\n|\n|\r|$)/g)??[];
  const kept:string[]=[];
  const removedTail=cleanTrailingLines&&Array.from(content.matchAll(linkPattern())).some(m=>ids.has(decodeQuoteLink(m[0])?referenceKey(decodeQuoteLink(m[0])!):'')&&!content.slice(m.index+m[0].length).trim());
  for(const line of lines){
    if(!line)continue;
    let removed=false;
    const cleaned=line.replace(linkPattern(),token=>{
      const ref=decodeQuoteLink(token);
      if(!ref||!ids.has(referenceKey(ref)))return token;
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
  const references=quoteReferences(event);return references.length===1?withoutQuoteLinks(event.content,new Set(references.map(referenceKey)),true):event.content;
}

export function quotePresentation(event:QuoteEvent):{target?:DisplayReference;content:string}{
  const references=quoteReferences(event),ids=new Set(references.map(referenceKey));
  const content=withoutQuoteLinks(event.content,ids);
  // Tag-only coordinates do not invent cards; multiple identities never pick an arbitrary Quote.
  if(ids.size!==1||coordinateOf(references[0])&&!Array.from(event.content.matchAll(linkPattern()),m=>decodeEventReference(m[0])).some(r=>r&&referenceKey(r)===referenceKey(references[0])))return {content:event.content};
  const id=referenceKey(references[0]);
  const relayHint=references.map(r=>r.relayHint).find(Boolean)??Array.from(event.content.matchAll(linkPattern()),m=>decodeQuoteLink(m[0])).find(r=>!!r&&referenceKey(r)===id&&r.relayHint)?.relayHint;
  return {target:{...references[0],...(relayHint?{relayHint}:{})},content};
}

/** Only the selected unique Quote owns its body reference; ambiguous q targets remain References. */
export function quoteReferenceIds(event:QuoteEvent){
 const target=quotePresentation(event).target;return new Set(target?[referenceKey(target)]:[]);
}
