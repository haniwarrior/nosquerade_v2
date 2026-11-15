import {profileLabel} from '../profile/data';
import {useEffect,useState} from 'react';
import type {ProfileInfo} from '../profile/data';
import {shortNpub} from '../post/body';
import {nip05Label,nip05Verifier,type Nip05State} from '../profile/nip05';
export function profileIdentity(info:ProfileInfo|undefined,pubkey:string){
 const fallback=shortNpub(pubkey).replace(/^@/,'');
 return {displayName:info?.displayName??info?.name??profileLabel(info)??fallback,username:'@'+(info?.name?.replace(/^@+/,'')||fallback)};
}
function ProfileEmoji({code,url}:{code:string;url:string}){
 const [failed,setFailed]=useState(false);
 return failed?<>{`:${code}:`}</>:<span className="emoji-inline profile-emoji-frame"><img className="profile-emoji" src={url} alt={`:${code}:`} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/></span>;
}
/** Only mounted, enabled profile identities create inline image elements. */
export function ProfileText({text,emojis,enabled=true}:{text:string;emojis?:ProfileInfo['emojis'];enabled?:boolean}){
 const urls=new Map(emojis),parts=text.split(/(:[A-Za-z0-9_-]{1,100}:)/g);let count=0;
 return <>{parts.map((part,i)=>{const code=part.slice(1,-1),url=part.startsWith(':')&&part.endsWith(':')?urls.get(code):undefined;
 return enabled&&url&&count++<100?<ProfileEmoji key={`${i}:${url}`} code={code} url={url}/>:part;})}</>;
}
export function ProfileIdentity({info,pubkey,enabled=true,priority=1,showNip05=true}:{info?:ProfileInfo;pubkey:string;enabled?:boolean;priority?:number;showNip05?:boolean}){
 const raw=info?.nip05,{displayName,username}=profileIdentity(info,pubkey);
 const [result,setResult]=useState<{pubkey:string;raw:string;state:Nip05State}>();
 const cached=raw?nip05Verifier.peek(pubkey,raw):'unverified';
 const state=cached!=='unverified'?cached:result?.pubkey===pubkey&&result.raw===raw?result.state:'unverified';
 useEffect(()=>{
  if(!enabled||!showNip05||!raw)return;const controller=new AbortController();
  setResult({pubkey,raw,state:nip05Verifier.peek(pubkey,raw)==='unverified'?'pending':nip05Verifier.peek(pubkey,raw)});
  void nip05Verifier.request(pubkey,raw,controller.signal,priority).then(state=>{if(!controller.signal.aborted)setResult({pubkey,raw,state});});
  return ()=>controller.abort();
 },[enabled,showNip05,pubkey,raw,priority]);
 return <div className="user-info__names">
  <div className="user-info__name user-info__displayname"><ProfileText text={displayName} emojis={info?.emojis} enabled={enabled}/></div>
  <div className="user-info__name user-info__username"><ProfileText text={username} emojis={info?.emojis} enabled={enabled}/></div>
  {showNip05&&raw&&<div className={`user-info__nip05${state==='failed'?' user-info__nip05--failed':''}`} data-verification={state}><span className="user-info__name">{nip05Label(raw)}</span>{state==='success'&&<span className="user-info__verified" role="img" aria-label="NIP-05確認済み">✓</span>}</div>}
 </div>;
}
