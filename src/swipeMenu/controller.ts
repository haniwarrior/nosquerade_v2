export const MENU_WIDTH=120,RATING_MENU_WIDTH=172,MENU_EDGE=12,MENU_TOUCH_EDGE=28,MENU_DURATION=260,MENU_OVERSHOOT=8,MENU_THRESHOLD=32;
export interface MenuEntry {phase:'dragging'|'opening'|'open'|'closing';offset:number;sequence:number;keyboard:boolean;width:number}
/** Only mounted, moving/open cards are retained. No event or pending-post buffer. */
export class SwipeMenuController{
 private entries=new Map<string,MenuEntry>();private listeners=new Map<string,Set<()=>void>>();private release?:()=>void;private sequence=0;private selected?:string;private closed=new Map<string,Set<()=>void>>();private dismissBlocks=new Map<symbol,()=>void>();
 constructor(private acquire:()=>()=>void){}
 retain=()=>this.acquire();
 /** Suspend automatic dismissal without acquiring another timeline hold. */
 protectDismiss=(discard:()=>void)=>{const key=Symbol();this.dismissBlocks.set(key,discard);return ()=>{this.dismissBlocks.delete(key);};};
 get dismissalProtected(){return this.dismissBlocks.size>0;}
 private discardSelection(){const callbacks=[...this.dismissBlocks.values()];this.dismissBlocks.clear();for(const fn of callbacks)fn();}
 /** A committed move waits for the real closing animation, not a parallel timer. */
 afterClosed=(id:string,fn:()=>void)=>{let list=this.closed.get(id);if(!list)this.closed.set(id,list=new Set());list.add(fn);return ()=>{list!.delete(fn);if(!list!.size)this.closed.delete(id);};};
 get active(){return this.selected;}
 busy=()=>this.entries.size>0;
 get=(id:string)=>this.entries.get(id);
 subscribe=(id:string,fn:()=>void)=>{let list=this.listeners.get(id);if(!list)this.listeners.set(id,list=new Set());list.add(fn);return ()=>{list!.delete(fn);if(!list!.size)this.listeners.delete(id);};};
 private set(id:string,value?:MenuEntry){const was=this.busy();if(value)this.entries.set(id,value);else this.entries.delete(id);if(!was&&this.busy())this.release=this.acquire();this.listeners.get(id)?.forEach(fn=>fn());if(was!==this.busy()){if(!this.busy()){this.release?.();this.release=undefined;}}}
 private select(id:string){if(this.selected&&this.selected!==id)this.close(this.selected);this.selected=id;}
 drag=(id:string,offset:number,width=MENU_WIDTH)=>{if(this.dismissalProtected)return;this.select(id);this.set(id,{phase:'dragging',offset:Math.max(-width-MENU_OVERSHOOT,Math.min(0,offset)),sequence:++this.sequence,keyboard:false,width});};
 open=(id:string,keyboard=false,width=MENU_WIDTH)=>{if(this.dismissalProtected)return;this.select(id);this.set(id,{phase:'opening',offset:-width,sequence:++this.sequence,keyboard,width});};
 close=(id=this.selected)=>{if(!id)return;if(this.selected===id)this.selected=undefined;const entry=this.get(id);if(entry&&entry.phase!=='closing')this.set(id,{...entry,phase:'closing',offset:0,sequence:++this.sequence});};
 closeAll=()=>{for(const id of this.entries.keys())this.close(id);};
 finish=(id:string,sequence:number)=>{const entry=this.get(id);if(!entry||entry.sequence!==sequence)return;if(entry.phase==='closing'){const callbacks=[...(this.closed.get(id)??[])];this.closed.delete(id);this.set(id);for(const fn of callbacks)fn();}else if(entry.phase==='opening')this.set(id,{...entry,phase:'open'});};
 forget=(id:string)=>{this.closed.delete(id);if(this.selected===id){this.discardSelection();this.selected=undefined;}this.set(id);};
 reset=()=>{this.closed.clear();this.discardSelection();this.selected=undefined;for(const id of [...this.entries.keys()])this.set(id);};
}
/** Direction locks before any movement is claimed; vertical scrolling stays native. */
export class MenuGesture{
 phase:'idle'|'pending'|'dragging'|'rejected'='idle';private x=0;private y=0;distance=0;
 start(x:number,y:number){this.x=x;this.y=y;this.distance=0;this.phase='pending';}
 move(x:number,y:number,width=MENU_WIDTH){if(!['pending','dragging'].includes(this.phase))return false;const dx=this.x-x,dy=Math.abs(y-this.y);if(this.phase==='pending'){if(Math.max(Math.abs(dx),dy)<10)return false;if(dx<=0||dx<dy*1.25){this.phase='rejected';return false;}this.phase='dragging';}this.distance=Math.max(0,Math.min(width+MENU_OVERSHOOT,dx));return true;}
 reset(){this.phase='idle';this.distance=0;}
}
export function menuFrames(from:string,opening:boolean,width=MENU_WIDTH){const target=opening?-width:0,direction=opening?-1:1;return [{transform:from},{transform:`translateX(${target+direction*MENU_OVERSHOOT}px)`,offset:.7},{transform:`translateX(${target-direction*2}px)`,offset:.88},{transform:`translateX(${target}px)`}];}
