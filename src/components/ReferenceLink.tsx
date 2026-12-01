import {coordinateOf,encodeCoordinate,referenceKey} from '../post/coordinate';
import {useContext} from 'react';
import {bech32} from '@scure/base';
import {ReferenceContext} from '../reference/context';
import type {DisplayReference} from '../post/coordinate';
/** No lookup on mount. The original ID and hints are passed only on explicit navigation. */
export function ReferenceLink({reference,origin}:{reference:DisplayReference;origin:string}){
 const context=useContext(ReferenceContext),a=coordinateOf(reference),key=referenceKey(reference),encoded=a?encodeCoordinate(a):bech32.encode('note',bech32.toWords(Uint8Array.from(reference.id!.match(/../g)!,v=>parseInt(v,16)))),href=encoded?(a?'nostr:'+encoded:'/'+encoded):undefined;
 return <a className="reference-link" href={href} aria-label={`参照イベントを表示（${key.slice(0,8)}…${key.slice(-6)}）`} onClick={event=>{if(!context||event.button!==0||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return;event.preventDefault();if(context.openEvent)context.openEvent(reference,origin,event.currentTarget);else context.open([reference],origin,event.currentTarget);}}>参照イベントを表示</a>;
}
