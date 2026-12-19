import {npub} from '../account/nip07';
import {profileOccurrences,shortNpub} from '../post/body';
import {profileLabel,type ProfileInfo} from '../profile/data';

export interface Range {start:number;end:number}
export interface DraftMention extends Range {id:number;pubkey:string;text:string}

// Textarea offsets and slice both count UTF-16 code units.
export function trackMentions(old:string,next:string,items:readonly DraftMention[],edit?:Range){
 if(!items.length)return items;
 const delta=next.length-old.length;
 let left=0,right=old.length;
 if(edit&&edit.start>=0&&edit.end>=edit.start&&edit.end<=old.length&&edit.end+delta>=edit.start&&
    next.startsWith(old.slice(0,edit.start))&&next.endsWith(old.slice(edit.end))){
  left=edit.start;right=edit.end;
 }else{
  // Without a reliable beforeinput range (history, IME), keep only spans
  // outside every possible single replacement, including repeated text.
  if(old===next)return items;
  while(left<Math.min(old.length,next.length)&&old[left]===next[left])left++;
  while(right>Math.max(0,-delta)&&old[right-1]===next[right+delta-1])right--;
  const removed=Math.max(0,-delta);
  [left,right]=[Math.min(left,right-removed),Math.max(right,left+removed)];
 }
 return items.flatMap(m=>m.end<=left?[m]:m.start>=right?[{...m,start:m.start+delta,end:m.end+delta}]:[]);
}

export function insertAt(draft:string,items:readonly DraftMention[],range:Range,id:number,pubkey:string,info?:ProfileInfo){
 const before=draft.slice(0,range.start),after=draft.slice(range.end);
 const label=profileLabel(info),text=label?'@'+label:shortNpub(pubkey);
 const next=before+text+after;
 const item={id,pubkey,text,start:range.start,end:range.start+text.length};
 const itemsAfter=[...trackMentions(draft,next,items,range),item].sort((a,b)=>a.start-b.start);
 const result=separateMentions(next,itemsAfter);
 const inserted=result.mentions.find(m=>m.id===id)!;
 const trailing=result.draft[inserted.end]===' '&&!after.startsWith(' ');
 return {...result,caret:inserted.end+Number(trailing)};
}

// Only separate boundaries at which the body tokenizer would join a URI
// to adjacent text. Recheck on send in case later edits removed a separator.
export function separateMentions(draft:string,items:readonly DraftMention[]){
 let offset=0,result='';
 const mentions:DraftMention[]=[];
 for(const m of items){
  const gap=draft.slice(offset,m.start);
  if(offset&&/^[a-z0-9]/i.test(gap))result+=' ';
  result+=gap;
  if((offset&&gap==='')||/[\w/:]$|(?<![\w/:])[a-z][a-z0-9+.-]*:\/\/[^\s<>"'「」『』【】、。！？]*$/i.test(gap))result+=' ';
  const start=result.length;
  result+=draft.slice(m.start,m.end);
  mentions.push({...m,start,end:result.length});
  offset=m.end;
 }
 const tail=draft.slice(offset);
 if(offset&&/^[a-z0-9]/i.test(tail))result+=' ';
 result+=tail;
 return {draft:result,mentions:result===draft?items:mentions};
}

export function wireDraft(draft:string,items:readonly DraftMention[]){
 if(!items.length)return draft;
 let offset=0,content='';
 const positions=new Map<number,string>();
 for(const m of items){
  if(m.start<offset||draft.slice(m.start,m.end)!==m.text)return;
  content+=draft.slice(offset,m.start);
  positions.set(content.length,m.pubkey);
  content+='nostr:'+npub(m.pubkey);
  offset=m.end;
 }
 content+=draft.slice(offset);
 for(const {index,reference} of profileOccurrences({content})){
  if(positions.get(index)===reference.pubkey)positions.delete(index);
 }
 return positions.size?undefined:content;
}

export function extraMentionTags(tags:readonly (readonly string[])[],items:readonly DraftMention[]){
 const seen=new Set(tags.filter(t=>t[0]==='p').map(t=>t[1]));
 const result:string[][]=[];
 for(const {pubkey} of items)if(!seen.has(pubkey)){seen.add(pubkey);result.push(['p',pubkey]);}
 return result;
}
