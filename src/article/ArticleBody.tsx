import {Hashtag} from '../components/Hashtag';
import {hashtagTokens} from '../post/hashtag';
import {ReferenceLink} from '../components/ReferenceLink';
import {articleReferences} from './references';
import {emojiText} from '../components/EmojiPreview';
import {MAX_BODY_EMOJI,MAX_BODY_TOKENS} from '../post/body';
import {ArticleEmoji,ProfileMention,useProfileNames} from '../components/PostBody';
import {QuotePreview} from '../components/QuotePreview';
import {ReferenceContext} from '../reference/context';
import type {BodyToken} from '../post/body';
import {createElement,Fragment,useContext,useLayoutEffect,useRef,type ReactNode} from 'react';
import {RelayLink,RelayText} from '../components/RelayLink';
import {publicRelay} from '../nostr/relayRoute';
import type {Note} from '../timeline/store';import {articleMarkdown,articleUrl,type MarkdownNode} from './markdown';import '../styles/article.css';
export default function ArticleBody({note,enabled=true}:{note:Note;enabled?:boolean}){const data=articleMarkdown(note),parsed=articleReferences(note),referenceUI=useContext(ReferenceContext),{names,request}=useProfileNames(enabled);
 const root=useRef<HTMLDivElement>(null);
 // Markdown indentation belongs to text. Reference surfaces use the article's
 // content rectangle, while their slots keep the original semantic/vertical flow.
 useLayoutEffect(()=>{const article=root.current;if(!article)return;const align=()=>{const bounds=article.getBoundingClientRect();for(const slot of article.querySelectorAll<HTMLElement>('.article-reference')){const surface=slot.firstElementChild as HTMLElement,offset=bounds.left-slot.getBoundingClientRect().left;const width=bounds.width+'px',left=offset+'px';if(surface.style.width!==width)surface.style.width=width;if(surface.style.left!==left)surface.style.left=left;}};align();const observer=new ResizeObserver(align);observer.observe(article);for(const slot of article.querySelectorAll('.article-reference'))observer.observe(slot);return ()=>observer.disconnect();},[note,referenceUI]);
 const budget={remaining:MAX_BODY_TOKENS};
 let images=0;
 type Piece={body:ReactNode;block?:boolean};
 // Lift Reference blocks out of phrasing containers (p/headings/emphasis).
 // Wrapping each text run keeps Markdown semantics without invalid div-in-p markup.
 function tokens(values:readonly BodyToken[]):Piece[]{return hashtagTokens(values).map((t,i)=>({block:t.type==='event'&&!!referenceUI&&!t.linkOnly,body:t.type==='profile'?<ProfileMention key={i} token={t} enabled={enabled} known={names[t.reference.pubkey]} request={request}/>:t.type==='event'?referenceUI&&!t.linkOnly?<div className="article-reference"><div className="post-reference-block article-reference__surface"><QuotePreview compact reference={t.reference} lookup={referenceUI.lookup} enabled={enabled} label="参照先"/></div></div>:<ReferenceLink reference={t.reference} origin={note.id}/>:t.type==='text'?t.relay?<RelayLink url={t.relay} text={t.text}/>:t.hashtag?<Hashtag tag={t.hashtag} text={t.text}/>:emojiText(t.text,budget):t.type==='url'?t.url:t.type==='emoji'?images++<MAX_BODY_EMOJI?<ArticleEmoji key={t.url} token={t} enabled={enabled}/>:':'+t.shortcode+':':''}));}
 function phrasing(nodes:MarkdownNode[],depth:number,nostr:boolean):Piece[]{if(depth>40)return [];return nodes.flatMap(n=>{
  if(['strong','em','del'].includes(n.type))return wrap(n.type,phrasing(n.tokens??[],depth+1,nostr));
  if(n.type==='link'){const relay=nostr&&publicRelay(n.href??'');if(relay)return [{body:<RelayLink url={relay} text={n.href!}/>}];const refs=nostr?parsed.nodes.get(n):undefined,url=articleUrl(n.href);return refs?tokens(refs):url?[{body:<a href={url} target="_blank" rel="noopener noreferrer">{elements(phrasing(n.tokens??[],depth+1,false))}</a>}]:phrasing(n.tokens??[],depth+1,false);}
  if(n.type==='codespan')return [{body:<code>{n.text??''}</code>}];if(n.type==='br')return [{body:<br/>}];
  if(n.type==='html'||n.type==='def')return [];
  if(n.type==='image'){const url=articleUrl(n.href,true);return [{body:url?<img src={url} alt={n.text??''} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={e=>{e.currentTarget.hidden=true;}}/>:<span>{n.text??''}</span>}];}
  return n.tokens?phrasing(n.tokens,depth+1,nostr):nostr&&parsed.nodes.has(n)?tokens(parsed.nodes.get(n)!):[{body:n.text??''}];
 });}
 function elements(pieces:Piece[]):ReactNode{return pieces.map((p,i)=><Fragment key={i}>{p.body}</Fragment>);}
 function wrap(tag:string,pieces:Piece[],className?:string):Piece[]{const out:Piece[]=[];let run:ReactNode[]=[];const flush=()=>{if(run.some(v=>typeof v!=='string'||v.trim()))out.push({body:createElement(tag,className?{className}:null,...run)});run=[];};for(const p of pieces){if(p.block){flush();out.push(p);}else run.push(p.body);}flush();return out;}
 function flow(tag:string,nodes:MarkdownNode[],depth:number,nostr:boolean):ReactNode{const pieces=phrasing(nodes,depth+1,nostr),split=pieces.some(p=>p.block);return split?<div className="article-flow">{elements(wrap(tag,pieces,'article-flow__text'))}</div>:createElement(tag,null,elements(pieces));}

 // A full-width reference row avoids drawing over neighbouring table cells.
 function tableRows(cells:{tokens:MarkdownNode[]}[],header:boolean,depth:number):ReactNode{const rows:ReactNode[]=[],tag=header?'th':'td',pieces=cells.map(cell=>phrasing(cell.tokens,depth+1,true));if(!pieces.some(values=>values.some(piece=>piece.block)))return <tr>{pieces.map((values,i)=>createElement(tag,{key:i},elements(values)))}</tr>;let runs:ReactNode[][]=cells.map(()=>[]);const flush=()=>{if(runs.some(run=>run.some(v=>typeof v!=='string'||v.trim())))rows.push(<tr key={rows.length}>{runs.map((run,i)=>createElement(tag,{key:i},...run))}</tr>);runs=cells.map(()=>[]);};pieces.forEach((values,i)=>{for(const piece of values){if(piece.block){flush();rows.push(<tr key={rows.length}>{createElement(tag,{colSpan:cells.length,className:'article-table__reference-cell'},piece.body)}</tr>);}else runs[i].push(piece.body);}});flush();return rows;}

 function render(nodes:MarkdownNode[],depth=0,nostr=true):ReactNode{if(depth>40)return null;return nodes.map((n,i)=>{const child=()=>render(n.tokens??[],depth+1,nostr),text=n.text??'';let body:ReactNode;
 switch(n.type){
 case 'html':case 'def':case 'space':return null;
 case 'heading':body=flow('h'+Math.min(6,Math.max(1,n.depth??1)),n.tokens??[],depth,nostr);break;
 case 'paragraph':body=flow('p',n.tokens??[],depth,nostr);break;
 case 'strong':case 'em':case 'del':body=elements(phrasing([n],depth,nostr));break;
 case 'blockquote':body=<blockquote>{child()}</blockquote>;break;case 'br':body=<br/>;break;case 'hr':body=<hr/>;break;
 case 'code':body=<pre><code>{text}</code></pre>;break;case 'codespan':body=<code>{text}</code>;break;
 case 'list':{const items=n.items?.map((item,j)=><li key={j}>{render(item.tokens??[],depth+1)}</li>);body=n.ordered?<ol start={Number(n.start)||1}>{items}</ol>:<ul>{items}</ul>;break;}
 case 'link':case 'image':body=elements(phrasing([n],depth,nostr));break;
 case 'table':body=<div className="article-table"><table><thead>{n.header&&tableRows(n.header,true,depth)}</thead><tbody>{n.rows?.map((row,j)=><Fragment key={j}>{tableRows(row,false,depth)}</Fragment>)}</tbody></table></div>;break;
 default:body=elements(phrasing([n],depth,nostr));
 }return <Fragment key={i}>{body}</Fragment>;});}
 return <div ref={root} className="article-body">{data.title&&<h1><RelayText text={data.title}/></h1>}{data.tokens.length?render(data.tokens):<p><RelayText text={data.plain}/></p>}</div>;
}
