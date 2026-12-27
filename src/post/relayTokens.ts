import {publicRelay} from '../nostr/relayRoute';
import type {BodyToken} from './body';

// Consume other schemes as a whole so a nested URL cannot become a link.
const links=/(?<![\w/:@])([a-z][a-z0-9+.-]*):\/\/[^\s<>"'「」『』【】、。！？（）［］，]+/gi;
export function relayTokens(tokens:readonly BodyToken[],article?:{plain:string;mask:string}):BodyToken[]{
 let cursor=0,budget=128;
 return tokens.flatMap((t):BodyToken[]=>{
  if(t.type!=='text'||t.hashtag||!budget||!/wss:\/\//i.test(t.text))return [t];
  const start=article?article.plain.indexOf(t.text,cursor):0;
  if(start<0)return [t];
  cursor=start+t.text.length;
  const parts:BodyToken[]=[];
  let end=0;
  for(const m of t.text.matchAll(links)){
   if(m[1].toLowerCase()!=='wss'||article&&article.mask[start+m.index]!==m[0][0])continue;
   const raw=m[0].replace(/[.,;!)}\]]+$/g,'')
    .replace(/^(wss:\/\/[a-z0-9.-]+(?::\d+)?)[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]+$/iu,'$1');
   const relay=publicRelay(raw);
   if(!relay)continue;
   if(m.index>end)parts.push({type:'text',text:t.text.slice(end,m.index)});
   parts.push({type:'text',text:raw,relay});
   end=m.index+raw.length;
   if(!--budget)break;
  }
  if(!end)return [t];
  if(end<t.text.length)parts.push({type:'text',text:t.text.slice(end)});
  return parts;
 });
}
