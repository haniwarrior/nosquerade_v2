import type {Lookup} from '../nostr/repository';
const wrappers=new WeakMap<Lookup,Lookup>(),wrapped=new WeakSet<Lookup>();
/** One ID-bound display request; no kind probing, and wrapping twice is a no-op. */
export function referenceLookup(lookup:Lookup):Lookup{
 if(wrapped.has(lookup))return lookup;const known=wrappers.get(lookup);if(known)return known;
 const result:Lookup=(reference,signal)=>lookup({...reference,purpose:'reference'},signal);
 wrappers.set(lookup,result);wrapped.add(result);return result;
}
