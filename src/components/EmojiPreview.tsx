import emojiRegex from 'emoji-regex';
import {unicodeEmoji} from '../reaction/events';
import {createContext,type ReactNode,useLayoutEffect,useRef,useState,type ComponentPropsWithRef,type PointerEvent,type RefObject} from 'react';
import {createPortal} from 'react-dom';
import {ReactionPress} from '../reaction/press';

import type {CustomEmoji} from '../emoji/data';
export function EmojiImage({emoji,fallback}:{emoji:CustomEmoji;fallback?:boolean}){const [failed,setFailed]=useState(false);return failed&&fallback?<span className="emoji-set__code">:{emoji.shortcode}:</span>:failed?<span className="custom-emoji-unavailable" role="img" aria-label={`:${emoji.shortcode}:（画像を読み込めません）`}/>:<img className="custom-emoji-image" src={emoji.url} alt={`:${emoji.shortcode}:`} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>;}

export const ReceivedEmoji=createContext(false);
type Picker={container:RefObject<HTMLElement|null>;viewport:RefObject<HTMLElement|null>};
type Target={cell:HTMLElement;unicode?:string;emoji?:CustomEmoji};
type Preview=Target & {src?:string;alt?:string;left:number;top:number;width:number;height:number;touch:boolean};

// Only the current hover or pending long press owns document listeners.
const failedSources=new WeakSet<HTMLImageElement>();
let closeActive:(()=>void)|undefined;
export function useEmojiPreview(picker?:Picker){
 const [preview,setPreview]=useState<Preview|null>(null);
 const layer=useRef<HTMLSpanElement>(null);
 const active=useRef<AbortController|null>(null);
 const pending=useRef<Target|null>(null);
 const [press]=useState(()=>new ReactionPress(()=>{
  if(pending.current)show(pending.current,true);
 }));
 function release(){
  active.current?.abort();
  active.current=null;
  pending.current=null;
 }
 function dismiss(){
  if(pending.current)press.cancel();
  release();
  setPreview(null);
 }
 useLayoutEffect(()=>()=>{press.cancel();release();},[press]);
 function begin(cell:HTMLElement){
  closeActive?.();
  const controller=active.current=new AbortController();
  const {signal}=controller;
  closeActive=dismiss;
  signal.onabort=()=>{if(closeActive===dismiss)closeActive=undefined;};
  window.addEventListener('scroll',dismiss,{capture:true,signal});
  for(const type of ['resize','blur','pagehide','popstate'])window.addEventListener(type,dismiss,{signal});
  for(const type of ['resize','scroll'])window.visualViewport?.addEventListener(type,dismiss,{signal});
  cell.closest('dialog')?.addEventListener('close',dismiss,{signal});
  document.addEventListener('visibilitychange',dismiss,{signal});
 }
 function show({cell,unicode,emoji}:Target,touchPreview=false){
  const image=cell.querySelector('img');
  if(!cell.isConnected||(!unicode&&!picker&&(!image?.naturalWidth||!image.currentSrc||failedSources.has(image))))return;
  const outer=picker?.container.current?.getBoundingClientRect(),bounds=picker?.viewport.current?.getBoundingClientRect(),r=cell.getBoundingClientRect(),vv=window.visualViewport;
  const style=getComputedStyle(cell),safe=(edge:string)=>Math.max(8,parseFloat(style.getPropertyValue('--emoji-preview-safe-'+edge))||0);
  const fixed=!picker||touchPreview;
  const left=Math.max(bounds?.left??-Infinity,(vv?.offsetLeft??0)+safe('left'));
  const right=Math.min(bounds?.right??Infinity,(vv?.offsetLeft??0)+(vv?.width??innerWidth)-safe('right'));
  const top=Math.max(fixed?-Infinity:bounds!.top,(vv?.offsetTop??0)+safe('top'));
  const bottom=Math.min(fixed?Infinity:bounds!.bottom,(vv?.offsetTop??0)+(vv?.height??innerHeight)-safe('bottom'));
  const above=r.top-8-top,below=bottom-r.bottom-8;
  // Scale the short side to 128px when possible, then fit both dimensions.
  const ratio=image?.naturalHeight&&image.naturalWidth?image.naturalWidth/image.naturalHeight:1;
  const availableHeight=picker?bottom-top:Math.max(above,below);
  const imageHeight=Math.min(128/Math.min(1,ratio),(right-left-16)/ratio,availableHeight-16);
  if(imageHeight<=0)return;
  const width=imageHeight*ratio+16,height=imageHeight+16;
  const x=Math.max(left,Math.min(right-width,(r.left+r.right-width)/2));
  const y=Math.max(top,Math.min(bottom-height,above>=height||(picker&&touchPreview)?r.top-height-8:r.bottom+8));
  if(!touchPreview)begin(cell);
  setPreview({cell,unicode,emoji,src:image?.currentSrc||image?.src,alt:image?.alt,
   left:fixed?x:x-outer!.left,top:fixed?y:y-outer!.top,width,height,touch:touchPreview});
 }
 const topLayer=!picker&&typeof HTMLElement!=='undefined'&&'showPopover' in HTMLElement.prototype;
 useLayoutEffect(()=>{
  const el=layer.current;
  if(!topLayer||!preview||!el?.isConnected)return;
  el.showPopover();
  return ()=>{if(el.isConnected)el.hidePopover();};
 },[preview,topLayer]);
 function bind(unicode?:string,emoji?:CustomEmoji){
  return {
   onPointerEnter(e:PointerEvent<HTMLElement>){
    if(e.pointerType==='mouse'&&!e.buttons)show({cell:e.currentTarget,unicode,emoji});
   },
   onPointerLeave:dismiss,
   onPointerDown(e:PointerEvent<HTMLElement>){
    dismiss();
    if(e.button!==0||!e.isPrimary)return;
    if(e.pointerType==='touch'||e.pointerType==='pen'){
     begin(e.currentTarget);
     pending.current={cell:e.currentTarget,unicode,emoji};
     press.down(e.pointerId,e.clientX,e.clientY);
    }else press.suppress=false;
   },
   onPointerMove(e:PointerEvent<HTMLElement>){
    if(!pending.current)return;
    press.move(e.pointerId,e.clientX,e.clientY);
    if(!press.active)dismiss();
   },
   onPointerUp(){press.up();pending.current=null;dismiss();},
   onPointerCancel:dismiss,
   onContextMenu:(e:React.MouseEvent)=>e.preventDefault(),
   onClickCapture(e:React.MouseEvent){
    if(e.detail&&press.suppress){e.preventDefault();e.stopPropagation();}
   }
  };
 }
 const popup=preview&&<span ref={layer} popover={topLayer?'manual':undefined}
  className={'custom-emoji-preview'+(preview.touch?' custom-emoji-preview--touch':'')+(!picker?' custom-emoji-preview--fixed':'')}
  aria-hidden="true" style={{left:preview.left,top:preview.top,width:preview.width,height:preview.height}}>
  {preview.unicode?<span style={{fontSize:(preview.height-16)*.8}}>{preview.unicode}</span>:
   picker&&preview.emoji?<EmojiImage key={preview.emoji.url} emoji={preview.emoji}/>:<img className="custom-emoji-image" src={preview.src} alt={preview.alt} decoding="async" referrerPolicy="no-referrer" onError={()=>{
    const original=preview.cell.querySelector('img');
    if(original&&original.currentSrc===preview.src)failedSources.add(original);
    dismiss();
   }}/>}
 </span>;
 return {bind,dismiss,show,press,popup:preview&&!picker&&!topLayer?createPortal(popup,preview.cell.closest('dialog')??document.body):popup};
}

export function PreviewSpan({unicode,children,...props}:ComponentPropsWithRef<'span'>&{unicode?:string}){
 const {bind,popup}=useEmojiPreview();
 return <><span {...props} data-emoji-preview="" {...bind(unicode)}>{children}</span>{popup}</>;
}

const graphemes=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):undefined;

// Preserve the original text outside complete emoji, including whitespace and punctuation.
export function emojiText(text:string,budget:{remaining:number}):ReactNode{
 if(!budget.remaining||!emojiRegex().test(text))return text;
 const parts:ReactNode[]=[];
 const segments=graphemes?.segment(text);
 let start=0;
 for(const match of text.matchAll(emojiRegex())){
  const index=match.index;
  if(index<start)continue;
  const cluster=segments?.containing(index);
  const value=cluster?.segment??match[0];
  if(cluster&&cluster.index!==index||!unicodeEmoji(value))continue;
  if(index>start)parts.push(text.slice(start,index));
  parts.push(<PreviewSpan key={index+value} unicode={value}>{value}</PreviewSpan>);
  start=index+value.length;
  if(!--budget.remaining)break;
 }
 if(!start)return text;
 if(start<text.length)parts.push(text.slice(start));
 return parts;
}
