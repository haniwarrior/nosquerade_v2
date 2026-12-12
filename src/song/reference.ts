import {isSfxSongEvent} from './data';
import {parseCoordinate,coordinateKey,type Coordinate} from '../post/coordinate';
import type {Note} from '../timeline/store';
/** Namespace/coordinate checks only; callers retain their cryptographic trust boundaries. */
export function songAddress(value:unknown):Coordinate|undefined{const a=parseCoordinate(value);return a&&isSfxSongEvent({kind:a.kind,tags:[['d',a.identifier]]})?a:undefined;}
export function songCoordinate(event:Note):Coordinate|undefined{return isSfxSongEvent(event)?songAddress(`30078:${event.pubkey}:${event.tags.find(t=>t[0]==='d')![1]}`):undefined;}
export const songAddressKey=(event:Note)=>{const a=songCoordinate(event);return a?coordinateKey(a):undefined;};
