import type {Note} from '../timeline/store';
import {npub} from '../account/nip07';
import {addressableKind,replaceableKind,validCoordinate,encodeCoordinate} from '../post/coordinate';
import {decodeAddressReference} from '../post/eventLink';
import {encodeEventLink} from '../post/eventLink';
export type CopyChoice='author'|'event'|'address'|'json';
export type MoveChoice='author'|'event'|'around';
/** Input is the retained original event; display/evidence data lives outside it. No lookup. */
export function swipeCopyValue(event:Note,choice:CopyChoice){
 if(choice==='author')return npub(event.pubkey);
 if(choice==='event')return encodeEventLink(event);
 if(choice==='address'){const address=swipeAddress(event);if(!address)throw Error('Invalid event address');return address;}
 return JSON.stringify(event,null,2);
}

/** Only encode an original event's validated coordinate; no relay hints or lookup. */
export function swipeAddress(event:Note):string|undefined{
 try{
  if(!replaceableKind(event.kind)&&!addressableKind(event.kind))return;
  const d=event.tags.find(t=>t[0]==='d');
  if(addressableKind(event.kind)&&d&&(d.length<2||typeof d[1]!=='string'))return;
  const coordinate={kind:event.kind,pubkey:event.pubkey,identifier:replaceableKind(event.kind)?'':d?.[1]??''};
  if(!validCoordinate(coordinate))return;
  const token=encodeCoordinate(coordinate);return token&&decodeAddressReference(token)?token:undefined;
 }catch{return;}
}
export const swipeEventDestination=(event:Note)=>swipeAddress(event)??encodeEventLink(event);
export const swipeCopyChoices=(event:Note):CopyChoice[]=>swipeAddress(event)?['author','event','address','json']:['author','event','json'];
export const swipeCopyLabels:Record<CopyChoice,string>={author:'投稿者のnpub',event:'イベントID (nevent)',address:'イベントアドレス (naddr)',json:'イベントJSON'};
