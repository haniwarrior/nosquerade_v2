import {createContext,useEffect,useReducer,useRef,useState} from 'react';
import {npub} from '../account/nip07';
import type {ProfileInfoLookup} from '../profile/query';
import {ComposeDialog,type DialogProps} from './ComposeDialog';
import {ProfileUser} from './ProfileUser';

export interface PickerRequest {owner:string;opener:HTMLElement;keyboard:boolean;choose:(key:string)=>void}
export const MentionContext=createContext<{open:(request:PickerRequest)=>void;lookup?:ProfileInfoLookup}|null>(null);
const pageSize=15;
export function MentionPicker({keys,lookup,choose,...dialog}:DialogProps&{keys:readonly string[];lookup?:ProfileInfoLookup;choose:(key:string)=>void}){
 const [query,setQuery]=useState(''),[page,setPage]=useState(0);
 const restoreFocus=useRef(true);
 const list=useRef<HTMLUListElement>(null);
 const [,refresh]=useReducer(n=>n+1,0);
 const term=query.trim().replace(/^@/,'').toLowerCase();
 let partial=false;
 const matches=term?keys.filter(key=>{
  const info=lookup?.peek?.(key);
  if(!info)partial=true;
  return [info?.displayName,info?.name,info?.label].some(name=>name?.toLowerCase().includes(term))||(/^[a-z0-9]+$/.test(term)&&npub(key).includes(term));
 }):keys;
 const last=Math.max(0,Math.ceil(matches.length/pageSize)-1),current=Math.min(page,last);
 const visible=matches.slice(current*pageSize,(current+1)*pageSize);
 const pageKeys=visible.join(',');
 useEffect(()=>{
  if(!pageKeys||!term)return;
  const stop=pageKeys.split(',').map(key=>lookup?.subscribe?.(key,refresh));
  return ()=>stop.forEach(fn=>fn?.());
 },[pageKeys,lookup,term]);
 useEffect(()=>{list.current?.scrollTo(0,0);},[query,current]);
 return <ComposeDialog {...dialog} restoreFocus={restoreFocus} className="mention-picker" title="メンション先を選択" closeLabel="メンション先の選択を閉じる">
  <input type="search" className="settings-input" aria-label="フォロー中のユーザーを検索" placeholder="表示名・ユーザー名・npub" value={query} onChange={e=>{setQuery(e.currentTarget.value);setPage(0);}}/>
  {partial&&<p role="status">名前の検索は取得済みのプロフィールが対象です。未取得の方はnpubで検索できます。</p>}
  {!visible.length&&<p>{term?'現在表示できる候補はありません。':'表示できるフォロー中のユーザーがいません。'}</p>}
  <ul ref={list} className="follow-list">{visible.map(key=><li key={key}>
   <button type="button" className="button-neutral user-info__row" title={npub(key)} onClick={()=>{restoreFocus.current=false;choose(key);}}>
    <ProfileUser reference={{pubkey:key}} lookup={lookup} priority={1} readOnly showKey showNip05={false}/>
   </button>
  </li>)}</ul>
  {last>0&&<nav aria-label="フォロー一覧"><button type="button" className="button-neutral" disabled={!current} onClick={()=>setPage(current-1)}>前へ</button>
   {current+1} / {last+1}
   <button type="button" className="button-neutral" disabled={current===last} onClick={()=>setPage(current+1)}>次へ</button></nav>}
 </ComposeDialog>;
}
