import {createContext,useContext,useSyncExternalStore,type ReactNode} from 'react';
import type {MuteUpdateController} from './update';
import type {MuteStore} from './store';
export const MuteContext=createContext<{store:MuteStore;viewer?:string;update?:MuteUpdateController}|undefined>(undefined);
export const useMuteActive=()=>!!useContext(MuteContext);
const none=()=>()=>{};
export function useMuteDisplay(key?:string){
 const value=useContext(MuteContext),snapshot=()=>value?value.store.display(key??'',value.viewer??null):'show' as const;
 return useSyncExternalStore(value?.store.subscribe??none,snapshot,snapshot);
}
export function MutedPlaceholder(){return <span className="quote-card__status">ミュート中のユーザーの投稿です</span>;}
/** Children are component elements: no parsing, media or effects before this gate. */
export function MuteGate({pubkey,children,fallback=<MutedPlaceholder/>}:{pubkey?:string;children?:ReactNode;fallback?:ReactNode}){
 const display=useMuteDisplay(pubkey);return display==='muted'?fallback:children;
}
