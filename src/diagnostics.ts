export type Diagnostic=(phase:string,data?:Record<string,string|number|boolean|undefined>)=>void;
/** Opt-in development tracing only. Never records public keys, event bodies or tags. */
export function createDiagnostics(write:(record:Record<string,unknown>)=>void,limit=500):Diagnostic {
  const start=performance.now();let count=0;
  return (phase,data)=>{if(count++>=limit)return;const safe={...data};if(typeof safe.relay==='string'){try{safe.relay=new URL(safe.relay).origin;}catch{safe.relay='invalid';}}write({phase,at:new Date().toISOString(),elapsedMs:Math.round((performance.now()-start)*10)/10,...safe});};
}
export async function measured<T>(diagnostic:Diagnostic|undefined,phase:string,call:()=>Promise<T>):Promise<T>{
  const start=performance.now();diagnostic?.(`${phase}.start`);
  try{const result=await call();diagnostic?.(`${phase}.end`,{durationMs:Math.round(performance.now()-start),ok:true});return result;}
  catch(error){diagnostic?.(`${phase}.end`,{durationMs:Math.round(performance.now()-start),ok:false});throw error;}
}
