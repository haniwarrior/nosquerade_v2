import {useEffect,useRef,useState} from 'react';
import {encodeEventLink} from '../post/eventLink';
import {isUnsupportedEvent} from '../event/display';
import type {Note} from '../timeline/store';
/** Shared metadata control for verified unsupported originals, never kind hints. */
export function EventKindBadge({note}:{note:Note}){
 const [state,setState]=useState<'idle'|'copying'|'copied'|'error'>('idle'),alive=useRef(true),busy=useRef(false);
 useEffect(()=>{alive.current=true;return ()=>{alive.current=false;};},[]);
 if(!isUnsupportedEvent(note))return null;
 const copy=async()=>{if(busy.current)return;busy.current=true;setState('copying');try{if(!navigator.clipboard?.writeText)throw Error('clipboard unavailable');await navigator.clipboard.writeText(encodeEventLink(note));if(alive.current)setState('copied');}catch{if(alive.current)setState('error');}finally{busy.current=false;}};
 return <span className="event-kind"><button type="button" className="reference-badge" aria-label={`kind:${note.kind}、イベントIDをコピー`} disabled={state==='copying'} onClick={()=>void copy()}><span aria-hidden="true">⧉</span>{' '}kind:{note.kind}</button>{state==='copied'&&<span className="event-kind__notice" role="status">イベントIDをコピーしました</span>}{state==='error'&&<span className="event-kind__notice" role="alert">イベントIDをコピーできませんでした。<code>{note.id}</code></span>}</span>;
}
