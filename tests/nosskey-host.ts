import {NosskeyIframeHost,type NostrEvent} from 'nosskey-iframe';
import {seckeySigner} from '@rx-nostr/crypto';
// Test-only same-origin host; no real passkeys, wallet, relays or outside traffic.
const signer=seckeySigner('1'.repeat(64)),other=seckeySigner('2'.repeat(64));
const mock={missing:false,switched:false,pending:false,requests:[] as string[],resolve:undefined as ((v:boolean)=>void)|undefined};
Object.assign(window,{nossMock:mock});
const encrypt=async(peer:string,plain:string)=>'mock:'+peer+':'+plain,decrypt=async(peer:string,cipher:string)=>{const prefix='mock:'+peer+':';if(!cipher.startsWith(prefix))throw Error('mock peer mismatch');return cipher.slice(prefix.length);};
const host=new NosskeyIframeHost({allowedOrigins:[location.origin],manager:{hasKeyInfo:()=>!mock.missing,getPublicKey:()=>signer.getPublicKey(),signEvent:async(e:NostrEvent)=>(mock.switched?other:signer).signEvent(e as Parameters<typeof signer.signEvent>[0]),nip04Encrypt:encrypt,nip04Decrypt:decrypt,nip44Encrypt:encrypt,nip44Decrypt:decrypt},onConsent:async request=>{mock.pending=true;mock.requests.push(request.method);document.getElementById('request')!.textContent=request.method;return new Promise<boolean>(resolve=>{mock.resolve=v=>{mock.pending=false;resolve(v);};});}});
document.getElementById('approve')!.onclick=()=>mock.resolve?.(true);document.getElementById('reject')!.onclick=()=>mock.resolve?.(false);host.start();
