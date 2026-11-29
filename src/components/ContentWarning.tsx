import {useState,type ReactNode} from 'react';
import type {Note} from '../timeline/store';
import {contentWarning} from '../post/contentWarning';
/** A keyed, local gate: hidden descendants never mount or start loading. */
export function ContentWarning({note,children,inline=false}:{note:Note;children:ReactNode;inline?:boolean}){
 const reason=contentWarning(note);
 return reason===undefined?children:<Warning key={note.id} reason={reason} inline={inline}>{children}</Warning>;
}
function Warning({reason,children,inline}:{reason:string;children:ReactNode;inline:boolean}){
 const [revealed,setRevealed]=useState(false),Root=inline?'span':'div';
 return revealed?children:<Root className="content-warning"><span className="content-warning__reason">{reason}</span><button type="button" className="post-body__toggle" onClick={()=>setRevealed(true)}>内容を表示</button></Root>;
}
