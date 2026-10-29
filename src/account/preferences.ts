import {DEFAULT_REACTION,unicodeEmoji} from '../reaction/events';
import {REACTION_CACHE_COUNT,REACTION_CACHE_BYTES} from '../reaction/store';
import type {Note} from '../timeline/store';
import {imageSettings,type ImageSettings} from '../upload/settings';
import {validateSettings,type RelaySetting} from './relays';
export interface PreferencesStorage {getItem(key:string):string|null;setItem(key:string,value:string):void;removeItem(key:string):void}
export const SESSION_KEY='nosquerade:session';
export const RELAY_PREFIX='nosquerade:relays:';
export const validKey=(value:unknown):value is string=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
export class Preferences {
  constructor(private storage:PreferencesStorage){}
  defaultReaction(pubkey:string):string{try{const value=JSON.parse(this.storage.getItem('nosquerade:reaction-default:'+pubkey)??'null');return unicodeEmoji(value)?value:DEFAULT_REACTION;}catch{return DEFAULT_REACTION;}}
  saveDefaultReaction(pubkey:string,value:string){if(!validKey(pubkey)||!unicodeEmoji(value))throw Error('絵文字が不正です。');this.storage.setItem('nosquerade:reaction-default:'+pubkey,JSON.stringify(value));}
  ownReactions(pubkey:string):unknown{const raw=this.storage.getItem('nosquerade:own-reactions:'+pubkey);if(!raw||new TextEncoder().encode(raw).length>REACTION_CACHE_BYTES)return [];return JSON.parse(raw);}
  saveOwnReactions(pubkey:string,events:readonly Note[]){if(!validKey(pubkey))throw Error('アカウントが不正です。');const selected:Note[]=[];let size=2;for(const e of events.slice(0,REACTION_CACHE_COUNT)){const bytes=new TextEncoder().encode(JSON.stringify(e)).length+1;if(size+bytes>REACTION_CACHE_BYTES)continue;selected.push(e);size+=bytes;}this.storage.setItem('nosquerade:own-reactions:'+pubkey,JSON.stringify(selected));}
  includeClientTag(pubkey:string):boolean {try{const value=JSON.parse(this.storage.getItem('nosquerade:include-client-tag:'+pubkey)??'null');return typeof value==='boolean'?value:true;}catch{return true;}}
  saveIncludeClientTag(pubkey:string,value:boolean){if(!validKey(pubkey))throw Error('アカウントが不正です。');this.storage.setItem('nosquerade:include-client-tag:'+pubkey,JSON.stringify(value===true));}
  kotatsu(pubkey:string):boolean {if(!validKey(pubkey))return false;try{return JSON.parse(this.storage.getItem('nosquerade:kotatsu:'+pubkey)??'false')===true;}catch{return false;}}
  saveKotatsu(pubkey:string,value:boolean){if(!validKey(pubkey))throw Error('アカウントが不正です。');this.storage.setItem('nosquerade:kotatsu:'+pubkey,JSON.stringify(value===true));}
  broadcast(pubkey:string):boolean {if(!validKey(pubkey))return false;try{return JSON.parse(this.storage.getItem('nosquerade:repost-broadcast:'+pubkey)??'false')===true;}catch{return false;}}
  saveBroadcast(pubkey:string,value:boolean){if(!validKey(pubkey))throw Error('アカウントが不正です。');this.storage.setItem('nosquerade:repost-broadcast:'+pubkey,JSON.stringify(value===true));}
  images(pubkey:string):ImageSettings {try{return imageSettings(JSON.parse(this.storage.getItem('nosquerade:images:'+pubkey)??'null'));}catch{return imageSettings(null);}}
  saveImages(pubkey:string,value:ImageSettings){if(!validKey(pubkey))throw Error('アカウントが不正です。');this.storage.setItem('nosquerade:images:'+pubkey,JSON.stringify(imageSettings(value)));}
  session():string|undefined {try{const v=JSON.parse(this.storage.getItem(SESSION_KEY)??'null');return v?.continueLogin===true&&validKey(v.pubkey)?v.pubkey:undefined;}catch{return;}}
  saveSession(pubkey:string){this.storage.setItem(SESSION_KEY,JSON.stringify({pubkey,continueLogin:true}));}
  clearSession(){this.storage.removeItem(SESSION_KEY);}
  manual(pubkey:string):{relays:RelaySetting[]|null;notice?:string}{
    try{const raw=this.storage.getItem(RELAY_PREFIX+pubkey);return {relays:raw===null?null:validateSettings(JSON.parse(raw))};}
    catch{return {relays:null,notice:'保存済みの接続先を読み込めませんでした。'};}
  }
  save(pubkey:string,relays:RelaySetting[]){this.storage.setItem(RELAY_PREFIX+pubkey,JSON.stringify(validateSettings(relays)));}
  clear(pubkey:string){this.storage.removeItem(RELAY_PREFIX+pubkey);}
}
