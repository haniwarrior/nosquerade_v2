import {referenceMatches} from '../post/comment';
import type { Note } from '../timeline/store';
import type { EventReference } from '../post/reply';
import { LookupError, type Lookup } from '../nostr/repository';
export interface DetailState {
  referenceType?:'reply'|'quote'|'repost'|'reaction';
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
  private trail: (EventReference&{referenceType:'reply'|'quote'|'repost'|'reaction'})[]=[];
  private origin='';
  private abort?:AbortController;
  private revision=0;
  constructor(private lookup: Lookup) {}
  getSnapshot=()=>this.state;
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};};
  private publish(state: DetailState) {this.state=state;this.listeners.forEach(fn=>fn());}
  open=(target:EventReference,origin:string,referenceType:'reply'|'quote'|'repost'|'reaction'='reply')=>{
    this.origin=origin;this.trail=[{...target,referenceType}];this.load(this.trail[0]);
  };
  follow=(target:EventReference,referenceType:'reply'|'quote'|'repost'|'reaction'='reply')=>{
    if(this.state.status!=='ready') return;
    if(target.id===this.origin || this.trail.some(ref=>ref.id===target.id)) {
      this.publish({...this.state,message:'循環した参照のため、これ以上さかのぼれません。'});return;
    }
    if(this.trail.length>=32) {
      this.publish({...this.state,message:'32件までさかのぼりました。戻るか、モーダルを閉じてください。'});return;
    }
    this.trail.push({...target,referenceType});this.load(this.trail[this.trail.length-1]);
  };
  back=()=>{
    if(this.trail.length<2) return;
    this.trail.pop();this.load(this.trail[this.trail.length-1]);
  };
  close=()=>{
    this.revision++;this.abort?.abort();this.abort=undefined;
    this.trail=[];this.publish(initial);
  };
  private load(target:EventReference&{referenceType:'reply'|'quote'|'repost'|'reaction'}) {
    this.abort?.abort();const controller=new AbortController();this.abort=controller;
    const revision=++this.revision;
    // Join a visible Quote's in-flight lookup before hiding/aborting background previews.
    let pending:Promise<Note>;try{pending=this.lookup(target,controller.signal);}catch(error){pending=Promise.reject(error);}
    this.publish({open:true,referenceType:target.referenceType,status:'loading',canBack:this.trail.length>1});
    pending.then(note=>{
      if(!referenceMatches(target,note))throw new LookupError('invalid');
      if(target.referenceType==='reaction'&&(note.id!==target.id||note.kind!==1||!target.expectedAuthor||note.pubkey!==target.expectedAuthor))throw new LookupError('invalid');
      return note;
    }).then(note=>{
      if(revision!==this.revision || controller.signal.aborted) return;
      this.publish({open:true,referenceType:target.referenceType,status:'ready',note,canBack:this.trail.length>1});
    },error=>{
      if(revision!==this.revision || controller.signal.aborted) return;
      const label=target.referenceType==='reaction'?'リアクション対象':target.referenceType==='quote'?'引用元':target.referenceType==='repost'?'元投稿':'返信先';
      const message=error instanceof LookupError && error.code==='not-found' ? `${label}の投稿が見つかりませんでした。`
        : error instanceof LookupError && error.code==='timeout' ? `${label}の取得がタイムアウトしました。`
        : `${label}の取得に失敗しました。接続先での閲覧制限や通信状態を確認してください。`;
      this.publish({open:true,referenceType:target.referenceType,status:'error',message,canBack:this.trail.length>1});
    });
  }
}
