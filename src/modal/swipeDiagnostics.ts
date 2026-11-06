import {SwipeDiagnosticBuffer,swipeDiagnosticsFlag,swipeElementLabel} from './swipeDiagnosticData';
const enabled=typeof window!=='undefined'&&swipeDiagnosticsFlag(window.location.search);
const buffer=new SwipeDiagnosticBuffer(),started=typeof performance!=='undefined'?performance.now():0;
let activeTouches=0,renderDeferred=false;
let installed=false,modalNumber=0,renderTimer:ReturnType<typeof setTimeout>|undefined,bodyPanel:HTMLElement|undefined,bodyLog:HTMLElement|undefined,bodyStatus:HTMLElement|undefined;
const probes:Array<()=>void>=[];
const scopes=new WeakMap<HTMLDialogElement,string>(),views=new Set<HTMLElement>(),moveCounts=new Map<string,{count:number;at:number}>();
export type SwipeTrace=((event:string,facts?:Record<string,unknown>)=>void)&{dispose:()=>void;wants:(event:string)=>boolean;probe:(event:string,facts:()=>Record<string,unknown>)=>void};
const now=()=>performance.now()-started;
const ignore=(target:EventTarget|null)=>target instanceof Element&&!!target.closest('[data-swipe-diagnostics]');
function schedule(){if(activeTouches){renderDeferred=true;return;}if(renderTimer===undefined)renderTimer=setTimeout(()=>{renderTimer=undefined;if(activeTouches){renderDeferred=true;return;}renderDeferred=false;render();},200);}
function rowText(row:ReturnType<SwipeDiagnosticBuffer['snapshot']>[number]){return `${row.at} ${row.modal} ${row.event} ${JSON.stringify(row.facts)}`;}
function render(){
 for(const probe of probes.splice(0))probe();
 const rows=buffer.snapshot(),last=rows.at(-1);if(bodyStatus)bodyStatus.textContent=`スワイプ診断 ON（${rows.length}/240）`;if(bodyLog)bodyLog.textContent=rows.map(rowText).join('\n');
 for(const view of views)view.textContent='診断 ON / 指を離すと更新・閉じてコピー\n'+rows.slice(-4).map(rowText).join('\n');
 if(last&&bodyPanel)bodyPanel.dataset.lastSwipeEvent=last.event;
}
function write(modal:string,event:string,facts:Record<string,unknown>={}){buffer.add(modal,event,facts,now());schedule();}
function sample(modal:string,event:string){
 const key=modal+event,previous=moveCounts.get(key)??{count:0,at:-1000};previous.count++;const time=now(),accept=previous.count<=3||time-previous.at>=100;
 if(accept)previous.at=time;moveCounts.set(key,previous);if(moveCounts.size>128)moveCounts.delete(moveCounts.keys().next().value!);return accept;
}
export function swipeTouchFacts(e:TouchEvent){const touch=e.touches?.[0]??e.changedTouches?.[0];return {touchX:touch?.clientX,touchY:touch?.clientY,target:swipeElementLabel(e.target),parent:swipeElementLabel(e.target instanceof Node?e.target.parentElement:null),trusted:e.isTrusted,cancelable:e.cancelable,prevented:e.defaultPrevented,touches:e.touches?.length??0,changed:e.changedTouches?.length??0,eventPhase:e.eventPhase};}
export function swipeViewportFacts(){const v=window.visualViewport;return {width:innerWidth,height:innerHeight,visualWidth:v?.width,visualHeight:v?.height,offsetTop:v?.offsetTop,offsetLeft:v?.offsetLeft,scale:v?.scale};}
export function swipeHandleFacts(handle:Element){
 const style=getComputedStyle(handle),chain:string[]=[];let el:Element|null=handle;
 for(let i=0;el&&i<6;i++,el=el.parentElement){const s=getComputedStyle(el);chain.push(`${swipeElementLabel(el)}[ta=${s.touchAction},oy=${s.overflowY}]`);}
 return {touchAction:style.touchAction,overflowY:style.overflowY,scrollHeight:handle.scrollHeight,clientHeight:handle.clientHeight,chain:chain.join(' > ').slice(0,240)};
}
export function initializeSwipeDiagnostics(){
 if(!enabled||installed||typeof document==='undefined')return;installed=true;
 const css=document.createElement('style');css.textContent=`
 [data-swipe-diagnostics] {box-sizing:border-box;color:#fff!important;background:#101820ed!important;font:10px/1.35 ui-monospace,monospace;text-align:left;border:1px solid #64748b;border-radius:5px;overflow-wrap:anywhere;white-space:pre-wrap;}
 .swipe-diag-panel {position:fixed;left:8px;bottom:max(8px,env(safe-area-inset-bottom));width:min(360px,calc(100vw - 16px));max-height:38vh;overflow:auto;padding:6px;z-index:999;}
 .swipe-diag-panel summary {cursor:pointer;font-weight:bold;} .swipe-diag-panel pre {white-space:pre-wrap;margin:6px 0;} .swipe-diag-panel button {font:12px system-ui;margin:4px;padding:4px 8px;color:#111;background:#fff;border:1px solid #aaa;border-radius:4px;}
 .swipe-diag-inline {position:absolute;left:4px;right:4px;bottom:4px;max-height:min(90px,26%);overflow:hidden;padding:3px;pointer-events:none;z-index:100;user-select:none;}
 `;document.head.append(css);
 const panel=document.createElement('details');panel.dataset.swipeDiagnostics='';panel.className='swipe-diag-panel';
 const status=document.createElement('summary');bodyStatus=status;status.textContent='スワイプ診断 ON';
 const hint=document.createElement('p');hint.textContent='記録はこの画面内のみ。操作後にモーダルを閉じてコピーしてください。診断を終了するにはURLのswipeDiagnosticsを削除して再読み込み。';
 const log=document.createElement('pre');bodyLog=log;const copy=document.createElement('button');copy.type='button';copy.textContent='診断をコピー';
 copy.onclick=async()=>{const text=JSON.stringify({version:1,syntheticNotice:'trusted=falseは合成入力',rows:buffer.snapshot()},null,2);try{await navigator.clipboard.writeText(text);copy.textContent='コピーしました';}catch{log.textContent=text;const selection=getSelection(),range=document.createRange();range.selectNodeContents(log);selection?.removeAllRanges();selection?.addRange(range);copy.textContent='表示ログを選択しました';}};
 const clear=document.createElement('button');clear.type='button';clear.textContent='クリア';clear.onclick=()=>{buffer.clear();moveCounts.clear();render();};
 panel.append(status,hint,copy,clear,log);document.body.append(panel);bodyPanel=panel;
 const observe=(e:TouchEvent,phase:string)=>{
  if(phase==='capture'){activeTouches=e.touches?.length??0;if(!activeTouches&&renderDeferred)schedule();}
  if(ignore(e.target))return;const target=e.target instanceof Element?e.target:e.target instanceof Node?e.target.parentElement:null,dialog=target?.closest('dialog');if(!dialog)return;
  if(dialog.classList.contains('nosskey-overlay'))return; // Never inspect approval/iframe content.
  const modal=scopes.get(dialog)??'untracked-dialog';if(e.type==='touchmove'&&!sample(modal,'document-'+phase))return;
  write(modal,`document.${phase}.${e.type}`,swipeTouchFacts(e));
 };
 for(const type of ['touchstart','touchmove','touchend','touchcancel'] as const){document.addEventListener(type,e=>observe(e,'capture'),{capture:true,passive:true});document.addEventListener(type,e=>observe(e,'bubble'),{passive:true});}
 // Release display deferral if the browser interrupts a touch without a final event.
 const interrupted=()=>{activeTouches=0;schedule();};window.addEventListener('blur',interrupted);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')interrupted();});
 write('page','diagnostic.enabled',{translateSupported:CSS.supports('translate','0 1px'),...swipeViewportFacts()});
}
/** No listeners, DOM probes, UI, persistence or network are initialized with the switch absent. */
export function swipeTrace(dialog:HTMLDialogElement):SwipeTrace|undefined {
 if(!enabled)return;initializeSwipeDiagnostics();const modal=`${dialog.classList.contains('media-modal')?'media':dialog.classList.contains('post-modal')?'detail':dialog.classList.contains('user-info')?'users':'composer'}-${++modalNumber}`;scopes.set(dialog,modal);
 const view=document.createElement('pre');view.dataset.swipeDiagnostics='';view.className='swipe-diag-inline';view.setAttribute('aria-hidden','true');dialog.append(view);views.add(view);
 const trace=((event:string,facts:Record<string,unknown>={})=>{if(['move.received','direction.down','preventDefault','direction.wait-or-reject'].includes(event)&&!sample(modal,event))return;write(modal,event,facts);}) as SwipeTrace;
 trace.wants=event=>sample(modal,event);trace.probe=(event,facts)=>{if(probes.length<12)probes.push(()=>write(modal,event,{...facts(),reason:'deferred-until-fingers-up'}));};
 trace.dispose=()=>{trace('hook.detach');views.delete(view);view.remove();scopes.delete(dialog);};trace('hook.attach',{kind:dialog.querySelector('video')?'video':dialog.querySelector('figure')?'image':dialog.classList.contains('post-modal')?'detail':dialog.classList.contains('user-info')?'users':'composer',open:dialog.open,listening:'dialog-touchstart-passive-true'});return trace;
}
