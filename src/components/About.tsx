import {useContext,useEffect,useMemo,useCallback,useState,useSyncExternalStore} from 'react';import {bodyTokens,shortNpub,type ProfileReference} from '../post/body';import type {Note} from '../timeline/store';import type {ProfileInfoLookup} from '../profile/query';import type {ProfileInfo} from '../profile/data';import {ProfileText} from './ProfileIdentity';import {useVisible} from './visibility';import {UserInfoContext} from '../user/context';
const nothing=()=>()=>{};
function AboutReference({reference,lookup}:{reference:ProfileReference;lookup?:ProfileInfoLookup}){
 const {ref,visible}=useVisible(true),open=useContext(UserInfoContext),[fallback,setFallback]=useState<ProfileInfo>();
 const subscribe=useCallback((fn:()=>void)=>lookup?.subscribe?.(reference.pubkey,fn)??nothing(),[lookup,reference.pubkey]),peek=useCallback(()=>lookup?.peek?.(reference.pubkey),[lookup,reference.pubkey]);
 const info=useSyncExternalStore(subscribe,peek,peek)??fallback;
 useEffect(()=>{if(!visible||!lookup)return;const job=new AbortController();void lookup(reference,job.signal,{priority:1}).then(value=>{if(!job.signal.aborted&&!lookup.peek)setFallback(value);},()=>{});return ()=>job.abort();},[visible,lookup,reference.pubkey,reference.relayHint]);
 const name=info?.displayName??info?.name??shortNpub(reference.pubkey).slice(1);
 return <span ref={ref}><button className="about-profile" type="button" aria-haspopup="dialog" disabled={!open} onClick={e=>open?.([reference],e.currentTarget,e.detail===0,'mention')}>@<ProfileText text={name} emojis={info?.emojis} enabled={visible}/></button></span>;
}
export function About({text,lookup}:{text:string;lookup?:ProfileInfoLookup}){
 const tokens=useMemo(()=>bodyTokens({kind:0,content:text,tags:[]} as unknown as Note,text),[text]);
 return <div className="user-page__about">{tokens.map((token,index)=>token.type==='url'?<a key={index} href={token.url} target="_blank" rel="noopener noreferrer">{token.url}</a>:token.type==='profile'?<AboutReference key={index} reference={token.reference} lookup={lookup}/>:token.type==='text'?token.text:':'+token.shortcode+':')}</div>;
}
