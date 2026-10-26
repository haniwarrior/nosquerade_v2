import {imageSettings,type ImageSettings} from '../upload/settings';
import {validateSettings,type RelaySetting} from './relays';
export interface PreferencesStorage {getItem(key:string):string|null;setItem(key:string,value:string):void;removeItem(key:string):void}
export const SESSION_KEY='nosquerade:session';
export const RELAY_PREFIX='nosquerade:relays:';
export const validKey=(value:unknown):value is string=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
export class Preferences {
  constructor(private storage:PreferencesStorage){}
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
