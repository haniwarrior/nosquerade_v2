import {watchClientInfo} from '../clientInfo/visible';
import {createContext,useContext,useEffect,useMemo,useRef,useState} from 'react';
import type {Note} from '../timeline/store';
import {clientTag,safeClientWebsite} from '../clientInfo/data';
import type {ClientLookup} from '../clientInfo/repository';
export const ClientInfoContext=createContext<ClientLookup|undefined>(undefined);
export function ClientLabel({name,url}:{name:string;url?:string}){
 const website=safeClientWebsite(url);
 return website?<a href={website} target="_blank" rel="noopener noreferrer">via {name}</a>:<span>via {name}</span>;
}
export function ClientAttribution({note,enabled}:{note:Note;enabled:boolean}){
 const tag=useMemo(()=>clientTag(note),[note]),lookup=useContext(ClientInfoContext),el=useRef<HTMLDivElement>(null);
 const [result,setResult]=useState<{key:string;url?:string}>();
 useEffect(()=>{
  if(!enabled||!tag?.reference||!lookup||!el.current||typeof IntersectionObserver==='undefined')return;
  const reference=tag.reference;
  return watchClientInfo(el.current,reference,lookup,url=>setResult({key:reference.address,url}));
 },[tag,lookup,enabled]);
 if(!tag)return null;
 const url=result?.key===tag.reference?.address?result?.url:undefined;
 return <div ref={el} className="post-client"><ClientLabel name={tag.name} url={url}/></div>;
}
