import {ZapController} from '../src/zap/controller';
import {Preferences} from '../src/account/preferences';
import type {AccountController} from '../src/account/controller';
export const owner='a'.repeat(64),other='b'.repeat(64);
export function fixture(){
 const storage=new Map<string,string>(),listeners=new Set<()=>void>();let writes=0,fail=false,pubkey:string|undefined=owner;
 const prefs=new Preferences({getItem:k=>storage.get(k)??null,setItem:(k,v)=>{if(k.startsWith('nosquerade:zap-settings:')){writes++;if(fail)throw Error('保存できません');}storage.set(k,v);},removeItem:k=>{storage.delete(k);}});
 const account={getSnapshot:()=>({pubkey,method:'nip07',relaysReady:true,relays:[]}),subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>listeners.delete(fn);}} as unknown as AccountController;
 const create=()=>new ZapController(account,{preferences:prefs,profile:async()=>{throw Error('No profile requests in settings');},confirm:async()=>{throw Error('No LNURL requests in settings');}});
 const controller=create();
 return {controller,prefs,storage,create,writes:()=>writes,fail:(v:boolean)=>{fail=v;},switch:(key?:string)=>{pubkey=key;listeners.forEach(fn=>fn());}};
}
