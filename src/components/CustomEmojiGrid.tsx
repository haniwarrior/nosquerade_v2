import {useEffect,useMemo,useRef,useState} from 'react';
import {ReactionPress} from '../reaction/press';
import {currentKeyboard} from '../detail/focus';
import {emojiKey,mergeEmojis,type CustomEmoji} from '../emoji/data';
export function EmojiImage({emoji}:{emoji:CustomEmoji}){const [failed,setFailed]=useState(false);return failed?<span className="custom-emoji-unavailable" role="img" aria-label={`:${emoji.shortcode}:（画像を読み込めません）`}/>:<img className="custom-emoji-image" src={emoji.url} alt={`:${emoji.shortcode}:`} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>;}
export function CustomEmojiGrid({emojis,onSelect}:{emojis:readonly CustomEmoji[];onSelect?:(value:CustomEmoji)=>void}){
 const [search,setSearch]=useState(''),[visible,setVisible]=useState<Set<string>>(()=>new Set()),viewport=useRef<HTMLDivElement>(null);
 const container=useRef<HTMLDivElement>(null),[preview,setPreview]=useState<{emoji:CustomEmoji;left:number;top:number;size:number;touch:boolean}|null>(null),touch=useRef<{emoji:CustomEmoji;cell:HTMLElement;id:number;x:number;y:number}|null>(null);
 const show=(emoji:CustomEmoji,cell:HTMLElement,touchPreview=false)=>{
  const outer=container.current!.getBoundingClientRect(),bounds=viewport.current!.getBoundingClientRect(),r=cell.getBoundingClientRect(),vv=window.visualViewport;
  const style=getComputedStyle(container.current!),safe=(edge:string)=>Math.max(8,parseFloat(style.getPropertyValue('--emoji-preview-safe-'+edge))||0);
  const left=Math.max(bounds.left,(vv?.offsetLeft??0)+safe('left')),right=Math.min(bounds.right,(vv?.offsetLeft??0)+(vv?.width??innerWidth)-safe('right')),top=touchPreview?(vv?.offsetTop??0)+safe('top'):Math.max(bounds.top,(vv?.offsetTop??0)+safe('top')),bottom=Math.min(bounds.bottom,(vv?.offsetTop??0)+(vv?.height??innerHeight)-safe('bottom')),size=Math.min(144,right-left,bottom-top);
  if(size<=16)return;
  const x=Math.max(left,Math.min(right-size,(r.left+r.right-size)/2)),above=r.top-size-8,y=Math.max(top,Math.min(bottom-size,touchPreview||above>=top?above:r.bottom+8));
  setPreview({emoji,left:touchPreview?x:x-outer.left,top:touchPreview?y:y-outer.top,size,touch:touchPreview});
 };
 const showLatest=useRef(show);showLatest.current=show;
 const press=useRef(new ReactionPress(()=>{const target=touch.current;if(target)showLatest.current(target.emoji,target.cell,true);})).current;
 const dismiss=()=>{press.cancel();touch.current=null;setPreview(null);};
 useEffect(()=>{const close=()=>{press.cancel();touch.current=null;setPreview(null);};window.addEventListener('resize',close);visualViewport?.addEventListener('resize',close);visualViewport?.addEventListener('scroll',close);return ()=>{press.cancel();window.removeEventListener('resize',close);visualViewport?.removeEventListener('resize',close);visualViewport?.removeEventListener('scroll',close);};},[press]);
 const all=useMemo(()=>mergeEmojis(emojis).filter(e=>(e.shortcode+' '+(e.title??'')+' '+(e.coordinate??'')).toLowerCase().includes(search.toLowerCase())),[emojis,search]);
 useEffect(()=>{
  const root=viewport.current!;root.scrollTop=0;dismiss();
  const observer=new IntersectionObserver(entries=>{const keys=entries.filter(e=>e.isIntersecting).map(e=>{observer.unobserve(e.target);return (e.target as HTMLElement).dataset.emojiKey!;});if(keys.length)setVisible(old=>new Set([...old,...keys]));},{root,rootMargin:'0px'});
  for(const cell of root.querySelectorAll('[data-emoji-key]'))observer.observe(cell);
  return ()=>observer.disconnect();
 },[all]);
 return <div ref={container} className="custom-emoji-list"><label>カスタム絵文字を検索<input type="search" value={search} onChange={e=>{dismiss();setSearch(e.currentTarget.value);}}/></label><div ref={viewport} className="custom-emoji-scroll" onScroll={dismiss}>{!emojis.length?<p>カスタム絵文字がありません。設定から読み込んでください。</p>:!all.length?<p>該当する絵文字がありません。</p>:<div className="custom-emoji-grid">{all.map(e=>{const key=emojiKey(e),label=`:${e.shortcode}: ${[e.title,e.coordinate].filter(Boolean).join(' · ')||'直接登録'}`,child=visible.has(key)?<EmojiImage key={e.url} emoji={e}/>:null;return onSelect?<button type="button" key={key} data-emoji-key={key} aria-label={label} onPointerEnter={event=>{if(event.pointerType==='mouse'&&!event.buttons)show(e,event.currentTarget);}}
 onPointerLeave={()=>{if(touch.current)dismiss();else setPreview(null);}}
 onPointerDown={event=>{setPreview(null);if(event.button!==0||!event.isPrimary){dismiss();return;}if(event.pointerType==='touch'||event.pointerType==='pen'){touch.current={emoji:e,cell:event.currentTarget,id:event.pointerId,x:event.clientX,y:event.clientY};press.down(event.pointerId,event.clientX,event.clientY);}else{press.cancel();press.suppress=false;}}}
 onPointerMove={event=>{const t=touch.current;if(t&&t.id===event.pointerId&&Math.hypot(event.clientX-t.x,event.clientY-t.y)>8)dismiss();}}
 onPointerUp={()=>{press.up();touch.current=null;setPreview(null);}} onPointerCancel={dismiss}
 onContextMenu={event=>event.preventDefault()}
 onFocus={event=>{if(currentKeyboard())show(e,event.currentTarget);}} onBlur={()=>setPreview(null)}
 onClick={event=>{if(event.detail!==0&&press.suppress)return;dismiss();onSelect(e);}}>{child}</button>:<div key={key} data-emoji-key={key} role="img" aria-label={label}>{child}</div>;})}</div>}</div>{preview&&<div className={preview.touch?'custom-emoji-preview custom-emoji-preview--touch':'custom-emoji-preview'} aria-hidden="true" style={{left:preview.left,top:preview.top,width:preview.size,height:preview.size}}><EmojiImage key={emojiKey(preview.emoji)} emoji={preview.emoji}/></div>}</div>;
}
