import type {BodyToken} from './body';
export interface BodyCut {index:number;offset:number}
export interface BodyPiece {token:BodyToken;index:number;text?:string}
export const FOLD_CONTROL_HEIGHT=32;
export function foldBudget(height:number,viewport:number){
  if(!(viewport>0)||height<=viewport/2)return;
  const max=viewport/3,available=Math.max(0,max-FOLD_CONTROL_HEIGHT);
  return {max,head:available*.6,tail:available*.4};
}
/** Slices token text, never serialized HTML or event content. Non-text tokens are atomic. */
export function bodyPieces(tokens:readonly BodyToken[],start:BodyCut={index:0,offset:0},end:BodyCut={index:tokens.length,offset:0}):BodyPiece[]{
  const pieces:BodyPiece[]=[];
  for(let i=start.index;i<tokens.length&&i<=end.index;i++){
    if(i===end.index&&end.offset===0)break;
    const token=tokens[i];
    if(token.type==='text'){
      const text=token.text.slice(i===start.index?start.offset:0,i===end.index?end.offset:undefined);
      if(text)pieces.push({token,index:i,text});
    }else pieces.push({token,index:i});
  }
  return pieces;
}
const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):undefined;
function boundary(text:string,offset:number,ceil:boolean){
  if(offset<=0||offset>=text.length)return offset;
  const segment=segmenter?.segment(text).containing(offset);
  if(segment)return segment.index===offset?offset:segment.index+(ceil?segment.segment.length:0);
  return /[\uDC00-\uDFFF]/.test(text[offset])?offset+(ceil?1:-1):offset;
}
/** At most two logarithmic Range searches per text token crossing a cut, not per-character DOM. */
export function lineCut(element:HTMLElement,tokens:readonly BodyToken[],y:number,tail=false):BodyCut{
  let head:BodyCut={index:0,offset:0};
  for(const span of element.querySelectorAll<HTMLElement>('[data-body-token]')){
    if(span.closest('.post-body')!==element.closest('.post-body'))continue;
    const index=Number(span.dataset.bodyToken),token=tokens[index];if(!token)continue;
    const rect=span.getBoundingClientRect();
    if(!tail&&rect.bottom<=y+.25){head={index:index+1,offset:0};continue;}
    if(tail&&rect.top>=y-.25)return {index,offset:0};
    if(!tail&&rect.top>y)return head;
    if(tail&&rect.bottom<y)continue;
    if(token.type!=='text'||span.firstChild?.nodeType!==Node.TEXT_NODE){if(tail)continue;return head;}
    const node=span.firstChild as Text,text=node.data,range=document.createRange();let lo=0,hi=text.length;
    while(lo<hi){
      const mid=tail?Math.floor((lo+hi)/2):Math.ceil((lo+hi)/2);
      range.setStart(node,tail?mid:0);range.setEnd(node,tail?text.length:mid);
      const r=range.getBoundingClientRect(),fits=tail?mid===text.length||r.top>=y-.25:r.bottom<=y+.25;
      if(tail){if(fits)hi=mid;else lo=mid+1;}else {if(fits)lo=mid;else hi=mid-1;}
    }
    const offset=boundary(text,lo,tail);range.detach();
    if(tail&&offset===text.length)continue;
    return {index,offset};
  }
  return tail?{index:tokens.length,offset:0}:head;
}
