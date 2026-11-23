import {decodeEventLink,type EventLink} from '../post/eventLink';
import type {EventReference} from '../post/reply';
export const EVENT_PAGE_KINDS=[1,6,7,16,20,21,22,1068,1111,30023] as const;
export const eventPageKind=(kind:number)=>EVENT_PAGE_KINDS.some(k=>k===kind);
export interface EventRoute {token:string;reference?:EventLink}
export function eventRoute(path:string):EventRoute|undefined{if(!/^\/(?:nevent|note)/i.test(path))return;const token=path.replace(/^\/|\/$/g,'');return {token,reference:/^(?:nevent1|note1)[a-z0-9]+$/i.test(token)?decodeEventLink(token):undefined};}
export function pageReference(value:EventLink):EventReference{return {id:value.id,purpose:'page',relayHint:value.relayHints[0],relayHints:value.relayHints.slice(0,3),expectedAuthor:value.expectedAuthor,expectedKind:value.kindHint as EventReference['expectedKind']};}
