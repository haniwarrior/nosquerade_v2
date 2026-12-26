import {createRoot} from 'react-dom/client';
import {App} from '../src/App';
import {AccountController} from '../src/account/controller';
import {Preferences} from '../src/account/preferences';
import {TimelineStore,type Note} from '../src/timeline/store';
import {Awards} from '../src/user/awards';
import {PENDING} from '../src/user/award';
import {seckeySigner} from '@rx-nostr/crypto';
import '../src/styles/tokens.css';import '../src/styles/base.css';import '../src/styles/layout.css';import '../src/styles/post-card.css';

const result=document.querySelector('output')!;
const btn=(label:string,root:ParentNode=document)=>[...root.querySelectorAll('button')].find(b=>b.textContent===label&&b.getClientRects().length);
const get=(sel:string)=>document.querySelector<HTMLButtonElement>(sel);
const wait=async(fn:()=>unknown,msg:string)=>{for(let i=0;i<65;i++){if(fn())return;await new Promise(r=>setTimeout(r,20));}throw Error(msg);};
async function run(){
 const warm=location.search.includes('warm');
 history.replaceState({},'','/');
 const signer=seckeySigner('8'.repeat(64)),key=await signer.getPublicKey(),issuer=seckeySigner('7'.repeat(64)),author=await issuer.getPublicKey();
 const store=new TimelineStore(1,[]);store.reset(false,key);
 const provider={getPublicKey:async()=>key,signEvent:(e:Parameters<typeof signer.signEvent>[0])=>signer.signEvent(e),
  nip44:{encrypt:async()=> 'Ag'+'A'.repeat(130),decrypt:async()=>{throw Error();}}};
 const follow=await signer.signEvent({kind:3,created_at:1,content:'',tags:[['p',author]]});
 const account=new AccountController({provider:()=>provider,preferences:new Preferences({getItem:()=>null,setItem:()=>{},removeItem:()=>{}}),setRelays:()=>{},query:async(_key,kind)=>({event:kind===3?follow:undefined,complete:true,responded:1,total:1})});
 await account.login();await wait(()=>account.getSnapshot().follow.status==='ready','login');
 const event=await issuer.signEvent({kind:8,tags:[['a','30009:'+author+':test'],['p',author],['p',key]],created_at:2,content:''});
 const def=await issuer.signEvent({kind:30009,tags:[['d','test'],['name','テスト賞'],['description','テスト用の説明']],created_at:1,content:''});
 const events:Note[]=[def];
 localStorage.removeItem(PENDING+key);localStorage.removeItem('nosquerade.publishedBadges.'+key);
 const awards=new Awards(key,account,async filters=>({complete:true,events:events.filter(e=>filters.some(f=>f.kinds.includes(e.kind)))}),
  async e=>{events.push(e);return {accepted:true,relays:[]};},store.setAwards,()=>true);
 await awards.start();await awards.offer(event,true,true);
 createRoot(document.getElementById('root')!).render(<App getAwards={()=>awards} store={store} account={account} getEventPage={async()=>event} getProfileInfo={async()=>({displayName:'授与者'})}/>);
 await wait(()=>get('.award-notice')&&btn('受け取る'),'notification '+document.body.innerText);
 if(warm)document.documentElement.dataset.kotatsu='on';
 await new Promise(r=>setTimeout(r,2100));
 const style=getComputedStyle(btn('受け取る')!);
 const color=style.backgroundColor;
 if(document.documentElement.scrollWidth>innerWidth||style.boxShadow==='none')throw Error('layout');
 get('[aria-label="自分宛て"]')!.click();await wait(()=>get('[data-feed="inbox"] .award-card'),'inbox');
 get('.award-notice')!.click();await wait(()=>get('[aria-label="イベント単独ページ"] .award-card'),'nevent');
 btn('保留にする')!.click();await wait(()=>awards.pending.length&&!awards.busy,'hold');
 get('.page-navigation button')!.click();await wait(()=>get('button[aria-label=設定]')&&!get('.page-navigation'),'back');
 get('button[aria-label=設定]')!.click();await wait(()=>btn('保留中のバッジ›'),'settings');
 btn('保留中のバッジ›')!.click();await wait(()=>get('.account-panel .award-image'),'held');
 get('.account-panel .award-image')!.click();await wait(()=>get('dialog[open] .award-actions button'),'modal');
 get('dialog[open] .award-actions button')!.click();await wait(()=>awards.status(event)==='received'&&get('[aria-label="設定トップ"]')&&!btn('保留中のバッジ›'),'accept '+awards.notice);
 result.textContent='PASS '+innerWidth+' '+color;
 localStorage.removeItem(PENDING+key);localStorage.removeItem('nosquerade.publishedBadges.'+key);
}
run().catch(e=>result.textContent='FAIL '+e.message);
