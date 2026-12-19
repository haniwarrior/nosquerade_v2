import {hashtagTags} from '../post/hashtag';
import type {UnsignedEvent} from '../account/signer';
import {safeRelayHint} from '../nostr/relayHint';
import {MAX_EVENT_BYTES} from '../nostr/config';
import {parsePoll} from './data';
import type {Note} from '../timeline/store';
export interface PollDraft {content:string;options:{id:string;label:string}[];multiple:boolean;date:string;hour:string;minute:string}
let optionSequence=0;
export const newPollOption=()=>({id:'o'+(++optionSequence).toString(36),label:''});
const two=(n:number)=>String(n).padStart(2,'0');
export function newPollDraft(now=Date.now()):PollDraft{const d=new Date(now);d.setDate(d.getDate()+1);d.setHours(21,0,0,0);return {content:'',options:[newPollOption(),newPollOption()],multiple:false,date:`${d.getFullYear()}-${two(d.getMonth()+1)}-${two(d.getDate())}`,hour:'21',minute:'00'};}
/** Reject normalized invalid dates, DST gaps, and repeated wall-clock times. */
export function pollDeadline(draft:Pick<PollDraft,'date'|'hour'|'minute'>):number{
 if(!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)||!/^\d{2}$/.test(draft.hour)||!/^\d{2}$/.test(draft.minute))throw Error('締切日時を選択してください。');
 const [year,month,day]=draft.date.split('-').map(Number),hour=Number(draft.hour),minute=Number(draft.minute);
 if(year<1970||hour>23||minute>55||minute%5!==0)throw Error('締切日時が不正です。');
 const local=new Date(year,month-1,day,hour,minute,0,0),matches=(d:Date)=>d.getFullYear()===year&&d.getMonth()===month-1&&d.getDate()===day&&d.getHours()===hour&&d.getMinutes()===minute;
 if(!matches(local))throw Error('存在しないローカル日時です。別の締切日時を選択してください。');
 const offsets=new Set<number>();for(let h=-48;h<=48;h+=6)offsets.add(new Date(local.getTime()+h*3600000).getTimezoneOffset());
 const instants=[...offsets].map(offset=>Date.UTC(year,month-1,day,hour,minute)+offset*60000).filter(time=>matches(new Date(time)));
 if(instants.length!==1)throw Error('曖昧なローカル日時です。別の締切日時を選択してください。');return instants[0]/1000;
}
export function pollPayload(draft:PollDraft,writeUrls:readonly string[],imeta:string[][]=[],now=Math.floor(Date.now()/1000)):UnsignedEvent{
 const relays=[...new Set(writeUrls.map(safeRelayHint).filter((url):url is string=>!!url))].slice(0,4);
 if(!relays.length)throw Error('安全な投票受付先のwriteリレーがありません。');
 if(!draft.content.trim())throw Error('質問文を入力してください。');
 if(draft.options.length<2||draft.options.length>64||draft.options.some(o=>!o.label.trim()))throw Error('2〜64件の空欄でない選択肢を入力してください。');
 const endsAt=pollDeadline(draft);if(endsAt<=now)throw Error('現在より未来の締切日時を選択してください。');
 const event:UnsignedEvent={kind:1068,created_at:now,content:draft.content,tags:[...draft.options.map(o=>['option',o.id,o.label]),...relays.map(url=>['relay',url]),['polltype',draft.multiple?'multiplechoice':'singlechoice'],['endsAt',String(endsAt)],...structuredClone(imeta),...hashtagTags(draft.content)]};
 if(parsePoll(event as Note).error)throw Error('アンケートの選択肢・締切・投票先を確認してください。');
 if(new TextEncoder().encode(JSON.stringify(event)).length>MAX_EVENT_BYTES-1024)throw Error('アンケートが投稿サイズの上限を超えています。');return event;
}
