import type {Note} from '../timeline/store';
import {safeRelayHint} from './relayHint';
// Object lifetime follows the existing bounded event stores; never serialized into events.
const sources=new WeakMap<Note,string>();
export function recordEventSource(event:Note,from:string){const hint=safeRelayHint(from);if(hint&&!sources.has(event))sources.set(event,hint);}
export const eventSource=(event:Note)=>sources.get(event);
