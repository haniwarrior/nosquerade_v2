import {relayTokens} from './relayTokens';
import type {BodyToken} from './body';

const valid=/^[\p{L}\p{N}_][\p{L}\p{N}\p{M}_]*$/u;
export function hashtagKey(value:string){
 const key=value.toLowerCase();
 return key.length<=128&&valid.test(key)?key:undefined;
}
export function hashRoute(path:string){
 if(!path.startsWith('/#')||path.length>1538)return;
 try{return hashtagKey(decodeURIComponent(path.slice(2)));}catch{return;}
}
export const hashtagPath=(key:string)=>'/#'+encodeURIComponent(key);

// Consume URLs even if the rich renderer leaves them as plain text.
function* matches(text:string){
 for(const match of text.matchAll(/\b[a-z][a-z0-9+.-]*:\/\/[^\s<>"'「」『』【】、。！？]+|#([\p{L}\p{N}\p{M}_]+)/giu)){
  if(!match[1])continue;
  const key=hashtagKey(match[1]);
  if(key)yield {index:match.index,text:match[0],key};
 }
}
export function hashtagTags(content:string){
 return Array.from(new Set(Array.from(matches(content),m=>m.key)),key=>['t',key]);
}
export function hashtagTokens(tokens:readonly BodyToken[],article?:{plain:string;mask:string}):BodyToken[]{
 let cursor=0;
 return relayTokens(tokens,article).flatMap((token):BodyToken[]=>{
  // Only URLs and text tokens can consume a literal hash.
  if(token.type==='url'&&article){
   const index=article.plain.indexOf(token.url,cursor);
   if(index>=0)cursor=index+token.url.length;
  }
  if(token.type!=='text'||!token.text.includes('#'))return [token];
  const start=article?article.plain.indexOf(token.text,cursor):0;
  if(start<0)return [token];
  cursor=start+token.text.length;
  const parts:BodyToken[]=[];let end=0;
  for(const m of matches(token.text)){
   if(article&&article.mask[start+m.index]!=='#')continue;
   if(m.index>end)parts.push({type:'text',text:token.text.slice(end,m.index)});
   parts.push({type:'text',text:m.text,hashtag:m.key});end=m.index+m.text.length;
  }
  if(end<token.text.length)parts.push({type:'text',text:token.text.slice(end)});
  return parts;
 });
}
