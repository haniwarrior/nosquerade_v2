import type {Note} from '../timeline/store';
import {isExpired} from 'rx-nostr';
export interface ArticleAddress {pubkey:string;identifier:string}
export type ArticleMode='latest'|'fixed';
export const addressKey=(a:ArticleAddress)=>`30023:${a.pubkey}:${a.identifier}`;
export function parseArticleAddress(value:unknown):ArticleAddress|undefined{
 if(typeof value!=='string'||value.length>1100||/[\u0000-\u001f\u007f]/.test(value))return;
 const m=/^30023:([0-9a-f]{64}):(.*)$/.exec(value);return m&&m[2].length<=1024?{pubkey:m[1],identifier:m[2]}:undefined;
}
export function articleAddress(event:Note):ArticleAddress|undefined{
 if(event.kind!==30023||!Array.isArray(event.tags))return;const ds=event.tags.filter(t=>t[0]==='d');if(ds.length!==1||ds[0].length!==2)return;
 return parseArticleAddress(`30023:${event.pubkey}:${ds[0][1]}`);
}
export const validArticle=(event:Note)=>!!articleAddress(event)&&!isExpired(event);
export const matchesAddress=(event:Note,address:ArticleAddress)=>{const actual=articleAddress(event);return !!actual&&actual.pubkey===address.pubkey&&actual.identifier===address.identifier;};
export const latestArticle=(a:Note|undefined,b:Note)=>!a||b.created_at>a.created_at||b.created_at===a.created_at&&b.id<a.id?b:a;
export function articleTitle(event:Note){const ts=event.tags.filter(t=>t[0]==='title');if(ts.length!==1||ts[0].length!==2)return;const text=ts[0][1].trim();return text&&text.length<=512&&!/[\u0000-\u001f\u007f]/.test(text)?text:undefined;}
