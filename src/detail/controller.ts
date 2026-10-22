import type { Note } from '../timeline/store';
import type { EventReference } from '../post/reply';
import { LookupError, type Lookup } from '../nostr/repository';
export interface DetailState {
  open: boolean;
  status: 'loading'|'ready'|'error';
  note?: Note;
  message?: string;
  canBack: boolean;
}
const initial: DetailState={open:false,status:'loading',canBack:false};
export class DetailController {
  private state=initial;
  private listeners=new Set<()=>void>();
  private trail: EventReference[]=[];
  private origin='';
  private abort?:AbortController;
  private revision=0;
  constructor(private lookup: Lookup) {}
  getSnapshot=()=>this.state;
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};};
  private publish(state: DetailState) {this.state=state;this.listeners.forEach(fn=>fn());}
  open=(target:EventReference,origin:string)=>{
    this.origin=origin;this.trail=[target];this.load(target);
  };
  follow=(target:EventReference)=>{
    if(this.state.status!=='ready') return;
    if(target.id===this.origin || this.trail.some(ref=>ref.id===target.id)) {
      this.publish({...this.state,message:'循環した参照のため、これ以上さかのぼれません。'});return;
    }
    if(this.trail.length>=32) {
      this.publish({...this.state,message:'32件までさかのぼりました。戻るか、モーダルを閉じてください。'});return;
    }
    this.trail.push(target);this.load(target);
  };
  back=()=>{
    if(this.trail.length<2) return;
    this.trail.pop();this.load(this.trail[this.trail.length-1]);
  };
  close=()=>{
    this.revision++;this.abort?.abort();this.abort=undefined;
    this.trail=[];this.publish(initial);
  };
  private load(target:EventReference) {
    this.abort?.abort();const controller=new AbortController();this.abort=controller;
    const revision=++this.revision;
    this.publish({open:true,status:'loading',canBack:this.trail.length>1});
    Promise.resolve().then(()=>this.lookup(target,controller.signal)).then(note=>{
      if(revision!==this.revision || controller.signal.aborted) return;
      this.publish({open:true,status:'ready',note,canBack:this.trail.length>1});
    },error=>{
      if(revision!==this.revision || controller.signal.aborted) return;
      const message=error instanceof LookupError && error.code==='not-found' ? '返信先の投稿が見つかりませんでした。'
        : error instanceof LookupError && error.code==='timeout' ? '返信先の取得がタイムアウトしました。'
        : '返信先の取得に失敗しました。接続先での閲覧制限や通信状態を確認してください。';
      this.publish({open:true,status:'error',message,canBack:this.trail.length>1});
    });
  }
}
