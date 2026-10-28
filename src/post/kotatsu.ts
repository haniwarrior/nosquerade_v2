import {createContext} from 'react';
import type {BodyToken} from './body';
export const KotatsuContext=createContext(false);
// Exact display strings from the read-only legacy src/ui/kotatsu.js.
export const KOTATSU_VARIANTS = [
  '/￣￣\\*-ω-) <',
  '/￣￣\\*-ω-)ﾉ <',
  '/￣￣\\ε:) <',
  '/￣￣\\•ω•) <',
  '/￣￣\\•ω•)و <',
  '/￣￣\\_˙³˙)_ <',
  '/￣￣\\ε¦) .｡o(',
  '/￣￣\\੭ ˙ᗜ˙)੭ <',
  '/￣￣\\ᐛ) <',
  '/￣￣\\´ω`) <',
  '/￣￣\\³ω³) .｡o('
];
/** Stable pseudo-random selection, independent of render order and resolved names. */
export function kotatsuVariant(id:string,line:number):string{
 let hash=2166136261;for(const ch of `${id}:${line}`)hash=Math.imul(hash^ch.charCodeAt(0),16777619);return KOTATSU_VARIANTS[(hash>>>0)%KOTATSU_VARIANTS.length];
}
/** Split only text tokens at original line breaks; URL/profile/emoji tokens stay atomic. */
export function kotatsuLines(source:readonly BodyToken[]){
 const tokens:BodyToken[]=[],prefixes=new Map<number,number>();let line=0,start=0,nonblank=false;
 const finish=()=>{if(nonblank)prefixes.set(start,line);line++;start=tokens.length;nonblank=false;};
 for(const token of source){
  if(token.type!=='text'){tokens.push(token);nonblank=true;continue;}
  for(const text of token.text.match(/[^\n]*\n|[^\n]+$/g)??[]){tokens.push({...token,text});if(/\S/.test(text))nonblank=true;if(text.endsWith('\n'))finish();}
 }
 if(nonblank)prefixes.set(start,line);
 return {tokens,prefixes};
}
