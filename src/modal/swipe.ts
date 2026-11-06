export const SWIPE_THRESHOLD=120,SWIPE_CLOSE_MS=250,SWIPE_RETURN_MS=200,SWIPE_SLOP=10;
export type SwipePhase='idle'|'pending'|'dragging'|'rejected'|'settling';
/** Direction locks once, before claiming a gesture; taps and native scrolling stay native. */
export class SwipeGesture {
 phase:SwipePhase='idle';x=0;y=0;distance=0;
 start(x:number,y:number){this.phase='pending';this.x=x;this.y=y;this.distance=0;}
 move(x:number,y:number){
  if(this.phase!=='pending'&&this.phase!=='dragging')return false;
  const dx=Math.abs(x-this.x),dy=y-this.y;
  if(this.phase==='pending'){
   if(Math.max(dx,Math.abs(dy))<SWIPE_SLOP)return false;
   if(dy<=0||dy<dx*1.25){this.phase='rejected';return false;}
   this.phase='dragging';
  }
  this.distance=Math.max(0,dy);return true;
 }
 end(){const close=this.phase==='dragging'&&this.distance>=SWIPE_THRESHOLD;this.phase='settling';return close;}
 reset(){this.phase='idle';this.distance=0;}
}
export function swipeOpacity(distance:number){return Math.max(.2,1-Math.max(0,distance)/600);}
export function exitDistance(rect:{top:number;height:number},viewportBottom:number,current:number){
 return current+Math.max(0,viewportBottom-rect.top)+Math.max(16,Math.min(32,rect.height*.04));
}
export interface KeyboardEvidence {editing:boolean;layoutHeight:number;visualHeight?:number;scale?:number;baselineHeight:number}
/** A focused editor is unsafe even with a floating/hardware keyboard or missing viewport API. */
export function keyboardMayBeOpen(e:KeyboardEvidence){
 if(e.editing||e.visualHeight===undefined||!Number.isFinite(e.visualHeight)||e.visualHeight<=0||e.layoutHeight<=0)return true;
 if(e.scale!==undefined&&Math.abs(e.scale-1)>.05)return true;
 const full=Math.max(e.layoutHeight,e.baselineHeight);
 return e.visualHeight!==undefined&&full-e.visualHeight>Math.max(100,full*.18);
}
