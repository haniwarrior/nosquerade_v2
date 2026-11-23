import {useContext,useEffect,useId,useState,useSyncExternalStore} from 'react';
import {PollContext} from '../poll/context';
import {parsePoll,pollOpen,selectedResponses} from '../poll/data';
import type {Note} from '../timeline/store';
import {localTime} from '../post/time';
import {useVisible} from './visibility';
const off=()=>()=>{},empty=()=>undefined;
export function usePollClock(endsAt?:number,startsAt?:number){
 const [now,setNow]=useState(()=>Math.floor(Date.now()/1000));
 useEffect(()=>{const boundary=[endsAt,startsAt].filter((n):n is number=>n!==undefined&&n>now).sort((a,b)=>a-b)[0];if(boundary===undefined)return;const timer=setTimeout(()=>setNow(Math.floor(Date.now()/1000)),Math.min(2147483647,Math.max(0,boundary*1000-Date.now()+20)));return ()=>clearTimeout(timer);},[endsAt,startsAt,now]);return now;
}
export function PollCardBody({note,viewer,enabled}:{note:Note;viewer?:string;enabled:boolean}){
 const context=useContext(PollContext);viewer??=context?.viewer;const controller=context?.controller,poll=parsePoll(note),{ref,visible}=useVisible(enabled),name=useId();
 const state=useSyncExternalStore(controller?.subscribe??off,()=>controller?.snapshot(note.id),empty),now=usePollClock(poll.endsAt,note.created_at),open=pollOpen(poll,now);
 const generation=useSyncExternalStore(controller?.subscribe??off,()=>controller?.revision()??0,()=>0);
 const started=now>=note.created_at;
 const [draft,setDraft]=useState<{owner?:string;ids:string[]}>();
 useEffect(()=>{if(!visible||!viewer||!controller||!started)return;const job=new AbortController();const ensure=()=>{if(!job.signal.aborted)controller.watch(note,job.signal);};const off=controller.subscribe(ensure);ensure();return ()=>{off();job.abort();};},[controller,viewer,note,visible,generation,started]);
 useEffect(()=>setDraft(undefined),[viewer,note.id]);
 useEffect(()=>{if(state?.vote)setDraft(undefined);},[viewer,note.id,state?.vote?.id]);
 const ids=draft&&draft.owner===viewer?draft.ids:state?.vote?selectedResponses(poll,state.vote,Math.max(now,state.vote.created_at))??[]:[];
 const disabled=!enabled||!viewer||!open||!!state?.busy||!controller;
 return <div className="poll"><span ref={ref} className="poll__visibility" aria-hidden="true"/><fieldset disabled={disabled}><legend className="sr-only">アンケートの選択肢</legend>{poll.options.map(option=><label className="poll__option" key={option.id}><input type={poll.multiple?'checkbox':'radio'} name={name} value={option.id} checked={ids.includes(option.id)} onChange={e=>setDraft({owner:viewer,ids:poll.multiple?(e.target.checked?[...ids,option.id]:ids.filter(id=>id!==option.id)):[option.id]})}/><span>{option.label}</span></label>)}</fieldset>
 <div className="poll__actions"><button type="button" className="poll__vote" disabled={disabled||!ids.length} onClick={()=>void controller?.send(note,ids)}>投票</button><button type="button" className="poll__results" disabled={!enabled||!context||!!poll.error} onClick={e=>context?.open(note,e.currentTarget)}>結果を表示</button></div>
 {poll.endsAt!==undefined&&<p>締切：{localTime(poll.endsAt)}</p>}{poll.endsAt!==undefined&&now>=poll.endsAt&&!poll.error&&<p>締切を過ぎているため投票できません</p>}{state?.vote&&<p>投票済みです</p>}{poll.error&&<p role="status">{poll.error}</p>}{state?.error&&<p className="composer__error" role="alert">{state.error}</p>}
 </div>;
}
