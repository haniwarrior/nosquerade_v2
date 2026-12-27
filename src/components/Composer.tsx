import {articleMarkdown} from '../article/markdown';
import {AwardPreview} from './AwardCard';
import {setTitle} from '../post/addressTarget';
import {MentionPicker,MentionContext,type PickerRequest} from './MentionPicker';
import type {ProfileInfoLookup} from '../profile/query';
import {isSfxSongEvent} from '../song/data';
import {songCache} from '../song/cache';
import {MuteGate,useMuteDisplay} from '../mute/context';
import type {Note} from '../timeline/store';
import {ContentWarningModal} from './ContentWarningModal';
import {contentWarning} from '../post/contentWarning';
import {PollComposerModal} from './PollComposerModal';
import type {PollComposerController} from '../poll/composer';
import {watchComposeViewport} from '../compose/viewport';
import {useContext,useId} from 'react';
import {EmojiPickerContext} from '../reaction/context';
import '../styles/custom-emoji.css';
import {useSwipeDismiss} from '../modal/useSwipeDismiss';
import {FilePickerGuard} from '../compose/filePicker';
import type {ComposePlacement} from '../compose/placement';
import {MEDIA_ACCEPT} from '../upload/media';
import {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore,type RefObject} from 'react';
import type {ComposerController,ComposerState} from '../compose/controller';
import {observeComposer} from '../compose/floating';
import {currentKeyboard,focusForInput,modalFocusInput} from '../detail/focus';
import '../styles/composer.css';
const COMPOSER_PLACEHOLDERS = [
 'いまどうしてる?',
 '何か言ったらどうだ?',
 'レッツ無駄話!',
 '思いの丈をドカンと',
 '何を考えてるんだ?',
 '壁打ちでもいいんだぞ?',
 '見てるだけの君でいいかい?',
 '生存報告でもどうぞ',
 '今日の妄言でも',
 '何が言いたい?',
 '黙ってちゃ分からんぞ?',
] as const;
const pickComposerPlaceholder=()=>COMPOSER_PLACEHOLDERS[Math.floor(Math.random()*COMPOSER_PLACEHOLDERS.length)];
function ComposerMenuItem({icon,label,disabled,onClick}:{
 icon:string;label:string;disabled?:boolean;onClick:React.MouseEventHandler<HTMLButtonElement>;
}){
 return <button type="button" disabled={disabled} onClick={onClick}>
  <span className="composer-menu__icon" aria-hidden="true">{icon}</span>
  <span className="composer-menu__label">{label}</span>
 </button>;
}

export function ComposerForm({controller,state,pickerGuard,onCreatePoll,onEditWarning,placeholder=COMPOSER_PLACEHOLDERS[0]}:{onEditWarning?:(opener:HTMLElement,keyboard:boolean)=>void;placeholder?:string;onCreatePoll?:(opener:HTMLElement,keyboard:boolean)=>void;controller:ComposerController;state:ComposerState;pickerGuard?:FilePickerGuard}){
 const targetDisplay=useMuteDisplay(state.target?.event.pubkey);
 const textarea=useRef<HTMLTextAreaElement>(null),menu=useRef<HTMLDivElement>(null),tools=useRef<HTMLButtonElement>(null),menuId=useId(),openEmoji=useContext(EmojiPickerContext),selection=useRef({start:0,end:0,draft:''});
 const mention=useContext(MentionContext);
 const before=useRef<{start:number;end:number;draft:string;type:string}|null>(null);
 useLayoutEffect(()=>{
  const el=textarea.current!;
  const capture=(event:Event)=>{
   before.current={start:el.selectionStart,end:el.selectionEnd,draft:el.value,type:(event as InputEvent).inputType};
  };
  el.addEventListener('beforeinput',capture);
  return ()=>el.removeEventListener('beforeinput',capture);
 },[]);
 const edit=(el:HTMLTextAreaElement,event:InputEvent)=>{
  const saved=before.current;before.current=null;
  if(!saved||saved.draft!==state.draft||saved.type!==event.inputType||saved.type.startsWith('history')||
     (saved.type.includes('Composition')&&saved.start===saved.end)){
   controller.setDraft(el.value);return;
  }
  let {start,end}=saved;
  if(start===end&&saved.type.startsWith('delete')){
   const removed=saved.draft.length-el.value.length;
   if(saved.type.endsWith('Backward'))start-=removed;
   else if(saved.type.endsWith('Forward'))end+=removed;
   else {controller.setDraft(el.value);return;}
  }
  controller.setDraft(el.value,{start,end});
 };
 const remember=()=>{const el=textarea.current;if(el)selection.current={start:el.selectionStart,end:el.selectionEnd,draft:el.value};};
 const positionMenu=()=>{const el=menu.current,button=tools.current;if(!el||!button||!el.matches(':popover-open'))return;const b=button.getBoundingClientRect(),v=visualViewport,left=v?.offsetLeft??0,top=v?.offsetTop??0,width=v?.width??innerWidth,height=v?.height??innerHeight,r=el.getBoundingClientRect();el.style.left=Math.max(left+8,Math.min(b.left-r.width-8,left+width-r.width-8))+'px';const form=button.closest('form')?.getBoundingClientRect(),preferred=form&&form.top-r.height-8>=top+8?form.top-r.height-8:form&&form.bottom+8+r.height<=top+height-8?form.bottom+8:b.top;el.style.top=Math.max(top+8,Math.min(preferred,top+height-r.height-8))+'px';};
 useEffect(()=>{const el=menu.current;if(!el)return;const toggle=()=>positionMenu(),escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&el.matches(':popover-open')){e.preventDefault();e.stopPropagation();el.hidePopover();if(tools.current)focusForInput(tools.current,true);}};document.addEventListener('keydown',escape,true);el.addEventListener('toggle',toggle);visualViewport?.addEventListener('resize',toggle);visualViewport?.addEventListener('scroll',toggle);window.addEventListener('resize',toggle);window.addEventListener('scroll',toggle,{passive:true});return ()=>{document.removeEventListener('keydown',escape,true);el.removeEventListener('toggle',toggle);visualViewport?.removeEventListener('resize',toggle);visualViewport?.removeEventListener('scroll',toggle);window.removeEventListener('resize',toggle);window.removeEventListener('scroll',toggle);};},[]);
 const picker=useRef<HTMLInputElement>(null),pickerOwner=useRef<string|undefined>(undefined);const locked=state.busy||!!state.uploading||!state.owner||state.writeReady===false;
 useEffect(()=>{const element=picker.current;if(!element||!pickerGuard)return;const finish=()=>pickerGuard.finish();element.addEventListener('cancel',finish);return ()=>element.removeEventListener('cancel',finish);},[pickerGuard]);
 return <form className="composer" aria-label="新規投稿" aria-busy={state.busy||!!state.uploading} onSubmit={event=>{event.preventDefault();if(!state.target||targetDisplay==='show')void controller.send();}}>
  {state.target&&<div className="composer-target"><button className="close-control" type="button" aria-label="返信・引用モードを解除" disabled={state.busy} onClick={()=>controller.setTarget(undefined)}>×</button><span>{state.target.mode==='reply'?'返信先：':'引用元：'}</span><MuteGate pubkey={state.target.event.pubkey}><TargetText event={state.target.event}/></MuteGate></div>}
  {state.contentWarning!==undefined&&<div className="composer-target composer-cw"><button type="button" className="close-control" aria-label="CWを解除" disabled={state.busy} onClick={()=>controller.setContentWarning(undefined)}>×</button><span aria-hidden="true">⚠️</span><button type="button" className="composer-cw__reason composer-target__text" disabled={state.busy} onClick={e=>onEditWarning?.(e.currentTarget,e.detail===0)}>{state.contentWarning.trim()||'閲覧注意'}</button></div>}
  {state.mentions?.map(m=><div className="composer-target" key={m.id}>
   <button type="button" className="close-control" aria-label={m.text+' のメンションを解除'} disabled={state.busy} onClick={()=>controller.removeMention(m.id)}>×</button>
   <span>メンション先：</span><span className="composer-target__text">{m.text}</span>
  </div>)}
  <textarea ref={textarea} onInput={e=>edit(e.currentTarget,e.nativeEvent as InputEvent)} onSelect={remember} onBlur={remember} onKeyDown={event=>{if(event.key==='Escape'&&pickerGuard?.active){event.preventDefault();event.stopPropagation();return;}if(event.key==='Escape'&&state.target){event.preventDefault();event.stopPropagation();controller.setTarget(undefined);}}} className="composer__input" aria-label="投稿本文" placeholder={state.target?.mode==='reply'?'返信を入力...':state.target?.mode==='quote'?'引用コメントを入力...':placeholder} value={state.draft} disabled={state.busy||!state.owner} onChange={event=>{if(event.currentTarget.value!==controller.getSnapshot().draft)controller.setDraft(event.currentTarget.value);}}/>
  <div className="composer__buttons"><button type="submit" className="composer__btn" aria-label="投稿する" disabled={locked||!state.draft.trim()||!!state.target&&targetDisplay!=='show'}>📮</button><div className="composer-tools"><button ref={tools} type="button" className="composer__btn" aria-label="投稿メニューを開く" disabled={locked} popoverTarget={menuId} onPointerDown={remember} onClick={()=>{if(document.activeElement===textarea.current||selection.current.draft!==state.draft)remember();requestAnimationFrame(positionMenu);}}>＋</button><div ref={menu} id={menuId} popover="auto" className="composer-menu" aria-label="投稿メニュー">
   <ComposerMenuItem icon="🖼️" label="画像・動画を添付" onClick={()=>{menu.current?.hidePopover();pickerOwner.current=state.owner;try{pickerGuard?.start();picker.current?.click();}catch{pickerGuard?.finish();controller.imageSelectionError();}}}/>
   <ComposerMenuItem icon="😀" label="絵文字を挿入" disabled={!openEmoji} onClick={()=>{menu.current?.hidePopover();const saved={...selection.current};if(tools.current)openEmoji?.(tools.current,value=>{const caret=controller.insertEmoji(value,saved.start,saved.end,saved.draft);if(caret!==undefined)requestAnimationFrame(()=>{const el=textarea.current;if(el){focusForInput(el,currentKeyboard());el.setSelectionRange(caret,caret);}});});}}/>
   {mention&&<ComposerMenuItem icon="@" label="メンション" onClick={e=>{
   menu.current?.hidePopover();
   const saved={...selection.current},owner=state.owner;
   if(!tools.current||!owner)return;
   mention.open({owner,opener:tools.current,keyboard:e.detail===0,choose:key=>{
    const caret=controller.insertMention(key,mention.lookup?.peek?.(key),saved,saved.draft,owner);
    if(caret!==undefined)requestAnimationFrame(()=>{
     const el=textarea.current;
     if(el&&controller.getSnapshot().owner===owner){focusForInput(el,currentKeyboard());el.setSelectionRange(caret,caret);remember();}
    });
   }});
  }}/>}
   {onEditWarning&&<ComposerMenuItem icon="⚠️" label="CW（コンテンツ警告）" onClick={e=>{menu.current?.hidePopover();if(tools.current)onEditWarning(tools.current,e.detail===0);}}/>}
   {onCreatePoll&&<ComposerMenuItem icon="📊" label="アンケート作成" onClick={event=>{const keyboard=event.detail===0;menu.current?.hidePopover();if(tools.current)onCreatePoll(tools.current,keyboard);}}/>}
  </div></div><input ref={picker} type="file" accept={MEDIA_ACCEPT} multiple hidden onChange={event=>{pickerGuard?.finish();const files=Array.from(event.currentTarget.files??[]);event.currentTarget.value='';if(pickerOwner.current===state.owner)void controller.uploadFiles(files);}}/></div>
  {state.uploading&&<p className="composer__upload" role="status">{state.uploading.current} / {state.uploading.total} 件目をアップロード中…</p>}
  {!!state.uploadErrors?.length&&<ul className="composer__error" role="alert">{state.uploadErrors.map((error,index)=><li key={index}>{error}</li>)}</ul>}
  {state.error&&<p className="composer__error" role="alert">{state.error}</p>}
 </form>;
}
function ComposeOverlay({controller,state,onClose,onAcquire,onRelease,opener,onCreatePoll,restoreFocus,placeholder,onEditWarning}:{onEditWarning:(opener:HTMLElement,keyboard:boolean)=>void;placeholder:string;onCreatePoll?:(opener:HTMLElement,keyboard:boolean)=>void;restoreFocus:RefObject<boolean>;controller:ComposerController;state:ComposerState;onClose:()=>void;onAcquire:()=>void;onRelease:()=>void;opener:HTMLElement|null}){
 const pickerGuard=useRef(new FilePickerGuard()).current;
 useEffect(()=>()=>pickerGuard.dispose(),[pickerGuard]);
 const dialog=useRef<HTMLDialogElement>(null),close=useRef<HTMLButtonElement>(null),returnFocus=useRef(opener);returnFocus.current=opener;
 useSwipeDismiss(dialog,{handle:'.compose-modal__header',onDismiss:onClose,keyboardSensitive:true,canStart:()=>!pickerGuard.active&&!controller.getSnapshot().busy&&!controller.getSnapshot().uploading});
 useLayoutEffect(()=>{
  const element=dialog.current!,input=modalFocusInput(element,currentKeyboard()),y=window.scrollY,owns=document.body.style.position!=='fixed';
  const original={position:document.body.style.position,top:document.body.style.top,width:document.body.style.width,overflow:document.body.style.overflow};
  onAcquire();if(owns){document.body.style.position='fixed';document.body.style.top=`-${y}px`;document.body.style.width='100%';document.body.style.overflow='hidden';}
  const stopViewport=watchComposeViewport(element);element.showModal();const initial=controller.getSnapshot().target?element.querySelector<HTMLTextAreaElement>('textarea'):close.current;if(initial)focusForInput(initial,input.keyboard());
  return ()=>{stopViewport();input.dispose();element.close();if(owns){Object.assign(document.body.style,original);window.scrollTo({top:y,behavior:'instant'});}const opener=returnFocus.current;if(restoreFocus.current&&opener?.isConnected)requestAnimationFrame(()=>requestAnimationFrame(()=>{if(restoreFocus.current&&opener.isConnected&&!document.querySelector('.compose-modal[open]'))focusForInput(opener,input.keyboard());}));onRelease();};
 },[onAcquire,onRelease]);
 return <dialog ref={dialog} className="compose-modal" aria-label="新規投稿" onCancel={event=>{if(event.target!==event.currentTarget)return;event.preventDefault();event.stopPropagation();if(pickerGuard.active)return;if(state.target)controller.setTarget(undefined);else onClose();}} onClick={event=>{if(event.target!==event.currentTarget||pickerGuard.active)return;const r=event.currentTarget.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)onClose();}}>
  <div className="compose-modal__header"><button className="close-control" ref={close} aria-label="投稿フォームを閉じる" onClick={()=>onClose()}>×</button></div><ComposerForm controller={controller} state={state} pickerGuard={pickerGuard} onCreatePoll={onCreatePoll} onEditWarning={onEditWarning} placeholder={placeholder}/>
 </dialog>;
}
const noSubscribe=()=>()=>{},noPoll=()=>undefined;
export function ComposerSurface({followKeys=[],profileLookup,controller,pollComposer,header,blocked,request,onAcquire,onRelease,inlineHidden=false}:{followKeys?:readonly string[];profileLookup?:ProfileInfoLookup;pollComposer?:PollComposerController;inlineHidden?:boolean;request?:{sequence:number;opener:HTMLElement;placement:ComposePlacement};controller:ComposerController;header:RefObject<HTMLElement|null>;blocked:boolean;onAcquire:()=>void;onRelease:()=>void}){
 const [placeholder,setPlaceholder]=useState(pickComposerPlaceholder);
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot),[open,setOpen]=useState(false),form=useRef<HTMLDivElement>(null),floating=useRef<HTMLButtonElement>(null),origin=useRef<HTMLElement|null>(null),completed=useRef(state.completed);
 const pollState=useSyncExternalStore(pollComposer?.subscribe??noSubscribe,pollComposer?.getSnapshot??noPoll,noPoll),[pollOpen,setPollOpen]=useState<{opener:HTMLElement|null;keyboard:boolean}>(),restoreComposeFocus=useRef(true),pollCompleted=useRef(pollState?.completed??0);
 const [mention,setMention]=useState<PickerRequest>();
 const [warningOpen,setWarningOpen]=useState<{opener:HTMLElement;keyboard:boolean;owner:string}>();
 const editWarning=(opener:HTMLElement,keyboard:boolean)=>{if(state.owner)setWarningOpen({opener,keyboard,owner:state.owner});};
 const emptyDraft=state.draft.length===0;
 useLayoutEffect(()=>{
  if(state.owner&&emptyDraft&&!state.target&&(open||!inlineHidden))setPlaceholder(pickComposerPlaceholder());
 },[open,inlineHidden,state.owner,state.completed,emptyDraft,state.target?.mode]);
 useEffect(()=>{setMention(undefined);setPollOpen(undefined);setWarningOpen(undefined);},[state.owner]);
 useEffect(()=>{if(pollState&&pollCompleted.current!==pollState.completed){pollCompleted.current=pollState.completed;setPollOpen(undefined);}},[pollState?.completed]);
 const createPoll=pollComposer?(opener:HTMLElement,keyboard:boolean)=>{const returnTo=open?origin.current:opener;restoreComposeFocus.current=false;if(open){controller.clearTarget();setOpen(false);}setPollOpen({opener:returnTo,keyboard});}:undefined;
 useEffect(()=>{const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.defaultPrevented&&!document.querySelector('dialog[open]')&&controller.getSnapshot().target){event.preventDefault();controller.setTarget(undefined);}};document.addEventListener('keydown',escape);return ()=>document.removeEventListener('keydown',escape);},[controller]);
 useLayoutEffect(()=>{if(request){if(request.placement==='overlay'){origin.current=request.opener;restoreComposeFocus.current=true;setOpen(true);}else{const input=form.current?.querySelector('textarea');if(input)focusForInput(input,currentKeyboard());}}},[request]);
 useEffect(()=>{if(completed.current!==state.completed){completed.current=state.completed;setOpen(false);}if(!state.owner)setOpen(false);},[state.completed,state.owner,blocked]);
 useEffect(()=>{if(form.current&&floating.current)return observeComposer(form.current,floating.current,header.current,blocked||open||!!pollOpen||!!warningOpen||!!mention);},[state.owner,blocked,open,pollOpen,warningOpen,mention,header]);
 if(!state.owner)return null;
 return <MentionContext.Provider value={{open:setMention,lookup:profileLookup}}><div ref={form} hidden={inlineHidden} data-compose-inline><ComposerForm controller={controller} state={state} onCreatePoll={createPoll} onEditWarning={editWarning} placeholder={placeholder}/></div><button ref={floating} type="button" className="compose-floating" aria-label="投稿フォームを開く" style={{visibility:'hidden'}} onClick={event=>{origin.current=event.currentTarget;restoreComposeFocus.current=true;setOpen(true);}}>🖋️</button>
 {open&&<ComposeOverlay onEditWarning={editWarning} placeholder={placeholder} restoreFocus={restoreComposeFocus} onCreatePoll={createPoll} controller={controller} state={state} opener={origin.current} onClose={()=>{controller.clearTarget();setOpen(false);}} onAcquire={onAcquire} onRelease={onRelease}/>}{warningOpen&&warningOpen.owner===state.owner&&<ContentWarningModal reason={state.contentWarning} opener={warningOpen.opener} keyboard={warningOpen.keyboard} onConfirm={reason=>{controller.setContentWarning(reason);setWarningOpen(undefined);}} onClose={()=>setWarningOpen(undefined)} onAcquire={onAcquire} onRelease={onRelease}/>} {pollOpen&&pollComposer&&<PollComposerModal controller={pollComposer} opener={pollOpen.opener} keyboard={pollOpen.keyboard} onClose={()=>setPollOpen(undefined)} onAcquire={onAcquire} onRelease={onRelease}/>}
 {mention&&mention.owner===state.owner&&<MentionPicker keys={followKeys} lookup={profileLookup} opener={mention.opener} keyboard={mention.keyboard}
  choose={key=>{setMention(undefined);if(followKeys.includes(key))mention.choose(key);}}
  onClose={()=>setMention(undefined)} onAcquire={onAcquire} onRelease={onRelease}/>}
 </MentionContext.Provider>;
}

function TargetText({event}:{event:Note}){
 if(event.kind===8)return <div className="composer-award"><AwardPreview note={event} composer/></div>;
 return <span className="composer-target__text">{contentWarning(event)??(event.kind===30023?[articleMarkdown(event).title,articleMarkdown(event).plain].filter(Boolean).join(' '):event.kind===30030?setTitle(event):isSfxSongEvent(event)?songCache.get(event)?.title||'sfx-song':event.content.replace(/\s+/g,' ').trim())}</span>;}
