import type {Note} from '../timeline/store';
import type {BadgePair} from './badges';

export const PENDING='nosquerade_pending_badge_awards';
export function awardPair(e:Note,owner?:string):BadgePair|undefined{
 if(e?.kind!==8||!Array.isArray(e.tags)||e.tags.length>1024||!e.tags.every(t=>Array.isArray(t)&&t.every(v=>typeof v==="string")))return;
 const refs=e.tags.filter(t=>t[0]==='a'),coordinate=refs[0]?.[1];
 if(refs.length!==1||!coordinate?.startsWith('30009:'+e.pubkey+':')||
    !e.tags.some(t=>t[0]==='p'&&/^[a-f0-9]{64}$/.test(t[1])&&(!owner||owner===t[1])))return;
 const d=coordinate.slice(71);
 if(!d||d.length>256||/[\x00-\x1f\x7f]/.test(d))return;
 return {coordinate,issuer:e.pubkey,d,award:e.id};
}
export const validAward=(e:Note)=>!!awardPair(e);
