import {nip05Route} from '../profile/nip05';
import {relayRoute,relayPath} from '../nostr/relayRoute';
import {hashRoute,hashtagPath} from '../post/hashtag';
import {referenceKey} from '../post/coordinate';
import {pageReference} from '../event/data';
import {eventRoute} from '../event/data';
import {createContext,useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {decodeProfile} from '../post/body';
import {npub} from '../account/nip07';
const locationPath=()=>location.pathname==='/'?'/'+location.hash:location.pathname+(relayRoute(location.pathname)?location.search+location.hash:'');
export const UserPageContext=createContext<((key:string)=>void)|undefined>(undefined);
export const userPath=(key:string)=>'/'+npub(key);
export function routeKey(path:string){return /^\/npub1[023456789acdefghjklmnpqrstuvwxyz]+(?:\/edit)?\/?$/.test(path)?decodeProfile(path.replace(/\/edit\/?$/,'').replace(/^\/|\/$/g,''))?.pubkey:undefined;}
export const aroundRoute=(path:string)=>/^\/around(?:\/|$)/.test(path)?{id:/^\/around\/([a-f0-9]{64})$/.exec(path)?.[1]}:undefined;
const entry=()=>history.state?.nosqueradeEntry as string|undefined;
export function useUserRoute(){
 const [route,setRoute]=useState(()=>({path:locationPath(),id:entry()??crypto.randomUUID()}));
 const positions=useRef(new Map<string,number>()),current=useRef(route.id);
 useEffect(()=>{if(!entry())history.replaceState({...history.state,nosqueradeEntry:current.current},'');},[]);
 const move=useCallback((next:string,push:boolean)=>{
  if(push&&relayRoute(next)&&next===locationPath())return;
  if(push&&!relayRoute(next)&&!aroundRoute(next)&&next.replace(/\/$/,'')===locationPath().replace(/\/$/,''))return;
  const y=document.body.style.position==='fixed'?-parseFloat(document.body.style.top)||0:scrollY;
  positions.current.set(current.current,y);while(positions.current.size>64)positions.current.delete(positions.current.keys().next().value!);
  const id=push?crypto.randomUUID():entry()??crypto.randomUUID();current.current=id;
  if(push)history.pushState({nosqueradeEntry:id,nosqueradePrevious:routeKey(location.pathname)!==undefined||!!nip05Route(location.pathname)||!!eventRoute(location.pathname)||!!aroundRoute(location.pathname)||!!relayRoute(location.pathname)||location.pathname==='/'?entry():undefined},'',next);setRoute({path:next,id});return id;
 },[]);
 useEffect(()=>{const pop=()=>move(locationPath(),false);window.addEventListener('popstate',pop);return ()=>window.removeEventListener('popstate',pop);},[move]);
 useLayoutEffect(()=>{
  if(aroundRoute(route.path))return;
  const y=positions.current.get(route.id)??0;
  let frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(()=>window.scrollTo({top:y,behavior:'instant'}));});return ()=>cancelAnimationFrame(frame);
 },[route]);
 const savePosition=useCallback(()=>{positions.current.set(current.current,document.body.style.position==='fixed'?-parseFloat(document.body.style.top)||0:scrollY);while(positions.current.size>64)positions.current.delete(positions.current.keys().next().value!);},[]);
 const restorePosition=useCallback(()=>{const y=positions.current.get(current.current)??0;return requestAnimationFrame(()=>window.scrollTo({top:y,behavior:'instant'}));},[]);
 const back=()=>{if(history.state?.nosqueradePrevious&&history.length>1)history.back();else{const fallback=/\/edit\/?$/.test(route.path)&&routeKey(route.path)?userPath(routeKey(route.path)!):'/';history.replaceState({nosqueradeEntry:crypto.randomUUID()},'',fallback);move(fallback,false);}};
 const address=nip05Route(route.path);
 useLayoutEffect(()=>{
  if(address&&location.pathname.includes('%40')){
   history.replaceState(history.state,'',location.pathname.replace('%40','@')+location.search+location.hash);
  }
 },[address,route.id]);
 return {address,openAddress:(raw:string)=>{if(nip05Route('/'+raw))move('/'+raw,true);},id:route.id,relay:relayRoute(route.path),openRelay:(url:string)=>{const path=relayPath(url);if(path)move(path,true);},around:aroundRoute(route.path),openAround:(id:string)=>move('/around/'+id,true),tag:hashRoute(route.path),openTag:(tag:string)=>move(hashtagPath(tag),true),event:address?undefined:eventRoute(route.path),openEvent:useCallback((token:string)=>{const next=eventRoute('/'+token)?.reference;const previous=eventRoute(location.pathname)?.reference;if(next&&previous&&referenceKey(pageReference(previous))===referenceKey(pageReference(next)))return;move('/'+token,true);},[move]),edit:!!routeKey(route.path)&&/\/edit\/?$/.test(route.path),openEditor:useCallback((key:string)=>move(userPath(key)+'/edit',true),[move]),savePosition,restorePosition,back,key:routeKey(route.path),path:route.path,open:useCallback((key:string)=>move(userPath(key),true),[move]),home:()=>move('/',true)};
}
