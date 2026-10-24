import {createContext,memo,useContext,useEffect,useState} from 'react';
import type {Note} from '../timeline/store';
import {bodyTokens,type BodyToken} from '../post/body';
import type {ProfileLookup} from '../profile/query';
import {useVisible} from './visibility';
export const ProfileContext=createContext<ProfileLookup|undefined>(undefined);
function ProfileMention({token,enabled}:{token:Extract<BodyToken,{type:'profile'}>;enabled:boolean}){
  const lookup=useContext(ProfileContext),{ref,visible}=useVisible(enabled);
  const [state,setState]=useState<{name?:string;done:boolean}>({done:false});
  useEffect(()=>{
    if(!visible||!lookup||state.done)return;
    const controller=new AbortController();
    lookup(token.reference,controller.signal).then(name=>{if(!controller.signal.aborted)setState({name,done:true});},()=>{if(!controller.signal.aborted)setState({done:true});});
    return ()=>controller.abort();
  },[visible,lookup,state.done,token.reference]);
  return <span ref={ref} className="post-profile">{state.name?'@'+state.name:token.fallback}</span>;
}
function CustomEmoji({token,enabled}:{token:Extract<BodyToken,{type:'emoji'}>;enabled:boolean}){
  const {ref,visible}=useVisible(enabled),[failed,setFailed]=useState(false),[started,setStarted]=useState(false);
  useEffect(()=>{if(visible)setStarted(true);},[visible]);
  return <span ref={ref} className="post-emoji">{failed?`:${token.shortcode}:`:<img className="post-emoji__image" src={started?token.url:undefined} alt={`:${token.shortcode}:`} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>}</span>;
}
/** Caller supplies quote-cleaned text; tags always come from this note itself. */
export const PostBody=memo(function PostBody({note,content=note.content,enabled=true}:{note:Note;content?:string;enabled?:boolean}){
  const tokens=bodyTokens(note,content);
  return <div className="post-body">{tokens.map((token,index)=>token.type==='text'?token.text:token.type==='profile'?<ProfileMention key={`${index}:${token.reference.pubkey}`} token={token} enabled={enabled}/>:token.type==='url'?<span key={index} className="post-url">{token.text}</span>:<CustomEmoji key={`${index}:${token.url}`} token={token} enabled={enabled}/>)}</div>;
});
