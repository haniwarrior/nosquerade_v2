/** One pointer-local timer. Moving/scrolling/cancelling suppresses the subsequent click. */
export class ReactionPress{
 private timer?:ReturnType<typeof setTimeout>;private point?:{id:number;x:number;y:number};suppress=false;
 constructor(private open:()=>void,private delay=500){}
 down(id:number,x:number,y:number){this.cancel();this.suppress=false;this.point={id,x,y};this.timer=setTimeout(()=>{this.timer=undefined;this.suppress=true;this.open();},this.delay);}
 get active(){return !!this.point;}
 move(id:number,x:number,y:number,inside=true){if(this.point?.id===id&&(!inside||Math.hypot(x-this.point.x,y-this.point.y)>8)){this.cancel();this.suppress=true;}}
 up(){if(this.timer)clearTimeout(this.timer);this.timer=undefined;this.point=undefined;}
 /** A non-hover pointer can leave after pointerup but before click. Only cancel an active press. */
 leave(){if(this.point)this.cancel();}
 cancel(){this.up();this.suppress=true;}
}
