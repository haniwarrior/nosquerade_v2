import {useEffect,useRef,useState} from 'react';

export type RefreshFeed=(tab:'home'|'inbox',replace:()=>void)=>Promise<boolean|undefined>;
const threshold=80;
const interactive='button,a,input,select,textarea,video,audio,img,canvas,[contenteditable], [role=button], [role=dialog]';

export function PullRefresh({refresh,scope}:{refresh:()=>Promise<void>;scope:string}){
  const indicator=useRef<HTMLDivElement>(null);
  const current=useRef(refresh);
  current.current=refresh;
  const [distance,setDistance]=useState(0);
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const root=indicator.current!.parentElement!;
    const html=document.documentElement;
    html.classList.add('pull-enabled');
    let start:Touch|undefined,dragging=false,pull=0,running=false,disposed=false;
    const cancel=()=>{start=undefined;dragging=false;pull=0;setDistance(0);};
    const blocked=()=>scrollY>0||document.body.style.position==='fixed'||!!document.querySelector('[aria-modal=true],dialog[open]')||getSelection()?.isCollapsed===false;
    const begin=(e:TouchEvent)=>{
      cancel();
      if(running||e.touches.length!==1||blocked()||!(e.target instanceof Element)||e.target.closest(interactive))return;
      start=e.touches[0];
    };
    const move=(e:TouchEvent)=>{
      if(!start)return;
      const t=e.touches[0];
      if(e.touches.length!==1||t.identifier!==start.identifier||blocked()||!e.cancelable)return cancel();
      const dx=Math.abs(t.clientX-start.clientX),dy=t.clientY-start.clientY;
      if(!dragging&&Math.max(dx,Math.abs(dy))<6)return;
      if(dy<=0||dx>=dy)return cancel();
      dragging=true;
      e.preventDefault();
      pull=dy;setDistance(Math.min(threshold,dy));
    };
    const end=(e:TouchEvent)=>{
      const last=e.changedTouches?.[0];
      const ready=start&&dragging&&pull>=threshold&&!e.touches.length&&!blocked()&&
        (!last||last.identifier===start.identifier&&last.clientY-start.clientY>=threshold);
      cancel();
      if(!ready||running)return;
      running=true;setBusy(true);
      void current.current().finally(()=>{running=false;if(!disposed)setBusy(false);});
    };
    root.addEventListener('touchstart',begin,{passive:true});
    root.addEventListener('touchmove',move,{passive:false});
    root.addEventListener('touchend',end);
    root.addEventListener('touchcancel',cancel);
    window.addEventListener('pagehide',cancel);
    return ()=>{
      disposed=true;html.classList.remove('pull-enabled');
      root.removeEventListener('touchstart',begin);
      root.removeEventListener('touchmove',move);
      root.removeEventListener('touchend',end);
      root.removeEventListener('touchcancel',cancel);
      window.removeEventListener('pagehide',cancel);
    };
  },[scope]);
  const progress=busy?1:distance/threshold;
  return <div ref={indicator} className="pull-refresh" aria-hidden="true" data-ready={progress===1} data-busy={busy}
    style={{opacity:Math.min(progress*2,1),transform:'translateY('+Math.round((progress-1)*36)+'px)'}}>
    <span style={{transform:'rotate('+Math.round(progress*270)+'deg)'}}>↻</span>
  </div>;
}
