import {validKey} from '../account/preferences';
export const ERROR_MESSAGES={connection:'リレー接続またはWebSocketでエラーが発生しました。','connection-timeout':'リレー接続がタイムアウトしました。','req-rejected':'REQがリレーから拒否・終了されました。','fetch-timeout':'イベント取得がタイムアウトしました。','fetch-network':'イベントを取得できませんでした。','relay-limit':'リレーの通信枠・サイズ制限により取得できません。','send-rejected':'EVENTの受理がリレーから拒否されました。','send-timeout':'EVENTの受理確認がタイムアウトしました。','send-network':'EVENTを送信できませんでした。'} as const;
export type ErrorCode=keyof typeof ERROR_MESSAGES;
export type ErrorSource='connection'|'timeline'|'account'|'publish'|'reaction'|'profile'|'reference'|'client';
export interface CommunicationError {time:number;code:ErrorCode;source:ErrorSource;relay?:string;count:number}
export type ErrorSink=(owner:string|undefined,code:ErrorCode,relay?:string,source?:ErrorSource)=>void;
const sources=new Set<ErrorSource>(['connection','timeline','account','publish','reaction','profile','reference','client']);
export function historyRelay(value:unknown):string|undefined {try{if(typeof value!=='string'||value.length>2048)return;const url=new URL(value);if(!['wss:','ws:'].includes(url.protocol))return;return `${url.protocol}//${url.host}`;}catch{return;}}
/** Never stores arbitrary error strings, payloads, query/path credentials or event IDs. */
export class CommunicationHistory{
 private ended=false;private owner?:string;private rows:readonly CommunicationError[]=[];private listeners=new Set<()=>void>();private timer?:ReturnType<typeof setTimeout>;
 constructor(private storage:{load:(owner:string)=>unknown;save:(owner:string,rows:readonly CommunicationError[])=>void}){}
 getSnapshot=()=>this.rows;subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};};
 configure=(owner:string|undefined)=>{if(this.ended||this.owner===owner)return;this.flush();this.owner=owner;let raw:unknown;try{raw=owner?this.storage.load(owner):[];}catch{raw=[];}
 this.rows=Array.isArray(raw)?raw.slice(0,50).filter(v=>v&&typeof v.code==='string'&&Object.hasOwn(ERROR_MESSAGES,v.code)&&sources.has(v.source)&&Number.isFinite(v.time)&&v.time>=0&&v.time<=Date.now()+600000).map(v=>({time:v.time,code:v.code as ErrorCode,source:v.source as ErrorSource,relay:historyRelay(v.relay),count:Number.isSafeInteger(v.count)&&v.count>0?Math.min(v.count,1000000):1})).sort((a,b)=>b.time-a.time):[];this.emit();};
 add:ErrorSink=(owner,code,relay,source='connection')=>{if(this.ended||!owner||owner!==this.owner||!validKey(owner)||!Object.hasOwn(ERROR_MESSAGES,code)||!sources.has(source))return;const now=Date.now(),url=historyRelay(relay),old=this.rows.find(v=>v.code===code&&v.source===source&&v.relay===url&&now-v.time<=10000);const row={time:now,code,source,relay:url,count:Math.min((old?.count??0)+1,1000000)};this.rows=[row,...this.rows.filter(v=>v!==old)].slice(0,50);this.emit();this.schedule();};
 clear=()=>{this.rows=[];this.emit();this.flush();};
 private emit(){this.listeners.forEach(fn=>fn());}
 private schedule(){if(!this.timer)this.timer=setTimeout(()=>this.flush(),200);}
 flush=()=>{clearTimeout(this.timer);this.timer=undefined;if(this.owner)try{this.storage.save(this.owner,this.rows);}catch{/* diagnostics must not stop networking */}};
 dispose=()=>{this.flush();this.ended=true;this.listeners.clear();};
}
