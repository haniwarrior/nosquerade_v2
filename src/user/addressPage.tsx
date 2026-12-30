import {useEffect,useLayoutEffect,useMemo,useState} from 'react';
import {canonicalAddress,nip05Verifier} from '../profile/nip05';
import type {ProfileInfoLookup} from '../profile/query';
import type {PageTransport,PageTransportFactory} from '../components/UserPage';
import {UserPageQuery} from './pageQuery';

const messages={
 offline:'NIP-05情報を取得できませんでした',
 missing:'指定されたNIP-05アドレスが見つかりませんでした',
 invalid:'NIP-05情報が正しくありません',
 unavailable:'プロフィールを確認できませんでした',
 mismatch:'NIP-05アドレスが一致しません',
};
type Result={visit:object;ready?:{pubkey:string;query:PageTransport};error?:keyof typeof messages;fallback?:string};

// Keep the discovery pool alive for the existing UserPage after the round trip.
export function useAddressPage(address:string|undefined,id:string,lookup:ProfileInfoLookup|undefined,
 create:PageTransportFactory|undefined,restore:()=>number){
 const visit=useMemo(()=>({address,id}),[address,id,lookup,create]);
 const [attempt,setRetry]=useState<{visit:object}>();
 const retry=attempt?.visit===visit;
 const [result,setResult]=useState<Result>();
 const current=address&&result?.visit===visit?result:undefined;
 useEffect(()=>{
  if(!address)return;
  const controller=new AbortController(),{signal}=controller;
  let query:PageTransport|undefined,unsubscribe:(()=>void)|undefined;
  let showing=false;
  const fail=(error:keyof typeof messages,fallback?:string)=>{
   if(!signal.aborted&&!showing){unsubscribe?.();query?.dispose();query=undefined;setResult({visit,error,fallback});}
  };
  async function check(raw:string){
   // Avoid starting a request for an immediately discarded mount.
   await Promise.resolve();
   const resolved=await nip05Verifier.resolve(raw,signal,0,retry);
   if(signal.aborted)return;
   if(resolved.status!=='found')return fail(resolved.status==='cancelled'?'offline':resolved.status);
   const {pubkey}=resolved;
   try{
    const q=query=create?create(pubkey):new UserPageQuery(pubkey);
    // Only verified repository entries can open the page before the query finishes.
    const update=()=>{
     if(signal.aborted)return;
     const info=lookup?.peekVerified?.(pubkey);
     if(!info)return;
     const matches=canonicalAddress(info.nip05??'')===raw;
     if(matches===showing)return;
     showing=matches;
     if(matches)setResult({visit,ready:{pubkey,query:q}});
     else setResult({visit,error:'mismatch',fallback:pubkey});
    };
    unsubscribe=lookup?.subscribe?.(pubkey,update);
    update();
    async function readProfile(){
     if(!lookup)return q.info(signal);
     // Session restoration can clear the owner and then reset the read relays.
     // Resume only a superseded request, never a missing profile or navigation.
     for(let resets=0;;resets++){
      const revision=lookup.revision?.();
      try{
       return await lookup({pubkey},signal,{priority:0,refresh:true,address:raw,force:retry,
        fetch:q.profile?(_,s,progress)=>q.profile!(s,raw,progress):undefined});
      }catch(error){
       if(signal.aborted||resets>=2||!(error instanceof Error)||error.name!=='AbortError'||
          revision===lookup.revision?.())throw error;
      }
     }
    }
    const result=await readProfile();
    if(signal.aborted||showing)return;
    const info=lookup?.peekVerified?lookup.peekVerified(pubkey):result;
    if(!info)return fail('unavailable',pubkey);
    if(canonicalAddress(info.nip05??'')!==raw)return fail('mismatch',pubkey);
    showing=true;
    setResult({visit,ready:{pubkey,query:q}});
   }catch{fail('unavailable',pubkey);}
  }
  setResult(undefined);
  void check(address);
  return ()=>{controller.abort();unsubscribe?.();query?.dispose();};
 },[address,visit,lookup,create,attempt]);
 useLayoutEffect(()=>{
  if(!current?.ready)return;
  const frame=restore();
  return ()=>cancelAnimationFrame(frame);
 },[current,restore]);
 return {...current,retry:()=>{setResult(undefined);setRetry({visit});}};
}

export function AddressStatus({page,open}:{page:ReturnType<typeof useAddressPage>;open:(key:string)=>void}){
 const {error,fallback}=page;
 if(!error)return <p className="empty" role="status">NIP-05を確認中…</p>;
 return <section className="post-card">
  <p role="alert">{messages[error]}</p>
  {(error==='offline'||fallback)&&<button className="button-neutral" onClick={page.retry}>再試行</button>}
  {fallback&&<button className="button-neutral" onClick={()=>open(fallback)}>公開鍵で開く</button>}
 </section>;
}
