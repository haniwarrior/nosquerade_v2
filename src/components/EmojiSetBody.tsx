import {RelayText} from './RelayLink';
import {setTitle,targetAddressKey} from '../post/addressTarget';
import {createContext,useContext,useMemo,useSyncExternalStore} from 'react';
import type {Note} from '../timeline/store';
import type {CustomEmojiStore} from '../emoji/store';
import {eventEmojis} from '../emoji/data';
import {SongNoticeContext} from './SongPlayback';
import {CustomEmojiGrid} from './CustomEmojiGrid';

export const EmojiSetContext=createContext<CustomEmojiStore|undefined>(undefined);
const empty=()=>undefined;
const idle=()=>empty;
export function EmojiSetBody({note}:{note:Note}){
 const store=useContext(EmojiSetContext),notice=useContext(SongNoticeContext);
 const state=useSyncExternalStore(store?.subscribe??idle,store?.getSnapshot??empty,store?.getSnapshot??empty);
 const key=targetAddressKey(note);
 const emojis=useMemo(()=>key?eventEmojis(note,key):[],[note,key]);
 if(!key)return <span>絵文字セットの座標が不正です。</span>;
 const added=store?.registered(key);
 return <div className="emoji-set">
  <strong><RelayText text={setTitle(note)??''}/></strong>
  {emojis.length?<CustomEmojiGrid key={note.id} emojis={emojis} card/>:<p>表示できる絵文字がありません。</p>}
  <button type="button" className="post-body__toggle" disabled={!state?.owner||state.loading||added}
   onClick={async event=>{event.stopPropagation();const message=await store?.add(note);if(message)notice(message);}}>
   {added?'追加済み':'この絵文字セットを追加する'}
  </button>
 </div>;
}
