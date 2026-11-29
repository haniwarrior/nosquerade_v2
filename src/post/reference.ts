import {bodyTokens,type BodyToken} from './body';
import {quoteReferenceIds} from './quote';
import type {EventReference} from './reply';
export const MAX_REFERENCES=32;
type Event={id?:string;kind:number;content:string;tags:unknown};
const cache=new WeakMap<object,{tokens:readonly BodyToken[];references:readonly EventReference[]}>();
/** Preserve token order; only matched Quote IDs and duplicate event references are excluded. */
export function referencePresentation(event:Event){
 const known=cache.get(event);if(known)return known;
 const parsed=bodyTokens(event),conflicts=new Set<string>(),constraints=new Map<string,{authors:Set<string>;kinds:Set<number>}>();
 for(const token of parsed)if(token.type==='event'){const c=constraints.get(token.reference.id)??{authors:new Set<string>(),kinds:new Set<number>()};if(token.reference.expectedAuthor)c.authors.add(token.reference.expectedAuthor);if(token.reference.expectedKind!==undefined)c.kinds.add(token.reference.expectedKind);constraints.set(token.reference.id,c);if(c.authors.size>1||c.kinds.size>1)conflicts.add(token.reference.id);}
 const excluded=quoteReferenceIds(event),ids=new Set<string>(),references:EventReference[]=[],tokens:BodyToken[]=[];
 for(const token of parsed){
  if(token.type!=='event'){tokens.push(token);continue;}
  if(conflicts.has(token.reference.id)||excluded.has(token.reference.id)||token.reference.id===event.id){tokens.push({type:'text',text:token.raw});continue;}
  if(ids.has(token.reference.id)){const previous=references.find(r=>r.id===token.reference.id)!;if(!previous.relayHint&&token.reference.relayHint)previous.relayHint=token.reference.relayHint;if(!previous.expectedAuthor&&token.reference.expectedAuthor)previous.expectedAuthor=token.reference.expectedAuthor;if(previous.expectedKind===undefined&&token.reference.expectedKind!==undefined)previous.expectedKind=token.reference.expectedKind;continue;}
  if(references.length>=MAX_REFERENCES){tokens.push({type:'text',text:token.raw});continue;}
  const reference={...token.reference};ids.add(reference.id);references.push(reference);tokens.push({...token,reference});
 }
 const result={tokens,references};cache.set(event,result);return result;
}
const variants=new WeakMap<object,Map<string,readonly BodyToken[]>>();
/** Apply original classification to quote-cleaned display variants, without changing content. */
export function referenceTokens(event:Event,content=event.content):readonly BodyToken[]{
 if(content===event.content)return referencePresentation(event).tokens;const cached=variants.get(event)?.get(content);if(cached)return cached;
 const allowed=new Set(referencePresentation(event).references.map(r=>r.id)),seen=new Set<string>();
 const result=bodyTokens(event,content).flatMap((token):BodyToken[]=>{
  if(token.type!=='event')return [token];if(!allowed.has(token.reference.id))return [{type:'text',text:token.raw}];
  if(seen.has(token.reference.id))return [];seen.add(token.reference.id);return [{...token,reference:referencePresentation(event).references.find(r=>r.id===token.reference.id)!}];
 });
 const map=variants.get(event)??new Map();if(map.size>=3)map.delete(map.keys().next().value!);map.set(content,result);variants.set(event,map);return result;
}
export function firstReferenceLine(text:string){const parts=text.split(/\r\n|\r|\n/);return parts[0]+(parts.slice(1).some(s=>s.length>0)?'…':'');}

/** Lightweight, non-fetching label for article timeline previews. */
export const shortEventReference=(ref:EventReference)=>'📎 '+ref.id.slice(0,8)+'…'+ref.id.slice(-6);
