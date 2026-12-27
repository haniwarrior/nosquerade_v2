import {safeRelayHint} from './relayHint';

// Unlike a relay hint this address can come directly from a shared page URL.
export function publicRelay(raw:string){
 if(!/^wss:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?(?:\/[^?#\\]*)?$/i.test(raw)||
    /%(?![a-f0-9]{2})|%(?:0[0-9a-f]|1[0-9a-f]|7f|5c)|\/(?:\.|%2e){1,2}(?:\/|$)/i.test(raw))return;
 const url=safeRelayHint(raw);
 if(!url)return;
 const {hostname,port}=new URL(url);
 if(port==='0'||/(^|\.)(?:home\.arpa|localdomain|localhost\.localdomain|nip\.io|sslip\.io|lvh\.me)$/i.test(hostname))return;
 return url;
}
export function relayPath(raw:string){
 const url=publicRelay(raw);
 return url?'/relay/'+url.slice(6):undefined;
}
export function relayRoute(path:string){
 if(!/^\/relay(?:\/|$|[?#])/.test(path))return;
 return {url:path.startsWith('/relay/')?publicRelay('wss://'+path.slice(7)):undefined};
}
