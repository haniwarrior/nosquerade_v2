import {reactionChoice,type CustomReaction} from '../reaction/events';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {currentKeyboard,focusForInput,modalFocusInput} from '../detail/focus';
import {unicodeEmoji} from '../reaction/events';
import '../styles/emoji-picker.css';
const EMPTY_CUSTOM:readonly CustomReaction[]=[];
export function EmojiPickerModal({opener,onSelect,onClose,onAcquire,onRelease,custom=EMPTY_CUSTOM}:{custom?:readonly CustomReaction[];opener:HTMLElement;onSelect:(emoji:string)=>void;onClose:()=>void;onAcquire:()=>void;onRelease:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),host=useRef<HTMLDivElement>(null),close=useRef<HTMLButtonElement>(null),[error,setError]=useState(false);
 useLayoutEffect(()=>{
  const el=dialog.current!,input=modalFocusInput(el,currentKeyboard()),y=scrollY,owns=document.body.style.position!=='fixed',saved={position:document.body.style.position,top:document.body.style.top,width:document.body.style.width,overflow:document.body.style.overflow};
  onAcquire();if(owns){document.body.style.position='fixed';document.body.style.top=`-${y}px`;document.body.style.width='100%';document.body.style.overflow='hidden';}
  el.showModal();if(close.current)focusForInput(close.current,input.keyboard());
  return ()=>{input.dispose();el.close();if(owns){Object.assign(document.body.style,saved);window.scrollTo({top:y,behavior:'instant'});}if(opener.isConnected)focusForInput(opener,input.keyboard());onRelease();};
 },[opener,onAcquire,onRelease]);
 useEffect(()=>{
  let stopped=false,remove=()=>{};const timer=setTimeout(()=>{if(!stopped)setError(true);},10000);
  void Promise.all([import('emoji-picker-element'),import('emoji-picker-element/i18n/ja.js'),import('emoji-picker-element-data/ja/cldr/data.json?url')]).then(async([{Picker},i18n,data])=>{
   if(stopped)return;const picker=new Picker({locale:'ja',dataSource:data.default,i18n:i18n.default,customEmoji:custom.filter(c=>reactionChoice(c)).slice(0,16).map(c=>({name:c.shortcode,shortcodes:[c.shortcode],url:c.url}))});picker.classList.add('light');
   const selected=(event:Event)=>{const detail=(event as CustomEvent<{unicode?:string;name?:string;emoji?:{name?:string;url?:string}}>).detail,value=detail?.unicode;if(unicodeEmoji(value))onSelect(value);else{const candidate=custom.find(c=>c.shortcode===(detail?.name??detail?.emoji?.name)&&c.url===detail?.emoji?.url);if(candidate&&reactionChoice(candidate))onSelect(':'+candidate.shortcode+':');}};
   picker.addEventListener('emoji-click',selected);host.current!.append(picker);remove=()=>{picker.removeEventListener('emoji-click',selected);picker.remove();};
   await (picker as typeof picker&{database:{ready:()=>Promise<void>}}).database.ready();clearTimeout(timer);
  }).catch(()=>{clearTimeout(timer);if(!stopped)setError(true);});
  return ()=>{stopped=true;clearTimeout(timer);remove();};
 },[onSelect,custom]);
 return <dialog ref={dialog} className="emoji-modal" aria-label="絵文字を選択" onCancel={e=>{if(e.target!==e.currentTarget)return;e.preventDefault();e.stopPropagation();onClose();}} onClick={e=>{if(e.target!==e.currentTarget)return;const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onClose();}}><header><span>絵文字を選択</span><button ref={close} className="close-control" type="button" aria-label="絵文字選択を閉じる" onClick={onClose}>×</button></header>{error?<p role="alert">絵文字を読み込めませんでした。接続やブラウザーの保存設定を確認して、開き直してください。</p>:<div className="emoji-modal__picker" ref={host}/>}</dialog>;
}
