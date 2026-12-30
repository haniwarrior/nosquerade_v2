import {useEffect,useMemo,useRef,useState} from 'react';
import {EmojiImage,useEmojiPreview} from './EmojiPreview';
import {currentKeyboard} from '../detail/focus';
import {emojiKey,mergeEmojis,type CustomEmoji} from '../emoji/data';
export {EmojiImage} from './EmojiPreview';
export function CustomEmojiGrid({emojis,onSelect,card=false}:{card?:boolean;emojis:readonly CustomEmoji[];onSelect?:(value:CustomEmoji)=>void}){
 const [search,setSearch]=useState(''),[visible,setVisible]=useState<Set<string>>(()=>new Set()),viewport=useRef<HTMLDivElement>(null);
 const container=useRef<HTMLDivElement>(null);
 const {bind,show,dismiss,press,popup}=useEmojiPreview(onSelect&&!card?{container,viewport}:undefined);
 const handlers=bind();
 const all=useMemo(()=>mergeEmojis(emojis).filter(e=>(e.shortcode+' '+(e.title??'')+' '+(e.coordinate??'')).toLowerCase().includes(search.toLowerCase())),[emojis,search]);
 useEffect(()=>{
  const root=viewport.current!;root.scrollTop=0;dismiss();
  const observer=new IntersectionObserver(entries=>{const keys=entries.filter(e=>e.isIntersecting).map(e=>{observer.unobserve(e.target);return (e.target as HTMLElement).dataset.emojiKey!;});if(keys.length)setVisible(old=>new Set([...old,...keys]));},{root:card?null:root,rootMargin:'0px'});
  for(const cell of root.querySelectorAll('[data-emoji-key]'))observer.observe(cell);
  return ()=>observer.disconnect();
 },[all,card]);
 return <div ref={container} className="custom-emoji-list">{!card&&<label>カスタム絵文字を検索<input type="search" value={search} onChange={e=>{dismiss();setSearch(e.currentTarget.value);}}/></label>}<div ref={viewport} className="custom-emoji-scroll" onScroll={dismiss}>{!emojis.length?<p>カスタム絵文字がありません。設定から読み込んでください。</p>:!all.length?<p>該当する絵文字がありません。</p>:<div className="custom-emoji-grid">{all.map(e=>{const key=emojiKey(e),label=`:${e.shortcode}: ${[e.title,e.coordinate].filter(Boolean).join(' · ')||'直接登録'}`,child=visible.has(key)?<EmojiImage key={e.url} emoji={e} fallback={card}/>:null;return onSelect||card?<button type="button" key={key} data-emoji-key={key} aria-label={label} {...(onSelect?bind(undefined,e):handlers)}
 onFocus={event=>{if(currentKeyboard())show({cell:event.currentTarget,emoji:e});}} onBlur={dismiss}
 onClick={event=>{if(card){event.stopPropagation();if(!press.suppress)show({cell:event.currentTarget,emoji:e});return;}dismiss();onSelect?.(e);}}>{child}</button>:<div key={key} data-emoji-key={key} role="img" aria-label={label} {...handlers}>{child}</div>;})}</div>}</div>{popup}</div>;
}
