import {lightningAddress} from '../profile/lightning';
/** Plain selectable text; never a wallet link or a network lookup. */
export function LightningAddress({value}:{value?:string}){
 const address=lightningAddress(value);
 return address?<p className="user-page__lightning" aria-label="Lightningアドレス"><span aria-hidden="true">⚡</span> <span>{address}</span></p>:null;
}
