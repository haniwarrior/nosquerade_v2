import type {AccountState} from './controller';
import {normalizeRelay,type RelaySetting} from './relays';
import type {RelayMode} from './relayPolicy';
export interface RelayDraft {mode:RelayMode;rows:{app:RelaySetting[];nip65?:RelaySetting[]};input:Record<RelayMode,string>;edited:Record<RelayMode,boolean>;error?:string}
const clone=(rows:readonly RelaySetting[])=>rows.map(r=>({...r}));
export function relayDraft(state:AccountState):RelayDraft{return {mode:state.relayMode??'app',rows:{app:clone(state.appRelays??(state.relayMode==='nip65'?[]:state.relays)),nip65:state.server.event?clone(state.server.relays??[]):undefined},input:{app:'',nip65:''},edited:{app:false,nip65:false}};}
type Action={type:'reset';state:AccountState}|{type:'select';mode:RelayMode}|{type:'rows';rows:RelaySetting[]}|{type:'input';value:string}|{type:'add'}|{type:'sync';mode:RelayMode;rows:RelaySetting[]};
export function relayDraftReducer(state:RelayDraft,action:Action):RelayDraft{
 if(action.type==='reset')return relayDraft(action.state);
 if(action.type==='select')return {...state,mode:action.mode,error:undefined};
 if(action.type==='input')return {...state,input:{...state.input,[state.mode]:action.value},error:undefined};
 if(action.type==='sync')return state.edited[action.mode]?state:{...state,rows:{...state.rows,[action.mode]:clone(action.rows)}};
 let value:RelaySetting[];
 if(action.type==='add'){
  const url=normalizeRelay(state.input[state.mode]);if(!url)return {...state,error:'有効なwss://のURLを入力してください。'};
  if(state.rows[state.mode]?.some(r=>normalizeRelay(r.url)===url))return {...state,error:'そのリレーは既に登録されています。'};
  value=[...(state.rows[state.mode]??[]),{url,read:true,write:true}];
 }else value=action.rows;
 return {...state,rows:{...state.rows,[state.mode]:clone(value)},input:action.type==='add'?{...state.input,[state.mode]:''}:state.input,edited:{...state.edited,[state.mode]:true},error:undefined};
}
