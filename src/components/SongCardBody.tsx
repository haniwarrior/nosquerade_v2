import {RelayText} from './RelayLink';
import {useCallback,useContext,useEffect,useRef,useSyncExternalStore} from 'react';
import {ProfileContext,useProfileNames} from './PostBody';
import {profileLabel} from '../profile/data';
import {shortNpub} from '../post/body';
import {UserInfoContext} from '../user/context';
import {useVisible} from './visibility';
import {songCache} from '../song/cache';
import type {SongData} from '../song/data';
import {SongPlayback} from './SongPlayback';
import type {Note} from '../timeline/store';
const noop=()=>()=>{};
function SongAuthor({pubkey,visible}:{pubkey:string;visible:boolean}){
 const lookup=useContext(ProfileContext),open=useContext(UserInfoContext),{names,request}=useProfileNames(visible);
 const subscribe=useCallback((changed:()=>void)=>lookup?.subscribe?.(pubkey,changed)??noop(),[lookup,pubkey]);
 const snapshot=useCallback(()=>lookup?.peekInfo?.(pubkey),[lookup,pubkey]);
 const info=useSyncExternalStore(subscribe,snapshot,snapshot);
 useEffect(()=>{if(visible&&!info&&!names[pubkey])request({pubkey});},[visible,pubkey,request,info,names]);
 const name=profileLabel(info)??names[pubkey]?.name??shortNpub(pubkey);
 return <span className="song-card__author"><span className="song-card__author-label">作者：</span><button type="button" className="about-profile" aria-haspopup="dialog" aria-label="演奏データ作者の情報を表示" disabled={!open} onClick={e=>{e.stopPropagation();open?.([{pubkey}],e.currentTarget,e.detail===0,'author');}}>{name}</button></span>;
}
/** This child mounts only after CW/mute admission; intersection gates parsing and metadata. */
export function SongCardBody({note,enabled=true,compact=false}:{note:Note;enabled?:boolean;compact?:boolean}){
 const {ref,visible}=useVisible(enabled);
 // Visibility gates new work, never discards already admitted metadata on modal open.
 const retained=useRef<{id:string;data?:SongData}>({id:note.id});
 if(retained.current.id!==note.id)retained.current={id:note.id};
 if(visible&&!retained.current.data)retained.current.data=songCache.get(note);
 const data=retained.current.data;
 const fork=data?.fork!==undefined||data?.legacy;
 const information=data&&<><span className="song-card__title"><RelayText text={data.title??''}/></span><SongAuthor key={note.pubkey} pubkey={note.pubkey} visible={visible}/>{fork&&<span className="song-card__meta">フォーク曲</span>}{!fork&&data.status==='playable'&&<span className="song-card__meta">BPM {data.score.bpm} · {data.score.tracks.length}トラック · ループ{data.score.loop?'あり':'なし'}</span>}</>;
 return <span ref={ref} className={`song-card${compact?' song-card--compact':''}`} data-song-event={note.id} data-song-state={data?.status??'loading'}>
  <span className="song-card__label">sfx-song</span>
  {data?data.status==='playable'||data.status==='lyrics'?<SongPlayback note={note} score={!fork&&data.status==='playable'?data.score:undefined} visible={visible}>{information}</SongPlayback>:<>{information}<span className="song-card__status" role="status">{data.status==='withdrawn'?'取り下げられています':data.status==='unsupported-version'?'未対応の演奏データ形式です':'再生できません'}</span></>:<span className="song-card__status">曲の情報を読み込んでいます…</span>}
 </span>;
}
