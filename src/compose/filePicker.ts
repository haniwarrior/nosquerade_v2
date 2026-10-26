/** Suppress native-dialog dismissal only during the OS picker and its return event turn. */
export class FilePickerGuard{
 active=false;private frame?:number;
 constructor(private schedule=(fn:()=>void)=>requestAnimationFrame(fn),private cancel=(id:number)=>cancelAnimationFrame(id)){}
 start=()=>{if(this.frame!==undefined)this.cancel(this.frame);this.frame=undefined;this.active=true;};
 finish=()=>{if(this.frame!==undefined)this.cancel(this.frame);this.frame=this.schedule(()=>{this.frame=undefined;this.active=false;});};
 dispose=()=>{if(this.frame!==undefined)this.cancel(this.frame);this.frame=undefined;this.active=false;};
}
