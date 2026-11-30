import {bodyDisplayTokens,type BodyToken} from './body';
import {quoteReferenceIds} from './quote';
import type {EventReference} from './reply';
export const MAX_REFERENCES=32;
type Event={id?:string;kind:number;content:string;tags:unknown};
const cache=new WeakMap<object,{tokens:readonly BodyToken[];references:readonly EventReference[]}>();
/** Preserve token order; only matched Quote IDs and duplicate event references are excluded. */
export function referencePresentation(event:Event){
 const known=cache.get(event);if(known)return known;
 const parsed=bodyDisplayTokens(event),conflicts=new Set<string>(),constraints=new Map<string,{authors:Set<string>;kinds:Set<number>}>();
 for(const token of parsed)if(token.type==='event'){const c=constraints.get(token.reference.id)??{authors:new Set<string>(),kinds:new Set<number>()};if(token.reference.expectedAuthor)c.authors.add(token.reference.expectedAuthor);if(token.reference.expectedKind!==undefined)c.kinds.add(token.reference.expectedKind);constraints.set(token.reference.id,c);if(c.authors.size>1||c.kinds.size>1)conflicts.add(token.reference.id);}
 // Ambiguous q targets may become References, but their author constraints still apply.
 if(event.kind===1&&Array.isArray(event.tags))for(const tag of event.tags)if(Array.isArray(tag)&&tag[0]==='q'&&typeof tag[1]==='string'&&typeof tag[3]==='string'){const c=constraints.get(tag[1]);if(c&&/^[0-9a-f]{64}$/.test(tag[3])){c.authors.add(tag[3]);if(c.authors.size>1)conflicts.add(tag[1]);}}
 const excluded=quoteReferenceIds(event),ids=new Set<string>(),references:EventReference[]=[],tokens:BodyToken[]=[];
 for(const original of parsed){
  let token=original;
  if(token.type!=='event'){tokens.push(token);continue;}
  if(conflicts.has(token.reference.id)||token.reference.id===event.id){tokens.push({type:'text',text:token.raw});continue;}
  const constraint=constraints.get(token.reference.id)!;token={...token,reference:{...token.reference,...(constraint.authors.size?{expectedAuthor:[...constraint.authors][0]}:{}),...(constraint.kinds.size?{expectedKind:[...constraint.kinds][0]}:{})}};
  if(token.linkOnly||excluded.has(token.reference.id)){tokens.push({...token,linkOnly:true});continue;}
  if(ids.has(token.reference.id)){const previous=references.find(r=>r.id===token.reference.id)!;if(!previous.relayHint&&token.reference.relayHint)previous.relayHint=token.reference.relayHint;if(!previous.expectedAuthor&&token.reference.expectedAuthor)previous.expectedAuthor=token.reference.expectedAuthor;if(previous.expectedKind===undefined&&token.reference.expectedKind!==undefined)previous.expectedKind=token.reference.expectedKind;tokens.push({...token,reference:previous,linkOnly:true});continue;}
  if(references.length>=MAX_REFERENCES){tokens.push({...token,linkOnly:true});continue;}
  const reference={...token.reference};ids.add(reference.id);references.push(reference);tokens.push({...token,reference});
 }
 const result={tokens,references};cache.set(event,result);return result;
}
const variants=new WeakMap<object,Map<string,readonly BodyToken[]>>();
/** Apply original classification to quote-cleaned display variants, without changing content. */
export function referenceTokens(event:Event,content=event.content):readonly BodyToken[]{
 if(content===event.content)return referencePresentation(event).tokens;const cached=variants.get(event)?.get(content);if(cached)return cached;
 const original=referencePresentation(event),allowed=new Map(original.tokens.filter((t):t is Extract<BodyToken,{type:'event'}>=>t.type==='event').map(t=>[t.raw,t.reference])),seen=new Set<string>();
 const result=bodyDisplayTokens(event,content).flatMap((token):BodyToken[]=>{
  if(token.type!=='event')return [token];if(!allowed.has(token.raw))return [{type:'text',text:token.raw}];
  const ref=allowed.get(token.raw)!,automatic=original.references.some(r=>r.id===ref.id)&&!seen.has(ref.id)&&!token.linkOnly;seen.add(ref.id);return [{...token,reference:ref,linkOnly:!automatic}];
 });
 const map=variants.get(event)??new Map();if(map.size>=3)map.delete(map.keys().next().value!);map.set(content,result);variants.set(event,map);return result;
}
export function firstReferenceLine(text:string){const parts=text.split(/\r\n|\r|\n/);return parts[0]+(parts.slice(1).some(s=>s.length>0)?'…':'');}

/** Lightweight, non-fetching label for article timeline previews. */
export const shortEventReference=(ref:EventReference)=>'📎 '+ref.id.slice(0,8)+'…'+ref.id.slice(-6);
