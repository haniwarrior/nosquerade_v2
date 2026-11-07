import {lightningAddress} from './lightning';
import type {Note} from '../timeline/store';
import {nip05Target} from './nip05';
import {shortenedUrl} from '../post/body';
export const PROFILE_FIELDS=['picture','display_name','name','nip05','lud16','about'] as const;
export type ProfileField=typeof PROFILE_FIELDS[number];
export type ProfileDraft=Record<ProfileField,string>;
/** Validate JSON, but keep raw property values: JSON.parse/stringify would round unknown large numbers. */
export function profileDocument(content:string){
 const parsed=JSON.parse(content);if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw Error('元のプロフィールがJSONオブジェクトではありません。安全に編集できません。');
 const rows=new Map<string,{raw:string;value:string}>();let i=content.indexOf('{')+1;
 const space=()=>{while(/\s/.test(content[i]??'')&&i<content.length)i++;};
 const string=()=>{i++;while(i<content.length){if(content[i]==='\\'){i+=2;continue;}if(content[i++]==='"')return;}};
 while(true){space();if(content[i]==='}')break;const start=i;string();const key=JSON.parse(content.slice(start,i));space();i++;space();const valueStart=i;let depth=0;
  while(i<content.length){const ch=content[i];if(ch==='"'){string();continue;}if((ch===','||ch==='}')&&depth===0)break;if(ch==='{'||ch==='[')depth++;if(ch==='}'||ch===']')depth--;i++;}
  if(rows.has(key))throw Error('重複したJSONキーがあるため、安全に編集できません。');rows.set(key,{raw:content.slice(start,i),value:content.slice(valueStart,i).trim()});if(content[i]===','){i++;continue;}break;
 }
 return rows;
}
export function profileDraft(event?:Note):ProfileDraft{
 const rows=profileDocument(event?.content??'{}');return Object.fromEntries(PROFILE_FIELDS.map(key=>{const raw=rows.get(key)?.value,value=raw===undefined?undefined:JSON.parse(raw);return [key,typeof value==='string'?value:''];})) as ProfileDraft;
}
export function mergeProfile(base:Note|undefined,latest:Note|undefined,draft:ProfileDraft){
 const before=profileDocument(base?.content??'{}'),rows=profileDocument(latest?.content??'{}'),initial=profileDraft(base);let changed=false;
 for(const key of PROFILE_FIELDS){if(draft[key]===initial[key])continue;changed=true;const value=JSON.stringify(draft[key]);
  if(rows.get(key)?.value!==before.get(key)?.value&&rows.get(key)?.value!==value)throw Error(`${key}が他の端末で変更されています。戻って再度編集してください。`);
  if(key==='picture'&&draft[key]&&!shortenedUrl(draft[key]))throw Error('pictureにはHTTP/HTTPSのURLを入力してください。');
  if(key==='nip05'&&draft[key]&&!nip05Target(draft[key]))throw Error('nip05にはname@example.com形式の識別子を入力してください。');
  if(key==='lud16'&&draft[key]&&!lightningAddress(draft[key]))throw Error('Lightningアドレスはname@domain形式で、前後に空白を付けずに入力してください。');
  rows.set(key,{raw:JSON.stringify(key)+':'+value,value});
 }
 return {content:changed?'{'+[...rows.values()].map(row=>row.raw).join(',')+'}':latest?.content??'{}',tags:structuredClone(latest?.tags??[])};
}
