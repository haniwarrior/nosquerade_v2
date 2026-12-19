import {editableRelays,type RelayMode} from '../account/relayPolicy';
import type {AccountState} from '../account/controller';
import type {RelaySetting} from '../account/relays';
import type {ComposerState} from '../compose/controller';
import {reactionSelection,type ReactionSelection} from '../reaction/events';
import type {ReplyScope} from '../replyFilter/data';
import {imageSettings,type ImageQuality,type ImageServer} from '../upload/settings';
import {sats,type ZapSettings} from '../zap/settings';

export interface Settings {
 relayMode:RelayMode;
 appRelays:RelaySetting[];
 privateSave:boolean;
 includeClientTag:boolean;
 emptyRepostContent:boolean;
 broadcast:boolean;
 defaultReaction:ReactionSelection;
 defaultSats:number;
 warningSats:number;
 customEmojiLoaded:boolean;
 replyScope:ReplyScope;
 replyIncludeOwn:boolean;
 mentionScope:ReplyScope;
 mentionIncludeOwn:boolean;
 replyWithComment:boolean;
 mediaServer:ImageServer;
 imageQuality:ImageQuality;
}
const bool=(v:unknown)=>typeof v==='boolean'?v:undefined;
const amount=(v:unknown)=>typeof v==='number'?sats(v):undefined;
const scope=(v:unknown)=>v==='all'||v==='following'||v==='own'||v==='none'?v:undefined;
const fields:{[K in keyof Settings]:(v:unknown)=>Settings[K]|undefined}={
 relayMode:v=>v==='app'||v==='nip65'?v:undefined,
 appRelays:editableRelays,
 privateSave:bool,includeClientTag:bool,emptyRepostContent:bool,broadcast:bool,
 defaultReaction:reactionSelection,defaultSats:amount,warningSats:amount,
 customEmojiLoaded:bool,replyScope:scope,replyIncludeOwn:bool,
 mentionScope:scope,mentionIncludeOwn:bool,replyWithComment:bool,
 mediaServer:v=>imageSettings({server:v}).server===v?v as ImageServer:undefined,
 imageQuality:v=>imageSettings({quality:v}).quality===v?v as ImageQuality:undefined,
};

export function parseSettings(input:unknown){
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('invalid settings');
 const result:Partial<Settings>={};
 let invalid=false;
 function read<K extends keyof Settings>(key:K){
  if(!Object.hasOwn(input as object,key))return;
  try{
   const value=fields[key]((input as Record<string,unknown>)[key]);
   if(value!==undefined){result[key]=value;return;}
  }catch{/* Reject this field without discarding independent settings. */}
  invalid=true;
 }
 (Object.keys(fields) as (keyof Settings)[]).forEach(read);
 return {result,invalid};
}

// Project scalar values and reconstruct both nested types. Never serialize controller state.
export function settingsSnapshot(a:AccountState,c:ComposerState,privateSave:boolean,zap:ZapSettings|undefined,loaded:boolean){
 const {result,invalid}=parseSettings({
  relayMode:a.relayMode,appRelays:a.appRelays,privateSave,
  includeClientTag:c.includeClientTag,emptyRepostContent:c.emptyRepostContent,broadcast:c.broadcast,
  defaultReaction:c.defaultReaction,defaultSats:zap?.defaultSats,warningSats:zap?.warningSats,
  customEmojiLoaded:loaded,replyScope:c.replyFilter.scope,replyIncludeOwn:c.replyFilter.includeOwn,
  mentionScope:c.mentionFilter.scope,mentionIncludeOwn:c.mentionFilter.includeOwn,
  replyWithComment:c.replyWithComment,mediaServer:c.images.server,imageQuality:c.images.quality,
 });
 if(invalid||Object.keys(result).length!==Object.keys(fields).length)throw Error('invalid snapshot');
 return result as Settings;
}
