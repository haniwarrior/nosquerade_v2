import {isSfxSongEvent,SONG_KIND} from '../song/data';
import {decodeEventLink,decodeAddressReference,type EventLink} from '../post/eventLink';
import type {DisplayReference} from '../post/coordinate';
type PageAddress=Extract<DisplayReference,{coordinate:unknown}> & {kindHint?:never};
export const EVENT_PAGE_KINDS=[1,6,7,8,16,20,21,22,1068,1111,30023,30030] as const;
export const DISPLAY_KINDS=[...EVENT_PAGE_KINDS,SONG_KIND];
export const eventPageKind=(kind:number)=>EVENT_PAGE_KINDS.some(k=>k===kind);
/** Rendering capability only; does not parse a score or grant publishing rights. */
export const eventDisplaySupported=(event:{kind:number;tags:readonly (readonly string[])[]})=>eventPageKind(event.kind)||isSfxSongEvent(event);
export interface EventRoute {token:string;reference?:EventLink|PageAddress}
export function eventRoute(path:string):EventRoute|undefined{if(!/^\/(?:nevent|note|naddr)/i.test(path))return;const token=path.replace(/^\/|\/$/g,'');return {token,reference:/^(?:nevent1|note1|naddr1)[a-z0-9]+$/i.test(token)?(decodeEventLink(token)??decodeAddressReference(token) as PageAddress|undefined):undefined};}
export function pageReference(value:EventLink|PageAddress):DisplayReference{if('coordinate'in value)return {...value,purpose:'page'};return {id:value.id,purpose:'page',relayHint:value.relayHints[0],relayHints:value.relayHints.slice(0,3),expectedAuthor:value.expectedAuthor,expectedKind:value.kindHint};}
