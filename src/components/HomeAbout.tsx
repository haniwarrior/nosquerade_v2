import {useCallback,useContext,useEffect,useState,useSyncExternalStore} from 'react';
import type {ProfileInfo} from '../profile/data';
import type {ProfileInfoLookup} from '../profile/query';
import {decodeProfile,shortNpub} from '../post/body';
import {UserPageContext,userPath} from '../user/navigation';
export const AUTHOR_NPUB='npub17z9fxuzzgkqp6lj7vdmls78fc04zml0hgxwu38hu726a0f0kylvscq0s6g';
export const AUTHOR_REFERENCE=decodeProfile(AUTHOR_NPUB)!;
export function HomeAbout({lookup}:{lookup?:ProfileInfoLookup}){
 const openPage=useContext(UserPageContext),key=AUTHOR_REFERENCE.pubkey;
 const subscribe=useCallback((fn:()=>void)=>lookup?.subscribe?.(key,fn)??(()=>{}),[lookup,key]);
 const peek=useCallback(()=>lookup?.peek?.(key),[lookup,key]);
 const revision=useCallback(()=>lookup?.revision?.()??0,[lookup]);
 const generation=useSyncExternalStore(subscribe,revision,revision),cached=useSyncExternalStore(subscribe,peek,peek);
 const [loaded,setLoaded]=useState<ProfileInfo>();
 useEffect(()=>{if(!lookup)return;const controller=new AbortController();void lookup(AUTHOR_REFERENCE,controller.signal,{priority:1}).then(info=>{if(!controller.signal.aborted&&!lookup.peek)setLoaded(info);},()=>{});return ()=>controller.abort();},[lookup,generation]);
 const info=cached??loaded,name=info?.displayName||info?.label||info?.name||shortNpub(key).replace(/^@/,'');
 return <article className="post-card home-about" aria-labelledby="home-about-title">
  <h2 id="home-about-title">nosqueradeについて</h2>
  <p>nosqueradeは、タイムラインから投稿者の情報を排除することにより「誰が」ではなく「何を」を重視することを目指したNostrクライアントです。「誰だか分からないけど面白いことを言っている」感覚をお楽しみください。</p>
  <p>なお投稿者はタイムライン上で伏せられているだけで🎭ボタンで投稿者を確認することはできますし、そもそも一般的なNostrクライアントでは同じ投稿が投稿者の情報付きで表示されます。<br/>決して<strong>「匿名だから何を言っても許される」という趣旨のものではない</strong>ことにご注意ください。</p>
  <p className="home-about__author">作者：<a href={userPath(key)} onClick={event=>{if(openPage&&event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){event.preventDefault();openPage(key);}}}>{name}</a></p>
 </article>;
}
