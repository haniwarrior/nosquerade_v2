import type {Note} from '../timeline/store';
/** Fetch evidence follows the cached original's lifetime, never serialized into an event. */
export interface CoordinateResult {complete:boolean;reason:'eose'|'closed'|'network'|'timeout';validCandidates:number}
const results=new WeakMap<Note,CoordinateResult>();
export const coordinateResult=(event:Note|undefined)=>event?results.get(event):undefined;
export const recordCoordinateResult=(event:Note,result:CoordinateResult)=>results.set(event,Object.freeze(result));
export interface LookupContext {generation?:number;requestId:string;usage:'preview'|'foreground'|'background'|'page'}
let sequence=0;
export const lookupContext=(usage:LookupContext['usage']):LookupContext=>({requestId:'ref'+(++sequence).toString(36),usage});
