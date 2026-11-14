import {articleReferences} from './references';
import {ProfileMention,useProfileNames} from '../components/PostBody';
import {QuotePreview} from '../components/QuotePreview';
import {ReferenceContext} from '../reference/context';
import type {BodyToken} from '../post/body';
import {createElement,Fragment,useContext,type ReactNode} from 'react';
import type {Note} from '../timeline/store';import {articleMarkdown,articleUrl,type MarkdownNode} from './markdown';import '../styles/article.css';
export default function ArticleBody({note,enabled=true}:{note:Note;enabled?:boolean}){const data=articleMarkdown(note),parsed=articleReferences(note),referenceUI=useContext(ReferenceContext),{names,request}=useProfileNames(enabled);
 function tokens(values:readonly BodyToken[]):ReactNode{return values.map((t,i)=><Fragment key={i}>{t.type==='profile'?<ProfileMention token={t} enabled={enabled} known={names[t.reference.pubkey]} request={request}/>:t.type==='event'?referenceUI?<span className="article-reference"><QuotePreview inline compact reference={t.reference} lookup={referenceUI.lookup} enabled={enabled} label="参照先"/></span>:<span>📎 {t.reference.id.slice(0,8)}…{t.reference.id.slice(-6)}</span>:t.type==='text'?t.text:t.type==='url'?t.url:t.type==='emoji'?':'+t.shortcode+':':''}</Fragment>);}

 function render(nodes:MarkdownNode[],depth=0,nostr=true):ReactNode{if(depth>40)return null;return nodes.map((n,i)=>{const child=()=>render(n.tokens??[],depth+1,nostr),text=n.text??'';let body:ReactNode;
 switch(n.type){
 case 'html':case 'def':case 'space':return null;
 case 'heading':body=createElement('h'+Math.min(6,Math.max(1,n.depth??1)),null,child());break;
 case 'paragraph':body=<p>{child()}</p>;break;
 case 'strong':body=<strong>{child()}</strong>;break;case 'em':body=<em>{child()}</em>;break;case 'del':body=<del>{child()}</del>;break;
 case 'blockquote':body=<blockquote>{child()}</blockquote>;break;case 'br':body=<br/>;break;case 'hr':body=<hr/>;break;
 case 'code':body=<pre><code>{text}</code></pre>;break;case 'codespan':body=<code>{text}</code>;break;
 case 'list':{const items=n.items?.map((item,j)=><li key={j}>{render(item.tokens??[],depth+1)}</li>);body=n.ordered?<ol start={Number(n.start)||1}>{items}</ol>:<ul>{items}</ul>;break;}
 case 'link':{const refs=nostr?parsed.nodes.get(n):undefined,url=articleUrl(n.href);body=refs?tokens(refs):url?<a href={url} target="_blank" rel="noopener noreferrer">{render(n.tokens??[],depth+1,false)}</a>:render(n.tokens??[],depth+1,false);break;}
 case 'image':{const url=articleUrl(n.href,true);body=url?<img src={url} alt={text} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={e=>{e.currentTarget.hidden=true;}}/>:<span>{text}</span>;break;}
 case 'table':body=<div className="article-table"><table><thead><tr>{n.header?.map((c,j)=><th key={j}>{render(c.tokens,depth+1)}</th>)}</tr></thead><tbody>{n.rows?.map((row,j)=><tr key={j}>{row.map((c,k)=><td key={k}>{render(c.tokens,depth+1)}</td>)}</tr>)}</tbody></table></div>;break;
 default:body=n.tokens?child():nostr&&parsed.nodes.has(n)?tokens(parsed.nodes.get(n)!):text;
 }return <Fragment key={i}>{body}</Fragment>;});}
 return <div className="article-body">{data.title&&<h1>{data.title}</h1>}{data.tokens.length?render(data.tokens):<p>{data.plain}</p>}</div>;
}
