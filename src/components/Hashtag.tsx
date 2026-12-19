import {createContext,useContext} from 'react';
import {hashtagPath} from '../post/hashtag';
export const HashtagContext=createContext<((key:string)=>void)|undefined>(undefined);
export function Hashtag({tag,text}:{tag:string;text:string}){
 const open=useContext(HashtagContext);
 return <a className="hashtag" href={hashtagPath(tag)} onClick={e=>{
  e.stopPropagation();
  if(!open||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
  e.preventDefault();
  if(!e.detail||window.getSelection()?.isCollapsed!==false)open(tag);
 }}>{text}</a>;
}
