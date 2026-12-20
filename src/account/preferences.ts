import {DEFAULT_ZAP,zapSettings,type ZapSettings} from '../zap/settings';
import {replyFilterSettings,type ReplyFilterSettings} from '../replyFilter/data';
import type {RelayPolicy} from './relayPolicy';
import type {CommunicationError} from '../communication/history';
import {DEFAULT_REACTION,unicodeEmoji,reactionSelection,type ReactionSelection} from '../reaction/events';
import {REACTION_CACHE_COUNT,REACTION_CACHE_BYTES} from '../reaction/store';
import type {Note} from '../timeline/store';
import {imageSettings,type ImageSettings} from '../upload/settings';
import {validateSettings,type RelaySetting} from './relays';
export interface PreferencesStorage {getItem(key:string):string|null;setItem(key:string,value:string):void;removeItem(key:string):void}
export const SESSION_KEY='nosquerade:session';
export const RELAY_PREFIX='nosquerade:relays:';
export const validKey=(value:unknown):value is string=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
export class Preferences {
 customEmojiEvents=(owner:string):unknown=>{try{const raw=this.storage.getItem('nosquerade:custom-emoji:'+owner)??'[]';return new TextEncoder().encode(raw).length<=262144?JSON.parse(raw):[];}catch{return [];}};
 clearCustomEmojiEvents=(owner:string)=>{if(!validKey(owner))throw Error('account');this.storage.removeItem('nosquerade:custom-emoji:'+owner);};
 saveCustomEmojiEvents=(owner:string,events:readonly unknown[])=>{if(!validKey(owner))throw Error('account');const raw=JSON.stringify(events);if(new TextEncoder().encode(raw).length>262144)throw Error('絵文字キャッシュ容量上限');this.storage.setItem('nosquerade:custom-emoji:'+owner,raw);let old:string[]=[];try{const keys=JSON.parse(this.storage.getItem('nosquerade:custom-emoji-accounts')??'[]');if(Array.isArray(keys))old=keys.filter(validKey).slice(0,32);}catch{}const accounts=[owner,...old.filter(k=>k!==owner)];this.storage.setItem('nosquerade:custom-emoji-accounts',JSON.stringify(accounts.slice(0,3)));for(const key of accounts.slice(3))this.storage.removeItem('nosquerade:custom-emoji:'+key);};

  constructor(private storage:PreferencesStorage){}
  zap(pubkey:string):ZapSettings|undefined{try{const raw=this.storage.getItem('nosquerade:zap-settings:'+pubkey);return raw===null?{...DEFAULT_ZAP}:zapSettings(JSON.parse(raw));}catch{return;}}
  saveZap(pubkey:string,value:ZapSettings){const v=zapSettings(value);if(!validKey(pubkey)||!v)throw Error('Zap設定が不正です。');this.storage.setItem('nosquerade:zap-settings:'+pubkey,JSON.stringify(v));}
  zapHistory(pubkey:string):unknown{const raw=this.storage.getItem('nosquerade:zap-history:'+pubkey);if(!raw||new TextEncoder().encode(raw).length>262144)return [];try{return JSON.parse(raw);}catch{return [];}}
  saveZapHistory(pubkey:string,value:unknown){if(!validKey(pubkey))throw Error('アカウントが不正です。');const raw=JSON.stringify(value);if(new TextEncoder().encode(raw).length>262144)throw Error('Zap履歴の容量を超えています。');this.storage.setItem('nosquerade:zap-history:'+pubkey,raw);}
  relayPolicy(pubkey:string):RelayPolicy|undefined{try{const raw=this.storage.getItem('nosquerade:relay-policy:'+pubkey);if(!raw)return;const p=JSON.parse(raw);if(p?.version!==1||!['app','nip65'].includes(p.mode))return;let app:RelaySetting[]|undefined;try{app=p.app===undefined?undefined:validateSettings(p.app);}catch{/* Preserve a valid source choice even if only local rows are corrupt. */}return {version:1,mode:p.mode,app,event:p.event};}catch{return;}}
  saveRelayPolicy(pubkey:string,value:RelayPolicy){if(!validKey(pubkey))throw Error('アカウントが不正です。');this.storage.setItem('nosquerade:relay-policy:'+pubkey,JSON.stringify(value));}
  communicationErrors(pubkey:string):unknown{const raw=this.storage.getItem('nosquerade:communication-errors:'+pubkey);if(!raw||raw.length>32768)return [];return JSON.parse(raw);}
  saveCommunicationErrors(pubkey:string,value:readonly CommunicationError[]){if(!validKey(pubkey))return;this.storage.setItem('nosquerade:communication-errors:'+pubkey,JSON.stringify(value.slice(0,50)));}
  defaultReaction(pubkey:string):ReactionSelection|null{try{const value=JSON.parse(this.storage.getItem('nosquerade:reaction-default:'+pubkey)??'null'),valid=reactionSelection(value);if(valid)return valid;if(value&&typeof value==='object'&&('shortcode'in value||'url'in value))return null;return DEFAULT_REACTION;}catch{return DEFAULT_REACTION;}}
  saveDefaultReaction(pubkey:string,value:ReactionSelection){const selected=reactionSelection(value);if(!validKey(pubkey)||!selected)throw Error('絵文字が不正です。');this.storage.setItem('nosquerade:reaction-default:'+pubkey,JSON.stringify(selected));}
  ownReactions(pubkey:string):unknown{const raw=this.storage.getItem('nosquerade:own-reactions:'+pubkey);if(!raw||new TextEncoder().encode(raw).length>REACTION_CACHE_BYTES)return [];return JSON.parse(raw);}
  saveOwnReactions(pubkey:string,events:readonly Note[]){if(!validKey(pubkey))throw Error('アカウントが不正です。');const selected:Note[]=[];let size=2;for(const e of events.slice(0,REACTION_CACHE_COUNT)){const bytes=new TextEncoder().encode(JSON.stringify(e)).length+1;if(size+bytes>REACTION_CACHE_BYTES)continue;selected.push(e);size+=bytes;}this.storage.setItem('nosquerade:own-reactions:'+pubkey,JSON.stringify(selected));}
  includeClientTag(pubkey:string):boolean {try{const value=JSON.parse(this.storage.getItem('nosquerade:include-client-tag:'+pubkey)??'null');return typeof value==='boolean'?value:true;}catch{return true;}}
  saveIncludeClientTag(pubkey:string,value:boolean){if(!validKey(pubkey))throw Error('アカウントが不正です。');this.storage.setItem('nosquerade:include-client-tag:'+pubkey,JSON.stringify(value===true));}
  emptyRepostContent(pubkey:string):boolean {if(!validKey(pubkey))return true;try{const value=JSON.parse(this.storage.getItem('nosquerade:empty-repost-content:'+pubkey)??'null');return typeof value==='boolean'?value:true;}catch{return true;}}
  saveEmptyRepostContent(pubkey:string,value:boolean){if(!validKey(pubkey))throw Error('アカウントが不正です。');this.storage.setItem('nosquerade:empty-repost-content:'+pubkey,JSON.stringify(value===true));}
  mentionFilter(pubkey:string):ReplyFilterSettings{try{return replyFilterSettings(JSON.parse(this.storage.getItem('nosquerade:mention-filter:'+pubkey)??'null'));}catch{return replyFilterSettings(null);}}
  saveMentionFilter(pubkey:string,value:ReplyFilterSettings){if(!validKey(pubkey))throw Error('アカウントが不正です。');this.storage.setItem('nosquerade:mention-filter:'+pubkey,JSON.stringify(replyFilterSettings(value)));}
  replyFilter(pubkey:string):ReplyFilterSettings{try{return replyFilterSettings(JSON.parse(this.storage.getItem('nosquerade:reply-filter:'+pubkey)??'null'));}catch{return replyFilterSettings(null);}}
  saveReplyFilter(pubkey:string,value:ReplyFilterSettings){if(!validKey(pubkey))throw Error('アカウントが不正です。');this.storage.setItem('nosquerade:reply-filter:'+pubkey,JSON.stringify(replyFilterSettings(value)));}
  replyWithComment(pubkey:string):boolean {if(!validKey(pubkey))return false;try{return JSON.parse(this.storage.getItem('nosquerade:reply-kind1111:'+pubkey)??'false')===true;}catch{return false;}}
  saveReplyWithComment(pubkey:string,value:boolean){if(!validKey(pubkey))throw Error('アカウントが不正です。');this.storage.setItem('nosquerade:reply-kind1111:'+pubkey,JSON.stringify(value===true));}
  kotatsu(pubkey:string):boolean {if(!validKey(pubkey))return false;try{return JSON.parse(this.storage.getItem('nosquerade:kotatsu:'+pubkey)??'false')===true;}catch{return false;}}
  saveKotatsu(pubkey:string,value:boolean){if(!validKey(pubkey))throw Error('アカウントが不正です。');this.storage.setItem('nosquerade:kotatsu:'+pubkey,JSON.stringify(value===true));}
  yaminabe(pubkey:string):boolean {if(!validKey(pubkey))return false;try{return JSON.parse(this.storage.getItem('nosquerade:yaminabe:'+pubkey)??'false')===true;}catch{return false;}}
  saveYaminabe(pubkey:string,value:boolean){if(!validKey(pubkey))throw Error('アカウントが不正です。');this.storage.setItem('nosquerade:yaminabe:'+pubkey,JSON.stringify(value===true));}
  broadcast(pubkey:string):boolean {if(!validKey(pubkey))return false;try{return JSON.parse(this.storage.getItem('nosquerade:repost-broadcast:'+pubkey)??'false')===true;}catch{return false;}}
  saveBroadcast(pubkey:string,value:boolean){if(!validKey(pubkey))throw Error('アカウントが不正です。');this.storage.setItem('nosquerade:repost-broadcast:'+pubkey,JSON.stringify(value===true));}
  images(pubkey:string):ImageSettings {try{return imageSettings(JSON.parse(this.storage.getItem('nosquerade:images:'+pubkey)??'null'));}catch{return imageSettings(null);}}
  saveImages(pubkey:string,value:ImageSettings){if(!validKey(pubkey))throw Error('アカウントが不正です。');this.storage.setItem('nosquerade:images:'+pubkey,JSON.stringify(imageSettings(value)));}
  sessionInfo():import('./signer').Session|undefined {try{const v=JSON.parse(this.storage.getItem(SESSION_KEY)??'null');if(v?.continueLogin===true&&validKey(v.pubkey)&&(v.method===undefined||v.method==='nip07'||v.method==='nosskey'))return {pubkey:v.pubkey,method:v.method??'nip07'};}catch{/* Corrupt markers are not authentication. */}}
  session():string|undefined {return this.sessionInfo()?.pubkey;}
  saveSession(pubkey:string,method:import('./signer').LoginMethod='nip07'){if(!validKey(pubkey))throw Error('公開鍵が不正です。');this.storage.setItem(SESSION_KEY,JSON.stringify({pubkey,method,continueLogin:true}));}
  clearSession(){this.storage.removeItem(SESSION_KEY);}
  manual(pubkey:string):{relays:RelaySetting[]|null;notice?:string}{
    try{const policy=this.relayPolicy(pubkey);if(policy?.app)return {relays:policy.app};const raw=this.storage.getItem(RELAY_PREFIX+pubkey);return {relays:raw===null?null:validateSettings(JSON.parse(raw))};}
    catch{return {relays:null,notice:'保存済みの接続先を読み込めませんでした。'};}
  }
  save(pubkey:string,relays:RelaySetting[]){this.storage.setItem(RELAY_PREFIX+pubkey,JSON.stringify(validateSettings(relays)));}
  clear(pubkey:string){this.storage.removeItem(RELAY_PREFIX+pubkey);this.storage.removeItem('nosquerade:relay-policy:'+pubkey);}
}
