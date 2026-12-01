import {referenceKey,selfReference} from '../post/coordinate';
import {uniqueMentionReferences} from '../post/mention';
import {bodyDisplayTokens,MAX_BODY_PROFILES,MAX_BODY_TOKENS,type BodyToken,type ProfileReference} from '../post/body';
import {MAX_REFERENCES} from '../post/reference';
import type {DisplayReference} from '../post/coordinate';
import type {Note} from '../timeline/store';
import {articleMarkdown,type MarkdownNode} from './markdown';
const cache=new WeakMap<Note,{nodes:WeakMap<MarkdownNode,readonly BodyToken[]>;references:readonly DisplayReference[];mentions:readonly ProfileReference[]}>();
const raw=(t:BodyToken)=>t.type==='event'?t.raw:t.type==='profile'?t.fallback:t.type==='text'?t.text:'';
/** Walk eligible AST leaves, never code, HTML, image URLs, or ordinary Markdown links. */
export function articleReferences(note:Note){
 const known=cache.get(note);if(known)return known;
 const leaves:{node:MarkdownNode;tokens:readonly BodyToken[]}[]=[],constraints=new Map<string,{authors:Set<string>;kinds:Set<number>}>();
 function walk(nodes:MarkdownNode[],depth=0){if(depth>40)return;for(const node of nodes){
  if(['code','codespan','html','image','def'].includes(node.type))continue;
  if(node.type==='link'){
   const tokens=bodyDisplayTokens(note,node.href??'');if(tokens.length===1&&['event','profile'].includes(tokens[0].type))leaves.push({node,tokens});continue;
  }
  if(node.tokens)walk(node.tokens,depth+1);
  else if(node.type==='text'||node.type==='escape')leaves.push({node,tokens:bodyDisplayTokens(note,node.text??'')});
  if(node.items)for(const item of node.items)walk(item.tokens??[],depth+1);
  if(node.header)for(const cell of node.header)walk(cell.tokens,depth+1);
  if(node.rows)for(const row of node.rows)for(const cell of row)walk(cell.tokens,depth+1);
 }}
 walk(articleMarkdown(note).tokens);
 for(const {tokens} of leaves)for(const t of tokens)if(t.type==='event'){const c=constraints.get(referenceKey(t.reference))??{authors:new Set<string>(),kinds:new Set<number>()};if(t.reference.expectedAuthor)c.authors.add(t.reference.expectedAuthor);if(t.reference.expectedKind!==undefined)c.kinds.add(t.reference.expectedKind);constraints.set(referenceKey(t.reference),c);}
 const nodes=new WeakMap<MarkdownNode,readonly BodyToken[]>(),refs=new Map<string,DisplayReference>(),mentions:ProfileReference[]=[];let profiles=0,count=0;
 for(const leaf of leaves){const tokens=leaf.tokens.map((t):BodyToken=>{
  // Non-Nostr text and URLs remain under the Markdown renderer's control.
  if(t.type!=='event'&&t.type!=='profile')return t;
  if(t.type==='event'){const c=constraints.get(referenceKey(t.reference))!;if(selfReference(t.reference,note)||c.authors.size>1||c.kinds.size>1)return {type:'text',text:t.raw};}
  if(++count>MAX_BODY_TOKENS)return t.type==='event'?{...t,linkOnly:true}:{type:'text',text:raw(t)};
  if(t.type==='profile'){if(++profiles<=MAX_BODY_PROFILES){mentions.push(t.reference);return t;}return {type:'text',text:t.fallback};}
  const c=constraints.get(referenceKey(t.reference))!;
  if(selfReference(t.reference,note)||c.authors.size>1||c.kinds.size>1)return {type:'text',text:t.raw};
  if(t.linkOnly||!refs.has(referenceKey(t.reference))&&refs.size>=MAX_REFERENCES)return {...t,linkOnly:true};
  const duplicate=refs.has(referenceKey(t.reference));let ref=refs.get(referenceKey(t.reference));if(!ref){ref={...t.reference};refs.set(referenceKey(ref),ref);}else{ref.relayHint??=t.reference.relayHint;ref.expectedAuthor??=t.reference.expectedAuthor;ref.expectedKind??=t.reference.expectedKind;}
  return {...t,reference:ref,linkOnly:duplicate};
 });nodes.set(leaf.node,tokens);}
 const result={nodes,references:[...refs.values()],mentions:uniqueMentionReferences(mentions)};cache.set(note,result);return result;
}
