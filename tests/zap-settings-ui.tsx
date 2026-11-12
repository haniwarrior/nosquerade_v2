import {StrictMode} from 'react';import {createRoot} from 'react-dom/client';
import {ZapSettingsPanel,ZapActionContext} from '../src/components/ZapModal';import {fixture,owner,other} from './zap-settings-fixture';
import '../src/styles/tokens.css';import '../src/styles/base.css';import '../src/styles/account.css';import '../src/styles/zap.css';import '../src/styles/composer.css';import '../src/styles/profile-editor.css';import '../src/styles/kotatsu.css';
const f=fixture(),frame=()=>new Promise<void>(r=>requestAnimationFrame(()=>r())),check=(v:unknown,m:string)=>{if(!v)throw Error(m);};
createRoot(document.getElementById('root')!).render(<StrictMode><main style={{maxWidth:820,margin:'auto',padding:16}}><section className="account-panel"><ZapActionContext.Provider value={{controller:f.controller,open:()=>{}}}><ZapSettingsPanel/></ZapActionContext.Provider><div className="relay-editor__add"><input type="url" aria-label="テスト用リレーURL"/></div><div className="image-settings"><select aria-label="テスト用設定選択"><option>アップロード先</option></select></div><div className="profile-editor"><input type="text" aria-label="テスト用プロフィール"/><textarea aria-label="テスト用about"/></div><textarea className="composer__input" aria-label="テスト用投稿本文"/></section><output id="result">検証待ち</output></main></StrictMode>);
const fields=()=>[...document.querySelectorAll<HTMLInputElement>('.zap-settings input')];
async function input(index:number,value:string){const el=fields()[index];el.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));await frame();}
async function run(){try{
 await frame();await frame();check(fields().length===2,'two fields');check(!document.querySelector('.zap-settings button'),'no save button');
 await input(0,'42');check(f.writes()===0,'typing does not save');fields()[0].blur();await frame();check(f.prefs.zap(owner)?.defaultSats===42,'blur save');
 await input(1,'2000');fields()[1].dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await frame();fields()[1].blur();await frame();check(f.writes()===2&&f.prefs.zap(owner)?.warningSats===2000,'Enter then blur saves once');
 await input(0,'-1');fields()[0].blur();await frame();check(f.writes()===2&&!!document.querySelector('[role=alert]'),'invalid refused');
 await input(0,'43');f.fail(true);fields()[0].blur();await frame();check(f.controller.getSnapshot().settings?.defaultSats===42,'failure retains settings');f.fail(false);fields()[0].focus();fields()[0].blur();await frame();check(f.prefs.zap(owner)?.defaultSats===43,'failure retry');
 // Saving one field must not replace an in-progress draft in the other.
 await input(1,'3000');f.controller.saveSettings({defaultSats:44,warningSats:2000});await frame();check(fields()[1].value==='3000','counterpart draft preserved');fields()[1].blur();await frame();check(f.prefs.zap(owner)?.defaultSats===44&&f.prefs.zap(owner)?.warningSats===3000,'merge latest');
 f.switch(other);await frame();check(fields()[0].value==='21'&&fields()[1].value==='1000','account reset');f.switch(owner);await frame();check(fields()[0].value==='44'&&fields()[1].value==='3000','account restore');
 for(const warm of [false,true]){document.documentElement.dataset.kotatsu=warm?'on':'off';await frame();check(document.documentElement.scrollWidth<=innerWidth,'no horizontal overflow');if(innerWidth<=600)for(const el of document.querySelectorAll('input,textarea,select'))check(parseFloat(getComputedStyle(el).fontSize)>=16,'16px input');}
 document.getElementById('result')!.textContent=`PASS ${innerWidth}px：blur/Enter自動保存・入力中保存なし・重複なし・不正値/保存失敗・2項目連続/下書き保持・アカウント分離・通常/こたつ・横はみ出しなし`;
 }catch(e){document.getElementById('result')!.textContent='FAIL '+String(e);}}
if(location.search.includes('run'))void run();
