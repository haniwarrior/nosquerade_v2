import type {Lookup} from '../nostr/repository';
/** Unspecified note/nevent kind: at most the supported post kinds, never an unbounded search. */
export function referenceLookup(lookup:Lookup):Lookup{return async(reference,signal)=>{
 reference={...reference,purpose:'display'};
 if(reference.expectedKind)return lookup(reference,signal);
 try{return await lookup(reference,signal);}catch(error){if(signal.aborted)throw error;try{return await lookup({...reference,expectedKind:1111},signal);}catch(error){if(signal.aborted)throw error;try{return await lookup({...reference,expectedKind:7},signal);}catch(error){if(signal.aborted)throw error;return lookup({...reference,expectedKind:1068},signal);}}}
};}
