/** An explicit URL switch, not persistent preferences or a development-build assumption. */
export const swipeDiagnosticsFlag=(search:string)=>new URLSearchParams(search).get('swipeDiagnostics')==='1';
export const SWIPE_DIAGNOSTIC_LIMIT=240;
export interface SwipeDiagnosticRow {at:number;modal:string;event:string;facts:Record<string,string|number|boolean>}
const fields=new Set(('touchX touchY inlineY inlineOpacity backdropOpacity attempted target parent handle hit hitDialog reason phase kind trusted cancelable prevented beforePrevented touches changed eventPhase open visible probeX probeY width height visualWidth visualHeight offsetTop offsetLeft scale touchAction overflowY scrollHeight clientHeight chain selector dx dy distance opacity dim translate transform top bottom modalHeight requestedY requestedOpacity computedOpacity elapsed firstMoveMs seq tracking closing mutations childChanges openChanges translateSupported listening').split(' '));
/** No raw Event/DOM objects, attributes, textContent, URL, content, tags, identity or storage. */
export class SwipeDiagnosticBuffer {
 private rows:SwipeDiagnosticRow[]=[];private sequence=0;
 add(modal:string,event:string,facts:Record<string,unknown>={},at=0){
  const clean:SwipeDiagnosticRow['facts']={};
  for(const [key,value] of Object.entries(facts))if(fields.has(key)){
   if(typeof value==='number'&&Number.isFinite(value))clean[key]=Math.round(value*10)/10;
   else if(typeof value==='boolean')clean[key]=value;
   else if(typeof value==='string'&&value.length<=240&&!/(?:[a-f0-9]{64}|npub1|nsec1|nostr:|https?:)/i.test(value))clean[key]=value;
  }
  this.rows.push({at:Math.round(at*10)/10,modal,event,facts:clean});if(this.rows.length>SWIPE_DIAGNOSTIC_LIMIT)this.rows.shift();this.sequence++;
 }
 snapshot=()=>this.rows.map(row=>({...row,facts:{...row.facts}}));
 revision=()=>this.sequence;
 clear=()=>{this.rows=[];this.sequence++;};
}
const knownClasses=new Set(('post-modal post-modal__toolbar post-modal__content post-top post-badges post-card post-card--detail post-card__content post-card__footer reply-badge quote-badge repost-badge mention-badge reaction-badge user-info user-info__header user-info__close user-info__list user-info__row user-info__avatar user-info__names compose-modal compose-modal__header composer composer__input composer__buttons composer__btn media-modal media-modal__surface media-modal__surface--video media-modal__surface--image media-modal__photo nosskey-overlay emoji-modal modal-swipe close-control').split(' '));
/** Never include arbitrary classes/IDs/data attributes that could contain a key. */
export function swipeElementLabel(node:EventTarget|null):string {
 if(!node)return 'null';const n=node as Node;if(n.nodeType===3)return '#text';
 const el=node as Element;if(typeof el.localName!=='string')return 'other';
 const tag=/^[a-z][a-z0-9-]{0,30}$/.test(el.localName)?el.localName:'element';
 const classes=Array.from(el.classList??[]).filter(c=>knownClasses.has(c)).slice(0,3);
 return tag+classes.map(c=>'.'+c).join('');
}
