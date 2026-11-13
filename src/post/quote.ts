import {bech32} from '@scure/base';
import {isEventId,type EventReference} from './reply';
import {safeRelayHint} from '../nostr/relayHint';
const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
/** Only note/nevent event IDs; naddr and kinds other than 1 are out of scope. */
export function decodeQuoteLink(token:string,reference=false):EventReference|undefined {
  try{
    const value=token.replace(/^nostr:/i,'');if(value.length>5000)return;
    const decoded=bech32.decode(value as `${string}1${string}`,5000),bytes=bech32.fromWords(decoded.words);
    if(decoded.prefix==='note')return bytes.length===32?{id:hex(bytes)}:undefined;
    if(decoded.prefix!=='nevent')return;
    const fields=new Map<number,Uint8Array[]>();
    for(let pos=0;pos<bytes.length;){
      if(pos+2>bytes.length)return;const type=bytes[pos++],length=bytes[pos++];if(pos+length>bytes.length)return;
      fields.set(type,[...(fields.get(type)??[]),bytes.slice(pos,pos+length)]);pos+=length;
    }
    const ids=fields.get(0),authors=fields.get(2),kinds=fields.get(3);
    if(ids?.length!==1||ids[0].length!==32||authors&&(authors.length!==1||authors[0].length!==32)||kinds&&(kinds.length!==1||kinds[0].length!==4||!(reference?[1,1111]:[1]).includes(new DataView(kinds[0].buffer,kinds[0].byteOffset,4).getUint32(0))))return;
    const relayHint=fields.get(1)?.map(v=>safeRelayHint(new TextDecoder('utf-8',{fatal:true}).decode(v))).find(Boolean);
    return {id:hex(ids[0]),...(relayHint?{relayHint}:{}),...(reference&&authors?{expectedAuthor:hex(authors[0])}:{}),...(reference&&kinds?{expectedKind:new DataView(kinds[0].buffer,kinds[0].byteOffset,4).getUint32(0) as 1|1111}:{})};
  }catch{return;}
}
type QuoteEvent={id?:string;kind:number;tags:unknown;content:string};
const linkPattern=()=>/(?<![\w/:])nostr:(?:note1|nevent1)[a-zA-Z0-9]+(?![\w])/gi;
/** Match references without guessing a single target. Presence of any q tag blocks fallback. */
function quoteReferences(event:QuoteEvent):EventReference[]{
  if(event.kind!==1||!Array.isArray(event.tags))return [];
  const hasQ=event.tags.some(t=>Array.isArray(t)&&t[0]==='q');
  const linkedIds=new Set(Array.from(event.content.matchAll(linkPattern()),m=>decodeQuoteLink(m[0])?.id));
  const references:EventReference[]=[];
  for(const t of event.tags){
    if(!Array.isArray(t)||!isEventId(t[1])||t[1]===event.id)continue;
    if(hasQ){
      if(t[0]!=='q'||t.length<2||t.length>4||(t[2]!==undefined&&typeof t[2]!=='string')||(t[3]!==undefined&&!isEventId(t[3])))continue;
    }else if(t[0]!=='e'||t[3]!=='mention'||typeof t[2]!=='string'||!t.every(v=>typeof v==='string')||!linkedIds.has(t[1]))continue;
    const relayHint=safeRelayHint(t[2]);
    references.push({id:t[1],...(relayHint?{relayHint}:{})});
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
  return {target:{id,...(relayHint?{relayHint}:{})},content};
}

/** IDs already classified as quote links, including ambiguous multiple q tags. */
export const quoteReferenceIds=(event:QuoteEvent)=>new Set(quoteReferences(event).map(r=>r.id));
