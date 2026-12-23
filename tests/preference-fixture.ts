import {seckeySigner} from '@rx-nostr/crypto';
import {AccountController} from '../src/account/controller';
import {Preferences} from '../src/account/preferences';
import {ComposerController} from '../src/compose/controller';
import {CustomEmojiStore} from '../src/emoji/store';
import {ZapController} from '../src/zap/controller';
import {BookmarkController} from '../src/bookmarks/controller';
import {PreferenceSync} from '../src/preferenceSync/controller';
import {PREFERENCE_ID} from '../src/preferenceSync/event';
import type {Note} from '../src/timeline/store';
import type {AccountQuery} from '../src/nostr/replaceable';
import type {Publish} from '../src/nostr/publish';

export async function fixture(noss=false){
 const signer=seckeySigner('1'.repeat(64)),owner=await signer.getPublicKey();
 const memory=new Map<string,string>(),storage={getItem:(k:string)=>memory.get(k)??null,setItem:(k:string,v:string)=>{memory.set(k,v);},removeItem:(k:string)=>{memory.delete(k);}} as Storage;
 const preferences=new Preferences(storage);
 const app=[{url:'wss://read.example',read:true,write:false},{url:'wss://write.example',read:false,write:true}];
 preferences.save(owner,app);
 const events=new Map<number,Note>(),calls:number[]=[],sent:Note[]=[],destinations:string[][]=[];
 const flags={signs:0,accept:true,complete:true,responded:1,changes:0};
 const provider={getPublicKey:async()=>owner,signEvent:async(e:any)=>{flags.signs++;return signer.signEvent(e);}};
 const query:AccountQuery=async(_,kind)=>{calls.push(kind);return {event:events.get(kind),complete:flags.complete,responded:flags.responded,total:1};};
 const publish:Publish=async(e,urls)=>{sent.push(e);destinations.push([...urls]);return {accepted:flags.accept,relays:[]};};
 const account=new AccountController({preferences,provider:()=>noss?undefined:provider,nosskey:async()=>provider,query,setRelays:()=>{flags.changes++;}});
 const emoji=new CustomEmojiStore(query,{load:preferences.customEmojiEvents,save:preferences.saveCustomEmojiEvents,clear:preferences.clearCustomEmojiEvents},{account,publish});
 const composer=new ComposerController(account,account.getSigner,publish,{preferences,customEmojis:emoji});
 const bookmarks=new BookmarkController(account,query,publish,undefined,storage);
 const zap=new ZapController(account,{preferences,profile:async()=>{throw Error('unexpected profile');},confirm:async()=>{throw Error('unexpected zap');}});
 const sync=new PreferenceSync(account,composer,bookmarks,zap,query,publish);
 await (noss?account.loginNosskey():account.login());
 await emoji.ready();
 async function remote(value:unknown){
  events.set(30078,await signer.signEvent({kind:30078,created_at:10,content:typeof value==='string'?value:JSON.stringify(value),tags:[['d',PREFERENCE_ID]]}));
 }
 return {signer,owner,account,composer,bookmarks,zap,sync,preferences,emoji,remote,events,calls,sent,flags,app,memory,destinations,provider};
}
