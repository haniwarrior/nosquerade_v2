import {PICKER_EMOJI_VERSION} from '../emoji/unicode';
import {CustomEmojiGrid} from './CustomEmojiGrid';
import '../styles/custom-emoji.css';
import {reactionChoice,type CustomReaction,type ReactionSelection} from '../reaction/events';
import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {currentKeyboard,focusForInput,modalFocusInput} from '../detail/focus';
import {unicodeEmoji} from '../reaction/events';
import '../styles/emoji-picker.css';
const EMPTY_CUSTOM:readonly CustomReaction[]=[];
export function EmojiPickerModal({opener,onSelect,onClose,onAcquire,onRelease,custom=EMPTY_CUSTOM,unicodeOnly=false}:{unicodeOnly?:boolean;custom?:readonly CustomReaction[];opener:HTMLElement;onSelect:(emoji:ReactionSelection)=>void;onClose:()=>void;onAcquire:()=>void;onRelease:()=>void}){
 const id=useId();
 const dialog=useRef<HTMLDialogElement>(null),host=useRef<HTMLDivElement>(null),close=useRef<HTMLButtonElement>(null),[error,setError]=useState(false),[tab,setTab]=useState<'unicode'|'custom'>('unicode');
 useLayoutEffect(()=>{
  const el=dialog.current!,input=modalFocusInput(el,currentKeyboard()),y=scrollY,owns=document.body.style.position!=='fixed',saved={position:document.body.style.position,top:document.body.style.top,width:document.body.style.width,overflow:document.body.style.overflow};
  onAcquire();if(owns){document.body.style.position='fixed';document.body.style.top=`-${y}px`;document.body.style.width='100%';document.body.style.overflow='hidden';}
  const resize=()=>{el.style.setProperty('--emoji-top',`${(visualViewport?.offsetTop??0)+16}px`);el.style.setProperty('--emoji-height',`${Math.max(120,(visualViewport?.height??innerHeight)-32)}px`);};resize();visualViewport?.addEventListener('resize',resize);visualViewport?.addEventListener('scroll',resize);window.addEventListener('resize',resize);el.showModal();if(close.current)focusForInput(close.current,input.keyboard());
  return ()=>{visualViewport?.removeEventListener('resize',resize);visualViewport?.removeEventListener('scroll',resize);window.removeEventListener('resize',resize);input.dispose();el.close();if(owns){Object.assign(document.body.style,saved);window.scrollTo({top:y,behavior:'instant'});}if(opener.isConnected)focusForInput(opener,input.keyboard());onRelease();};
 },[opener,onAcquire,onRelease]);
 useEffect(()=>{
  let stopped=false,remove=()=>{};const timer=setTimeout(()=>{if(!stopped)setError(true);},10000);
  void Promise.all([import('emoji-picker-element'),import('emoji-picker-element/i18n/ja.js'),import('emoji-picker-element-data/ja/cldr/data.json?url')]).then(async([{Picker},i18n,data])=>{
   if(stopped)return;const picker=new Picker({emojiVersion:PICKER_EMOJI_VERSION,locale:'ja',dataSource:data.default,i18n:i18n.default,customEmoji:[]});picker.classList.add('light');
   const selected=(event:Event)=>{const detail=(event as CustomEvent<{unicode?:string;name?:string;emoji?:{name?:string;url?:string}}>).detail,value=detail?.unicode;if(unicodeEmoji(value))onSelect(value);else{const candidates=custom.filter(c=>c.shortcode===(detail?.name??detail?.emoji?.name)&&c.url===detail?.emoji?.url);if(candidates.length===1&&reactionChoice(candidates[0]))onSelect(candidates[0]);}};
   picker.addEventListener('emoji-click',selected);host.current!.append(picker);remove=()=>{picker.removeEventListener('emoji-click',selected);picker.remove();};
   await (picker as typeof picker&{database:{ready:()=>Promise<void>}}).database.ready();clearTimeout(timer);
  }).catch(()=>{clearTimeout(timer);if(!stopped)setError(true);});
  return ()=>{stopped=true;clearTimeout(timer);remove();};
 },[onSelect,custom]);
 return <dialog ref={dialog} className="emoji-modal" aria-label="絵文字を選択" onCancel={e=>{if(e.target!==e.currentTarget)return;e.preventDefault();e.stopPropagation();onClose();}} onClick={e=>{if(e.target!==e.currentTarget)return;const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onClose();}}><header className="modal-titlebar"><h2>絵文字を選択</h2><button ref={close} className="close-control" type="button" aria-label="絵文字選択を閉じる" onClick={onClose}>×</button></header><div hidden={unicodeOnly} className="emoji-tabs" role="tablist" aria-label="絵文字の種類" onKeyDown={e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();const next=e.key==='Home'?'unicode':e.key==='End'?'custom':tab==='unicode'?'custom':'unicode';setTab(next);document.getElementById(id+'-'+next)?.focus();}}}><button type="button" role="tab" id={id+'-unicode'} aria-controls={id+'-unicode-panel'} tabIndex={tab==='unicode'?0:-1} aria-selected={tab==='unicode'} onClick={()=>setTab('unicode')}>Unicode絵文字</button><button type="button" role="tab" id={id+'-custom'} aria-controls={id+'-custom-panel'} tabIndex={tab==='custom'?0:-1} aria-selected={tab==='custom'} onClick={()=>setTab('custom')}>カスタム絵文字</button></div><div hidden={tab!=='unicode'} role="tabpanel" id={id+'-unicode-panel'} aria-labelledby={id+'-unicode'}>{error?<p role="alert">絵文字を読み込めませんでした。接続やブラウザーの保存設定を確認して、開き直してください。</p>:<div className="emoji-modal__picker" ref={host}/>}</div>{tab==='custom'&&<div className="emoji-modal__custom" role="tabpanel" id={id+'-custom-panel'} aria-labelledby={id+'-custom'}><CustomEmojiGrid emojis={custom} onSelect={onSelect}/></div>}</dialog>;
}
