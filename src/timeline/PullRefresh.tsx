import {useLayoutEffect,useRef} from 'react';

export type RefreshFeed=(tab:'home'|'inbox',replace:()=>void)=>Promise<boolean|undefined>;
const threshold=80;
const interactive='button,a,input,select,textarea,video,audio,img,canvas,[contenteditable], [role=button], [role=dialog]';

export function PullRefresh({refresh,scope}:{refresh:()=>Promise<void>;scope:string}){
  const indicator=useRef<HTMLDivElement>(null);
  const current=useRef(refresh);
  current.current=refresh;
  useLayoutEffect(()=>{
    const spinner=indicator.current!;
    const main=spinner.closest('main')!;
    const root=main.querySelector<HTMLElement>(scope==='relay'?':scope > [data-relay-stream]':':scope > [data-home-stream]')!;
    // Never transform main: the floating composer and dialogs are its children too.
    const surfaces=scope==='relay'?[root]:main.querySelectorAll<HTMLElement>(':scope > [data-compose-inline], :scope > .composer__error, :scope > [data-home-stream]');
    const lines=Array.from(spinner.children) as HTMLElement[];
    let frame=0;
    const paint=(offset:number,count:number,drag:boolean)=>{
      cancelAnimationFrame(frame);
      for(const surface of surfaces){
        surface.toggleAttribute('data-pulling',drag);
        surface.style.transform=offset?'translate3d(0,'+offset+'px,0)':'';
      }
      spinner.toggleAttribute('data-pulling',drag);
      spinner.dataset.busy=String(running);
      spinner.dataset.ready=String(count===8);
      spinner.style.opacity=count?'1':'0';
      // The center of the gap includes the normal top inset of main.
      spinner.style.transform='translateY('+offset/2+'px) scale('+Math.min(1,offset/28)+')';
      if(count)lines.forEach((line,i)=>{line.style.opacity=i<count?'1':'0';});
    };
    const draw=()=>{
      frame=0;
      const offset=112*(1-Math.exp(-pull/92));
      paint(offset,Math.max(1,Math.floor(8*Math.min(1,pull/threshold))),true);
    };
    const html=document.documentElement;
    html.classList.add('pull-enabled');
    let start:Touch|undefined,dragging=false,pull=0,running=false,disposed=false;
    const cancel=()=>{if(dragging&&!running)paint(0,0,false);start=undefined;dragging=false;pull=0;};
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
      pull=dy;if(!frame)frame=requestAnimationFrame(draw);
    };
    const end=(e:TouchEvent)=>{
      const last=e.changedTouches?.[0];
      const ready=start&&dragging&&pull>=threshold&&!e.touches.length&&!blocked()&&
        (!last||last.identifier===start.identifier&&last.clientY-start.clientY>=threshold);
      if(!ready||running)return cancel();
      running=true;
      cancel();
      paint(56,8,false);
      void current.current().finally(()=>{
        running=false;
        if(!disposed)paint(0,0,false);
      });
    };
    root.addEventListener('touchstart',begin,{passive:true});
    root.addEventListener('touchmove',move,{passive:false});
    root.addEventListener('touchend',end);
    root.addEventListener('touchcancel',cancel);
    window.addEventListener('pagehide',cancel);
    return ()=>{
      disposed=true;cancelAnimationFrame(frame);
      html.classList.remove('pull-enabled');
      for(const surface of surfaces){
        surface.removeAttribute('data-pulling');
        surface.style.removeProperty('transform');
      }
      root.removeEventListener('touchstart',begin);
      root.removeEventListener('touchmove',move);
      root.removeEventListener('touchend',end);
      root.removeEventListener('touchcancel',cancel);
      window.removeEventListener('pagehide',cancel);
    };
  },[scope]);
  return <div className="pull-gap" aria-hidden="true">
    <div ref={indicator} className="pull-refresh">
      {Array.from({length:8},(_,i)=><span key={i} style={{transform:'rotate('+i*45+'deg)',animationDelay:(i-8)*100+'ms'}}/>)}
    </div>
  </div>;
}
