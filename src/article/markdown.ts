import {safeRelayHint} from '../nostr/relayHint';
import {Lexer} from 'marked';
import type {Note} from '../timeline/store';
import {articleTitle} from './data';
// One immutable parse per bounded event object; no HTML compilation or DOM injection.
export interface MarkdownNode {type:string;text?:string;raw?:string;href?:string;title?:string;tokens?:MarkdownNode[];items?:MarkdownNode[];depth?:number;ordered?:boolean;start?:number;header?:{tokens:MarkdownNode[]}[];rows?:{tokens:MarkdownNode[]}[][]}
const cache=new WeakMap<Note,{tokens:MarkdownNode[];plain:string;title?:string}>();
function plain(nodes:MarkdownNode[],depth=0,mask=false):string{
 if(depth>40)return '';return nodes.map(n=>{
 if(mask&&['code','codespan','escape','image','link'].includes(n.type))return plain([n],depth).replace(/#|w(?=ss:\/\/)/gi,'_');
 switch(n.type){
 case 'html':case 'def':return '';
 case 'space':case 'br':case 'hr':return '\n';
 case 'image':return n.text?'[画像: '+n.text+']':'';
 case 'code':case 'codespan':case 'escape':return n.text??'';
 case 'link':{const label=n.tokens?plain(n.tokens,depth+1,mask):n.text??'';return label+(n.href&&label!==n.href?' ('+n.href+')':'');}
 case 'list':return (n.items??[]).map((item,i)=>(n.ordered?`${(Number(n.start)||1)+i}. `:'• ')+plain(item.tokens??[],depth+1,mask)).join('\n')+'\n';
 case 'table':return [...(n.header?[n.header]:[]),...(n.rows??[])].map(row=>row.map(c=>plain(c.tokens,depth+1,mask)).join(' | ')).join('\n')+'\n';
 default:{const text=n.tokens?plain(n.tokens,depth+1,mask):n.text??'';return ['heading','paragraph','blockquote'].includes(n.type)?text+'\n\n':text;}
 }}).join('');
}
export function articleMarkdown(event:Note){const known=cache.get(event);if(known)return known;let tokens:MarkdownNode[]=[];
 try{tokens=Lexer.lex(event.content,{gfm:true}) as unknown as MarkdownNode[];}catch{/* Safe plain fallback, never HTML. */}
 const result={tokens,plain:tokens.length?plain(tokens).trim():event.content,title:articleTitle(event)};cache.set(event,result);return result;
}
export function articleUrl(value:unknown,image=false):string|undefined{if(typeof value!=='string'||value.length>8192||/[\\\u0000-\u0020\u007f]/.test(value))return;try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)&&!!u.hostname&&(!image||!!safeRelayHint('wss://'+u.host))&&!u.username&&!u.password?u.href:undefined;}catch{return;}}

// Compact article cards flatten Markdown before PostBody. Keep an equal-length
// mask so code, image labels and link text never acquire a second link.
export function articleTagMask(event:Note){
 const {tokens}=articleMarkdown(event);
 return plain(tokens,0,true).trim();
}
