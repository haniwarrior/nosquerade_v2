import {ReferenceLink} from './ReferenceLink';
import {RelayText} from './RelayLink';
import {ReferenceContext} from '../reference/context';import {referencePresentation} from '../post/reference';import {QuotePreview} from './QuotePreview';import {profileLabel} from '../profile/data';
import {useContext,useEffect,useMemo,useCallback,useState,useSyncExternalStore} from 'react';import {bodyTokens,shortNpub,type ProfileReference} from '../post/body';import type {Note} from '../timeline/store';import type {ProfileInfoLookup} from '../profile/query';import type {ProfileInfo} from '../profile/data';import {ProfileText} from './ProfileIdentity';import {useVisible} from './visibility';import {UserInfoContext} from '../user/context';
const nothing=()=>()=>{};
function AboutReference({reference,lookup}:{reference:ProfileReference;lookup?:ProfileInfoLookup}){
 const {ref,visible}=useVisible(true),open=useContext(UserInfoContext),[fallback,setFallback]=useState<ProfileInfo>();
 const subscribe=useCallback((fn:()=>void)=>lookup?.subscribe?.(reference.pubkey,fn)??nothing(),[lookup,reference.pubkey]),peek=useCallback(()=>lookup?.peek?.(reference.pubkey),[lookup,reference.pubkey]);
 const info=useSyncExternalStore(subscribe,peek,peek)??fallback;
 useEffect(()=>{if(!visible||!lookup)return;const job=new AbortController();void lookup(reference,job.signal,{priority:1}).then(value=>{if(!job.signal.aborted&&!lookup.peek)setFallback(value);},()=>{});return ()=>job.abort();},[visible,lookup,reference.pubkey,reference.relayHint]);
 const name=profileLabel(info)??shortNpub(reference.pubkey).slice(1);
 return <span ref={ref}><button className="about-profile" type="button" aria-haspopup="dialog" disabled={!open} onClick={e=>open?.([reference],e.currentTarget,e.detail===0,'mention')}>@<ProfileText text={name} emojis={info?.emojis} enabled={visible}/></button></span>;
}
export function About({text,lookup,emojis}:{text:string;lookup?:ProfileInfoLookup;emojis?:ProfileInfo['emojis']}){
 const referenceUI=useContext(ReferenceContext);const tokens=useMemo(()=>referencePresentation({kind:0,content:text,tags:(emojis??[]).map(([code,url])=>['emoji',code,url])} as unknown as Note).tokens,[text,emojis]);
 return <div className="user-page__about">{tokens.map((token,index)=>token.type==='event'?token.linkOnly?<ReferenceLink key={index} reference={token.reference} origin="about"/>:<QuotePreview key={index} reference={token.reference} lookup={referenceUI?.lookup} enabled={true} label="参照先"/>:token.type==='url'?<a key={index} href={token.url} target="_blank" rel="noopener noreferrer">{token.url}</a>:token.type==='profile'?<AboutReference key={index} reference={token.reference} lookup={lookup}/>:token.type==='text'?<RelayText key={index} text={token.text}/>:<ProfileText key={index} text={':'+token.shortcode+':'} emojis={[[token.shortcode,token.url]]}/>)}</div>;
}
