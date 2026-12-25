import {useState} from 'react';import {createRoot} from 'react-dom/client';import {seckeySigner} from '@rx-nostr/crypto';
import {AccountArea,type AccountPanelKind} from '../src/components/AccountPanel';import {AccountController} from '../src/account/controller';import {Preferences} from '../src/account/preferences';import {relayTags} from '../src/account/relayPolicy';import type {Note} from '../src/timeline/store';
import '../src/styles/tokens.css';import '../src/styles/base.css';import '../src/styles/layout.css';import '../src/styles/post-card.css';import '../src/styles/account.css';import '../src/styles/kotatsu.css';
const check=(v:unknown,s:string)=>{if(!v)throw Error(s);},sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));async function wait(fn:()=>unknown){for(let i=0;i<100;i++){if(fn())return;await sleep(20);}throw Error('待機超過');}
async function setup(){
 const signer=seckeySigner('1'.repeat(64)),owner=await signer.getPublicKey(),memory=new Map<string,string>(),sent:Note[]=[],applied:string[]=[];
 const preferences=new Preferences({getItem:k=>memory.get(k)??null,setItem:(k,v)=>{memory.set(k,v);},removeItem:k=>{memory.delete(k);}});preferences.save(owner,[{url:'wss://old.example',read:true,write:true}]);let remote:Note=await signer.signEvent({kind:10002,created_at:1,content:'',tags:relayTags([{url:'wss://server.example',read:true,write:true}])});
 const extension={getPublicKey:async()=>owner,signEvent:(base:any)=>signer.signEvent(base)};
 const controller=new AccountController({preferences,provider:()=>extension,setRelays:r=>{applied.push(JSON.stringify(r));},query:async(_key,kind)=>({event:kind===10002?remote:undefined,complete:true,responded:1,total:1}),publishRelays:async(event,urls)=>{sent.push(event);remote=event;return {accepted:true,relays:urls.map((url,i)=>({url,status:i===0?'accepted':'rejected'}))};}});await controller.login();
 function input(el:HTMLInputElement,value:string){Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));}
 async function run(){const out=document.getElementById('result')!;try{
 const before=JSON.stringify(controller.getSnapshot().relays);document.querySelector<HTMLInputElement>('input[name=relay-source]')!.click();await wait(()=>controller.getSnapshot().server.status==='ready');await sleep(40);check(JSON.stringify(controller.getSnapshot().relays)===before,'選択・取得は未適用');const url=document.querySelector<HTMLInputElement>('[aria-label="追加するリレーURL"]')!;input(url,'wss://added.example');await sleep(30);document.querySelector<HTMLButtonElement>('.relay-editor__add button')!.click();await sleep(30);document.querySelector<HTMLButtonElement>('.relay-save')!.click();await wait(()=>controller.getSnapshot().relayMode==='nip65');check(sent.length===1&&sent[0].kind===10002,'模擬NIP65署名公開');check(preferences.relayPolicy(owner)?.app?.[0].url==='wss://old.example','アプリ内設定保持');
 controller.errors.add(owner,'req-rejected','wss://relay.example/private?token=hidden','timeline');await sleep(40);const history=document.querySelector<HTMLDetailsElement>('.communication-history')!;check(!history.open,'初期折りたたみ');history.querySelector('summary')!.click();check(history.open,'展開');check(!history.textContent?.includes('hidden'),'秘密データなし');const count=applied.length;history.querySelector('button')!.click();check(controller.errors.getSnapshot().length===0&&applied.length===count,'履歴消去は接続不変');
 const colors=new Set<string>();
 for(const on of [true,false]){document.documentElement.dataset.kotatsu=on?'on':'off';await sleep(2200);
 const selected=document.querySelector<HTMLInputElement>('input[name=relay-source]:checked')!;
 const other=document.querySelector<HTMLInputElement>('input[name=relay-source]:not(:checked)')!;
 const style=getComputedStyle(selected),dot=getComputedStyle(selected,'::after');
 check(style.appearance==='none'&&style.borderRadius==='50%'&&dot.backgroundColor===style.borderTopColor,'ラジオの選択色');
 check(getComputedStyle(other,'::after').content==='none','未選択のラジオ');
 document.documentElement.dataset.inputModality="keyboard";
 selected.focus({preventScroll:true});
 await wait(()=>selected.matches(":focus"));
 check(document.activeElement===selected&&style.outlineStyle!=='none'&&style.outlineColor===dot.backgroundColor,'フォーカス色');
 delete document.documentElement.dataset.inputModality;
 selected.disabled=true;check(style.opacity==='0.5','無効状態');selected.disabled=false;
 colors.add(dot.backgroundColor);
 check(document.documentElement.scrollWidth<=innerWidth,'横はみ出しなし');const save=getComputedStyle(document.querySelector('.relay-save')!),cancel=getComputedStyle(document.querySelector('.relay-cancel')!);check(save.backgroundColor!==cancel.backgroundColor,'保存とキャンセルの区別');}
 check(colors.size===2,'テーマ切替でラジオの選択色が変わる');
 if(location.search.includes('warm'))document.documentElement.dataset.kotatsu='on';
 out.textContent=`${innerWidth}px 成功：ソース選択未適用・追加・模擬署名公開・アプリ設定保持・履歴開閉/消去・こたつON/OFF（公開リレー通信なし）`;
 }catch(error){out.textContent='失敗 '+String(error);}}
 function Page(){const [panel,setPanel]=useState<AccountPanelKind>('settings');return <><header className="topbar"><strong>nosquerade 設定検証</strong></header><main><AccountArea controller={controller} panel={panel} openPanel={setPanel} close={()=>setPanel(undefined)} connections={[]}/></main><aside style={{position:'fixed',bottom:0,left:0,background:'white',zIndex:50,fontSize:11,maxWidth:'100%'}}><button onClick={()=>void run()}>UI検証（模擬送信）</button><output id="result">本番データ・実拡張・公開リレー不使用</output></aside></>;}
 createRoot(document.getElementById('root')!).render(<Page/>);if(new URLSearchParams(location.search).get('run')==='1'){await wait(()=>document.querySelector('.relay-save'));void run();}
}void setup();
