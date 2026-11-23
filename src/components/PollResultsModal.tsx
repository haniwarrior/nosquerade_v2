import {currentKeyboard} from '../detail/focus';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {Note} from '../timeline/store';
import type {PollController} from '../poll/controller';
import {parsePoll,type PollTally} from '../poll/data';
import {PostBody} from './PostBody';
import {usePollClock} from './PollCardBody';
import {useSwipeDismiss} from '../modal/useSwipeDismiss';
import {restoreUserFocus,userFocusInput} from '../user/focus';
import '../styles/user-info.css';
export function PollResultsModal({note,controller,opener,onClose,onAcquire,onRelease}:{note:Note;controller:PollController;opener:HTMLElement;onClose:()=>void;onAcquire:()=>void;onRelease:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),close=useRef<HTMLButtonElement>(null),poll=parsePoll(note),now=usePollClock(poll.endsAt),[result,setResult]=useState<PollTally>(),[error,setError]=useState<string>();
 useSwipeDismiss(dialog,{handle:'.user-info__header',onDismiss:onClose});
 useEffect(()=>{const job=new AbortController();controller.results(note,job.signal).then(value=>{if(!job.signal.aborted)setResult(value);},error=>{if(!job.signal.aborted)setError(error instanceof Error?error.message:'結果を取得できませんでした。');});return ()=>job.abort();},[controller,note]);
 useLayoutEffect(()=>{const element=dialog.current!,y=scrollY,owns=document.body.style.position!=='fixed',original={position:document.body.style.position,top:document.body.style.top,width:document.body.style.width,overflow:document.body.style.overflow},keyboard=currentKeyboard(),input=userFocusInput(element,keyboard);
  onAcquire();if(owns){document.body.style.position='fixed';document.body.style.top=`-${y}px`;document.body.style.width='100%';document.body.style.overflow='hidden';}element.showModal();if(close.current)restoreUserFocus(close.current,keyboard);
  return ()=>{const keyboard=input.keyboard();input.dispose();element.close();if(owns){Object.assign(document.body.style,original);window.scrollTo({top:y,behavior:'instant'});}if(opener.isConnected)restoreUserFocus(opener,keyboard);onRelease();};
 },[opener,onAcquire,onRelease]);
 return <dialog className="user-info poll-modal" ref={dialog} aria-labelledby="poll-results-title" onCancel={e=>{e.preventDefault();e.stopPropagation();onClose();}} onClick={e=>{if(e.target!==e.currentTarget)return;const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onClose();}}><header className="user-info__header"><h2 id="poll-results-title">投票結果</h2><button ref={close} className="user-info__close close-control" aria-label="投票結果を閉じる" onClick={onClose}>×</button></header><div className="poll-modal__body"><PostBody note={note} truncate={false}/>{!result&&!error&&<p role="status">読み込み中…</p>}{error&&<p role="alert">{error}</p>}{result&&<><ul className="poll__tally">{poll.options.map((option,i)=>{const count=result.counts[i],percent=result.voters?Math.round(count/result.voters*100):0;return <li key={option.id}><div className="poll__count"><span>{option.label}</span><span>{count}票（{percent}%）</span></div><meter min={0} max={Math.max(1,result.voters)} value={count} aria-label={option.label}/></li>;})}</ul><p>投票者数：{result.voters}人</p>{(poll.endsAt===undefined||now<poll.endsAt)&&<p>締切前のため途中経過を表示しています。</p>}</>}</div></dialog>;
}
