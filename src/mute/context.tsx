import {createContext,useContext,useSyncExternalStore,type ReactNode} from 'react';
import type {MuteStore} from './store';
export const MuteContext=createContext<{store:MuteStore;viewer?:string}|undefined>(undefined);
export const useMuteActive=()=>!!useContext(MuteContext);
const none=()=>()=>{};
export function useMuteDisplay(key?:string){
 const value=useContext(MuteContext),snapshot=()=>value?value.store.display(key??'',value.viewer??null):'show' as const;
 return useSyncExternalStore(value?.store.subscribe??none,snapshot,snapshot);
}
export function MutedPlaceholder(){return <span className="quote-card__status">ミュート中のユーザーの投稿です</span>;}
/** Children are component elements: no parsing, media or effects before this gate. */
export function MuteGate({pubkey,children,fallback=<MutedPlaceholder/>}:{pubkey?:string;children?:ReactNode;fallback?:ReactNode}){
 const display=useMuteDisplay(pubkey);return display==='hold'?null:display==='muted'?fallback:children;
}
export function MuteNotice({store}:{store:MuteStore}){
 const state=useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot);
 if(!store.failure())return null;
 const privateFailure=!!state.event?.content&&!['ready','absent'].includes(state.privateStatus);
 return <div className="notice" role="alert"><p>{privateFailure?'非公開ミュートを適用できません。':'ミュート設定を十分に確認できません。'}</p><div className="panel-actions"><button type="button" onClick={()=>void store.retry()}>再試行</button>{!state.publicOnly&&<button type="button" onClick={store.continuePublic}>{privateFailure?'公開ミュートだけで表示':'確認できたミュートだけで表示'}</button>}</div></div>;
}
