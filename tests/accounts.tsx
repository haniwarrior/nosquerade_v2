import {StrictMode,useSyncExternalStore} from 'react';
import {createRoot} from 'react-dom/client';
import {App} from '../src/App';
import {AccountController} from '../src/account/controller';
import {Preferences} from '../src/account/preferences';
import {watchFollowTimeline} from '../src/timeline/follow';
import {TimelineStore,type Note} from '../src/timeline/store';
import '../src/styles/tokens.css';import '../src/styles/base.css';import '../src/styles/layout.css';import '../src/styles/post-card.css';
const a='a'.repeat(64),b='b'.repeat(64),c='c'.repeat(64);let owner=a,available=true,manyRelays=false,mode='ready';
const memory=new Map<string,string>(),calls={key:0,relays:0,follow:0,server:0};
const preferences=new Preferences({getItem:k=>memory.get(k)??null,setItem:(k,v)=>{memory.set(k,v);},removeItem:k=>{memory.delete(k);}});
const event=(kind:number,key:string,tags:string[][]):Note=>({kind,pubkey:key,id:kind.toString(16).padStart(64,'0'),created_at:1792674000,content:'',tags,sig:'d'.repeat(128)});
const timeline=new TimelineStore(2000000000,['wss://one.example']);timeline.connection('wss://one.example','connected');
const account=new AccountController({preferences,
  provider:()=>available?{getPublicKey:async()=>{calls.key++;return owner;},getRelays:async()=>{calls.relays++;return manyRelays?Object.fromEntries(Array.from({length:25},(_,i)=>[`wss://r${i+1}.example`,{read:i%2===0,write:true}])):{'wss://one.example':{read:true,write:true}};}}:undefined,
  setRelays:relays=>{timeline.setRelayUrls(relays.filter(r=>r.read).map(r=>r.url));for(const r of relays)if(r.read)timeline.connection(r.url,'connected');},
  query:async(key,kind,signal)=>{
    if(kind===3)calls.follow++;else calls.server++;
    await new Promise(r=>setTimeout(r,100));if(signal.aborted)throw new DOMException('Aborted','AbortError');
    if(mode==='fail')return {complete:false,responded:0,total:1};
    if(mode==='missing')return {complete:true,responded:1,total:1};
    return {complete:true,responded:1,total:1,event:{...event(kind,key,kind===3?(mode==='empty'?[]:mode==='many'?Array.from({length:3000},(_,i)=>['p',(i+1).toString(16).padStart(64,'0')]):key===a?[['p',b],['p',b],['p',c],['p','bad']]:[['p',a]]):[['r','wss://server.example','read'],['r','wss://write.example','write'],['r','https://bad.example']]),created_at:1792674000+calls.follow}};
  }
});
let target='';
const binding=watchFollowTimeline(account,(key,authors)=>{
  const next=JSON.stringify([key,[...authors].sort()]);if(next===target)return;target=next;timeline.reset();timeline.setTimelineReports([]);
  if(authors.length)for(let n=1;n<=20;n++)timeline.receive({...event(1,authors[0],[]),id:n.toString(16).padStart(64,'0'),created_at:1792674000+n,content:`表示検証の投稿 ${n}\n投稿者情報を表示しないタイムラインです。`});
});
function Fixture(){
  useSyncExternalStore(account.subscribe,account.getSnapshot);
  return <><App store={timeline} account={account}/><aside style={{padding:16,fontSize:12,background:'#fff'}}><p>通信しないNIP-07模擬検証。秘密鍵・署名APIはありません。</p><button onClick={()=>{manyRelays=true;mode='ready';void account.login();}}>25件の拡張リレーを検証</button><button onClick={()=>{owner=b;void account.login();}}>Bへ切り替え</button><button onClick={()=>{available=false;account.logout();void account.login();}}>拡張なし</button><button onClick={()=>{mode='many';void account.reloadFollows();}}>3000人を検証</button><button onClick={()=>timeline.setTimelineReports([{url:'wss://one.example',totalAuthors:3000,parts:4,sent:3,confirmed:3,failedAuthors:750,waitingAuthors:0,error:'1/4分割が拒否・終了し、750/3000人がこのリレーでは未購読です。rate-limited: 表示検証'}])}>分割拒否の表示を検証</button><button onClick={()=>{mode='empty';void account.reloadFollows();}}>フォロー0件を検証</button><button onClick={()=>{mode='missing';void account.reloadFollows();}}>未登録を検証</button><button onClick={()=>{mode='fail';void account.reloadFollows();}}>取得失敗を検証</button><button onClick={()=>{account.logout();available=true;owner=a;mode='ready';preferences.saveSession(a);void account.restore();}}>Aの復元を検証</button><output style={{display:'block'}}>getPublicKey={calls.key} getRelays={calls.relays} kind3={calls.follow} kind10002={calls.server}</output></aside></>;
}
const root=createRoot(document.getElementById('root')!);root.render(<StrictMode><Fixture/></StrictMode>);
if(import.meta.hot)import.meta.hot.dispose(()=>{root.unmount();binding.unsubscribe();account.dispose();});
