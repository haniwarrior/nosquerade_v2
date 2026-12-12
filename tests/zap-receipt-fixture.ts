import {seckeySigner} from '@rx-nostr/crypto';
import {sha256} from '@noble/hashes/sha2.js';
import {bytesToHex,hexToBytes} from '@noble/hashes/utils.js';
import {invoiceCodec,zapRequest,verifyDescriptionInvoice} from '../src/zap/payment';
import {zapJsonHash} from '../src/zap/diagnostics';
import type {ZapRecord} from '../src/zap/history';
import type {Note} from '../src/timeline/store';
export async function receiptFixture(options:{at?:number;expiry?:number;preimage?:boolean;reorder?:boolean;target?:Note}={}){
 const sender=seckeySigner('4'.repeat(64)),recipient=seckeySigner('5'.repeat(64)),provider=seckeySigner('6'.repeat(64)),owner=await sender.getPublicKey(),receiver=await recipient.getPublicKey(),issuer=await provider.getPublicKey(),at=options.at??Math.floor(Date.now()/1000)-60;
 const target=options.target??await recipient.signEvent({kind:1,created_at:at-1,content:'mock receipt target',tags:[]});
 const info={endpoint:'https://wallet.example/.well-known/lnurlp/me',callback:'https://wallet.example/callback',nostrPubkey:issuer,minSendable:1000,maxSendable:1000000,metadata:'[["text/plain","test"]]'};
 const request=await sender.signEvent(zapRequest(target,receiver,21000,info,['wss://relay.example'],at)),raw=JSON.stringify(request),preimage='11'.repeat(32),paymentHash=bytesToHex(sha256(hexToBytes(preimage))),codec=await invoiceCodec();
 const invoiceAt=at+1,invoice=codec.sign(codec.encode({timestamp:invoiceAt,millisatoshis:'21000',tags:[{tagName:'payment_hash',data:paymentHash},{tagName:'payment_secret',data:'22'.repeat(32)},{tagName:'purpose_commit_hash',data:zapJsonHash(raw)},{tagName:'expire_time',data:options.expiry??3600}]}),'7'.repeat(64)).paymentRequest!;
 const stored=await verifyDescriptionInvoice(invoice,21000,undefined,true);
 const reordered=Object.fromEntries(['id','pubkey','created_at','kind','tags','content','sig'].map(k=>[k,request[k as keyof Note]])) as unknown as Note;
 const record:ZapRecord={owner,target:target.id,kind:target.kind,...(request.tags.some(t=>t[0]==='a')?{coordinate:request.tags.find(t=>t[0]==='a')![1]}:{}),recipient:receiver,request:options.reorder?reordered:request,requestJson:raw,amount:21000,endpoint:info.endpoint,nostrPubkey:issuer,relays:['wss://relay.example'],createdAt:(at+2)*1000,deadline:(at+2)*1000+7*86400000,invoice:stored,state:'invoice-issued'};
 const tags=[['p',receiver],['e',target.id],['k',String(target.kind)],...request.tags.filter(t=>t[0]==='a'),['P',owner],['description',raw],['bolt11',invoice],...(options.preimage?[['preimage',preimage]]:[])];
 const receipt=await provider.signEvent({kind:9735,created_at:at+10,content:'',tags});
 const sign=(tags:string[][],patch:Partial<{kind:number;created_at:number;content:string}>={})=>provider.signEvent({kind:9735,created_at:at+10,content:'',...patch,tags});
 return {record,receipt,sender,recipient,provider,owner,receiver,issuer,info,target,raw,preimage,codec,sign};
}
