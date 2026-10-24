import type {Note} from '../timeline/store';
/** Keep only a bounded display string; do not retain profile images/about/HTML. */
export function profileName(event:Note):string|undefined{
  try{
    const data=JSON.parse(event.content) as Record<string,unknown>;
    if(!data||typeof data!=='object'||Array.isArray(data))return;
    for(const key of ['username','name','displayName','display_name']){
      const v=data[key];if(typeof v==='string'&&v.trim()&&!/[\u0000-\u001f\u007f]/.test(v))return [...v.trim()].slice(0,128).join('');
    }
  }catch{/* A broken profile falls back to the short npub. */}
}
export function validProfileContent(event:Note):boolean{
  try{const v=JSON.parse(event.content);return !!v&&typeof v==='object'&&!Array.isArray(v);}catch{return false;}
}
