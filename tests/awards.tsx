import {createRoot} from 'react-dom/client';
import {App} from '../src/App';
import {AccountController} from '../src/account/controller';
import {Preferences} from '../src/account/preferences';
import {TimelineStore,type Note} from '../src/timeline/store';
import {Awards} from '../src/user/awards';
import {seckeySigner} from '@rx-nostr/crypto';
import '../src/styles/tokens.css';import '../src/styles/base.css';import '../src/styles/layout.css';import '../src/styles/post-card.css';

const result=document.querySelector('output')!;
const btn=(label:string,root:ParentNode=document)=>[...root.querySelectorAll('button')].find(b=>b.textContent===label&&b.getClientRects().length);
const get=(sel:string)=>document.querySelector<HTMLButtonElement>(sel);
const wait=async(fn:()=>unknown,msg:string)=>{for(let i=0;i<65;i++){if(fn())return;await new Promise(r=>setTimeout(r,20));}throw Error(msg);};
async function run(){
 const warm=location.search.includes('warm');
 let offline=location.search.includes('retry');
 history.replaceState({},'','/');
 const signer=seckeySigner('8'.repeat(64)),key=await signer.getPublicKey(),issuer=seckeySigner('7'.repeat(64)),author=await issuer.getPublicKey();
 const store=new TimelineStore(1,[]);store.reset(false,key);
 const provider={getPublicKey:async()=>key,signEvent:(e:Parameters<typeof signer.signEvent>[0])=>signer.signEvent(e)};
 const follow=await signer.signEvent({kind:3,created_at:1,content:'',tags:[['p',author]]});
 const account=new AccountController({provider:()=>provider,preferences:new Preferences({getItem:()=>null,setItem:()=>{},removeItem:()=>{}}),setRelays:()=>{},query:async(_key,kind)=>({event:kind===3?follow:undefined,complete:true,responded:1,total:1})});
 await account.login();await wait(()=>account.getSnapshot().follow.status==='ready','login');
 const event=await issuer.signEvent({kind:8,tags:[['a','30009:'+author+':test'],['p',author],['p',key]],created_at:2,content:''});
 const def=await issuer.signEvent({kind:30009,tags:[['d','test'],['name','テスト賞'],['description','テスト用の説明']],created_at:1,content:''});
 const events:Note[]=[def];
 localStorage.removeItem('nosquerade.publishedBadges.'+key);
 const awards=new Awards(key,account,async filters=>({complete:!offline,events:events.filter(e=>filters.some(f=>f.kinds.includes(e.kind)))}),
  async e=>{events.push(e);return {accepted:true,relays:[]};},store.setAwards,()=>true);
 await awards.offer(event,true,true);
 createRoot(document.getElementById('root')!).render(<App getAwards={()=>awards} store={store} account={account} getEventPage={async()=>event} getProfileInfo={async()=>({displayName:'授与者'})}/>);
 if(offline){
  await wait(()=>get('.award-image'),'badge');
  if(warm)document.documentElement.dataset.kotatsu='on';
  get('.award-image')!.click();
  await wait(()=>get('dialog[open]')&&btn('再試行',get('dialog[open]')!),'retry');
  const dialog=get('dialog[open]')!;
  const retryStyle=getComputedStyle(btn('再試行',dialog)!);
  if(retryStyle.boxShadow==='none'||document.documentElement.scrollWidth>innerWidth)throw Error('retry layout');
  if(!dialog.textContent?.includes('公開バッジ一覧')||btn('受け取る',dialog))throw Error('source guard');
  offline=false;btn('再試行',dialog)!.click();
  await wait(()=>btn('受け取る',dialog),'recovered');
  if(events.length!==1)throw Error('unexpected publish');
  result.textContent='PASS retry '+retryStyle.backgroundColor;return;
 }
 await wait(()=>btn('受け取る'),'accept button');
 if(warm)document.documentElement.dataset.kotatsu='on';
 get('button[aria-label=設定]')!.click();
 await wait(()=>get('.settings-menu'),'settings');
 const rows=[...document.querySelectorAll('.settings-menu > button')];
 if(rows.length!==4||rows.some(row=>!row.textContent?.trim()||!row.getClientRects().length))throw Error('settings rows');
 btn('← 戻る',get('[aria-label="設定トップ"]')!)!.click();
 await wait(()=>btn('受け取る'),'return');
 await new Promise(r=>setTimeout(r,2100));
 const style=getComputedStyle(btn('受け取る')!);
 const color=style.backgroundColor;
 if(document.documentElement.scrollWidth>innerWidth||style.boxShadow==='none')throw Error('layout');
 get('[aria-label="自分宛て"]')!.click();await wait(()=>get('[data-feed="inbox"] .award-card'),'inbox');
 get('[data-feed="inbox"] .award-image')!.click();
 await wait(()=>get('dialog[open] .award-actions button'),'modal');
 if(events.length!==1||document.querySelectorAll('dialog[open] .award-actions button').length!==1)throw Error('actions');
 get('dialog[open] .award-actions button')!.click();
 await wait(()=>awards.status(event)==='received','accept '+awards.notice);
 if(Number(events.length)!==2||events[1].kind!==10008)throw Error('publish');
 result.textContent='PASS '+innerWidth+' '+color;
}
run().catch(e=>result.textContent='FAIL '+e.message);
