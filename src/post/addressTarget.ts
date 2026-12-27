import {articleAddress,parseArticleAddress,validArticle} from '../article/data';
import {isSfxSongEvent} from '../song/data';
import {songAddress,songCoordinate} from '../song/reference';
import {emojiCoordinate,setMatches} from '../emoji/data';
import {coordinateKey,parseCoordinate} from './coordinate';
import type {Note} from '../timeline/store';

export const targetKind=(kind?:number):kind is 30023|30030|30078=>kind===30023||kind===30030||kind===30078;
export function targetAddress(value:unknown){
 const article=parseArticleAddress(value);
 if(article)return {kind:30023,...article};
 return emojiCoordinate(value)?parseCoordinate(value):songAddress(value);
}
export function targetCoordinate(event:Note){
 if(event.kind===30023){
  const a=articleAddress(event);
  return a&&validArticle(event)?{kind:30023,...a}:undefined;
 }
 if(event.kind!==30030)return songCoordinate(event);
 if(!Array.isArray(event.tags)||!event.tags.every(Array.isArray))return;
 const d=event.tags.find(t=>t[0]==='d')?.[1];
 if(typeof d!=='string')return;
 const key='30030:'+event.pubkey+':'+d;
 return setMatches(event,key)?parseCoordinate(key):undefined;
}
export function targetAddressKey(event:Note){
 const a=targetCoordinate(event);return a?coordinateKey(a):undefined;
}
export const addressTarget=(event:Note)=>event.kind===30023?validArticle(event):event.kind===30030?!!targetCoordinate(event):isSfxSongEvent(event);
export const setTitle=(event:Note)=>event.tags.find(t=>t[0]==='title'&&t[1]?.trim()&&!/[\x00-\x1f\x7f]/.test(t[1]))?.[1]?.trim()||targetCoordinate(event)?.identifier||'絵文字セット';
