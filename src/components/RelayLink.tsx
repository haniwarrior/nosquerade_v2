import {createContext,useContext} from 'react';
import {relayPath} from '../nostr/relayRoute';
import {relayTokens} from '../post/relayTokens';

export const RelayContext=createContext<((url:string)=>void)|undefined>(undefined);
export function RelayLink({url,text,before}:{url:string;text:string;before?:()=>void}){
 const open=useContext(RelayContext);
 const path=relayPath(url);
 if(!path)return <>{text}</>;
 return <a href={path} className="post-url relay-link" onClick={e=>{
  e.stopPropagation();
  if(!open||e.button||e.metaKey||e.ctrlKey||e.altKey||e.shiftKey)return;
  e.preventDefault();
  if(!e.detail||window.getSelection()?.isCollapsed!==false){before?.();open(url);}
 }}>{text}</a>;
}
export function RelayText({text,before}:{text:string;before?:()=>void}){
 return <>{relayTokens([{type:'text',text}]).map((t,i)=>t.type==='text'&&(t.relay?<RelayLink key={i} before={before} url={t.relay} text={t.text}/>:t.text))}</>;
}
