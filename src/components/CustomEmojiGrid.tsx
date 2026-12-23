import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {ReactionPress} from '../reaction/press';
import {currentKeyboard} from '../detail/focus';
import {emojiKey,mergeEmojis,type CustomEmoji} from '../emoji/data';
export function EmojiImage({emoji,fallback}:{emoji:CustomEmoji;fallback?:boolean}){const [failed,setFailed]=useState(false);return failed&&fallback?<span className="emoji-set__code">:{emoji.shortcode}:</span>:failed?<span className="custom-emoji-unavailable" role="img" aria-label={`:${emoji.shortcode}:（画像を読み込めません）`}/>:<img className="custom-emoji-image" src={emoji.url} alt={`:${emoji.shortcode}:`} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>;}
export function CustomEmojiGrid({emojis,onSelect,card=false}:{card?:boolean;emojis:readonly CustomEmoji[];onSelect?:(value:CustomEmoji)=>void}){
 const [search,setSearch]=useState(''),[visible,setVisible]=useState<Set<string>>(()=>new Set()),viewport=useRef<HTMLDivElement>(null);
 const container=useRef<HTMLDivElement>(null),[preview,setPreview]=useState<{emoji:CustomEmoji;left:number;top:number;size:number;touch:boolean}|null>(null),touch=useRef<{emoji:CustomEmoji;cell:HTMLElement;id:number;x:number;y:number}|null>(null);
 const show=(emoji:CustomEmoji,cell:HTMLElement,touchPreview=false)=>{
  const outer=container.current!.getBoundingClientRect(),bounds=viewport.current!.getBoundingClientRect(),r=cell.getBoundingClientRect(),vv=window.visualViewport;
  const style=getComputedStyle(container.current!),safe=(edge:string)=>Math.max(8,parseFloat(style.getPropertyValue('--emoji-preview-safe-'+edge))||0);
  const fixed=card||touchPreview;
  const left=Math.max(card?-Infinity:bounds.left,(vv?.offsetLeft??0)+safe('left'));
  const right=Math.min(card?Infinity:bounds.right,(vv?.offsetLeft??0)+(vv?.width??innerWidth)-safe('right'));
  const top=Math.max(fixed?-Infinity:bounds.top,(vv?.offsetTop??0)+safe('top'));
  const bottom=Math.min(fixed?Infinity:bounds.bottom,(vv?.offsetTop??0)+(vv?.height??innerHeight)-safe('bottom'));
  const above=r.top-8-top,below=bottom-r.bottom-8;
  const size=Math.min(144,right-left,bottom-top,card?Math.max(above,below):Infinity);
  if(size<=16)return;
  const x=Math.max(left,Math.min(right-size,(r.left+r.right-size)/2));
  const y=Math.max(top,Math.min(bottom-size,above>=size||(!card&&touchPreview)?r.top-size-8:r.bottom+8));
  setPreview({emoji,left:fixed?x:x-outer.left,top:fixed?y:y-outer.top,size,touch:touchPreview});
 };
 // Keep previews in the native top layer, including inside a modal dialog.
 const layer=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{
  const el=layer.current;
  if(!card||!preview||!el)return;
  el.showPopover?.();
  const close=()=>setPreview(null);
  window.addEventListener('scroll',close,true);
  return ()=>{window.removeEventListener('scroll',close,true);if(el.isConnected)el.hidePopover?.();};
 },[card,preview]);
 const showLatest=useRef(show);showLatest.current=show;
 const press=useRef(new ReactionPress(()=>{const target=touch.current;if(target)showLatest.current(target.emoji,target.cell,true);})).current;
 const dismiss=()=>{press.cancel();touch.current=null;setPreview(null);};
 useEffect(()=>{const close=()=>{press.cancel();touch.current=null;setPreview(null);};window.addEventListener('resize',close);visualViewport?.addEventListener('resize',close);visualViewport?.addEventListener('scroll',close);return ()=>{press.cancel();window.removeEventListener('resize',close);visualViewport?.removeEventListener('resize',close);visualViewport?.removeEventListener('scroll',close);};},[press]);
 const all=useMemo(()=>mergeEmojis(emojis).filter(e=>(e.shortcode+' '+(e.title??'')+' '+(e.coordinate??'')).toLowerCase().includes(search.toLowerCase())),[emojis,search]);
 useEffect(()=>{
  const root=viewport.current!;root.scrollTop=0;dismiss();
  const observer=new IntersectionObserver(entries=>{const keys=entries.filter(e=>e.isIntersecting).map(e=>{observer.unobserve(e.target);return (e.target as HTMLElement).dataset.emojiKey!;});if(keys.length)setVisible(old=>new Set([...old,...keys]));},{root:card?null:root,rootMargin:'0px'});
  for(const cell of root.querySelectorAll('[data-emoji-key]'))observer.observe(cell);
  return ()=>observer.disconnect();
 },[all,card]);
 return <div ref={container} className="custom-emoji-list">{!card&&<label>カスタム絵文字を検索<input type="search" value={search} onChange={e=>{dismiss();setSearch(e.currentTarget.value);}}/></label>}<div ref={viewport} className="custom-emoji-scroll" onScroll={dismiss}>{!emojis.length?<p>カスタム絵文字がありません。設定から読み込んでください。</p>:!all.length?<p>該当する絵文字がありません。</p>:<div className="custom-emoji-grid">{all.map(e=>{const key=emojiKey(e),label=`:${e.shortcode}: ${[e.title,e.coordinate].filter(Boolean).join(' · ')||'直接登録'}`,child=visible.has(key)?<EmojiImage key={e.url} emoji={e} fallback={card}/>:null;return onSelect||card?<button type="button" key={key} data-emoji-key={key} aria-label={label} onPointerEnter={event=>{if(event.pointerType==='mouse'&&!event.buttons)show(e,event.currentTarget);}}
 onPointerLeave={()=>{if(touch.current)dismiss();else setPreview(null);}}
 onPointerDown={event=>{setPreview(null);if(event.button!==0||!event.isPrimary){dismiss();return;}if(event.pointerType==='touch'||event.pointerType==='pen'){touch.current={emoji:e,cell:event.currentTarget,id:event.pointerId,x:event.clientX,y:event.clientY};press.down(event.pointerId,event.clientX,event.clientY);}else{press.cancel();press.suppress=false;}}}
 onPointerMove={event=>{const t=touch.current;if(t&&t.id===event.pointerId&&Math.hypot(event.clientX-t.x,event.clientY-t.y)>8)dismiss();}}
 onPointerUp={()=>{press.up();touch.current=null;setPreview(null);}} onPointerCancel={dismiss}
 onContextMenu={event=>event.preventDefault()}
 onFocus={event=>{if(currentKeyboard())show(e,event.currentTarget);}} onBlur={()=>setPreview(null)}
 onClick={event=>{if(event.detail!==0&&press.suppress)return;if(card){event.stopPropagation();if(!press.suppress)show(e,event.currentTarget);return;}dismiss();onSelect?.(e);}}>{child}</button>:<div key={key} data-emoji-key={key} role="img" aria-label={label}>{child}</div>;})}</div>}</div>{preview&&<div ref={layer} popover={card?'manual':undefined} className={preview.touch?'custom-emoji-preview custom-emoji-preview--touch':'custom-emoji-preview'} aria-hidden="true" style={{left:preview.left,top:preview.top,width:preview.size,height:preview.size}}><EmojiImage key={emojiKey(preview.emoji)} emoji={preview.emoji}/></div>}</div>;
}
