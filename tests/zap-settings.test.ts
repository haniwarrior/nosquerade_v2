import test from 'node:test';import assert from 'node:assert/strict';
import {createElement} from 'react';import {renderToStaticMarkup} from 'react-dom/server';import {readFileSync} from 'node:fs';
import {saveZapSetting,ZapActionContext,ZapSettingsPanel} from '../src/components/ZapModal';
import {fixture,owner,other} from './zap-settings-fixture';
test('Zap autosave commits fields independently using latest values and skips duplicate Enter/blur writes',()=>{
 const f=fixture();try{
  assert.deepEqual(f.controller.getSnapshot().settings,{defaultSats:21,warningSats:1000});
  saveZapSetting(f.controller,owner,'defaultSats','42');saveZapSetting(f.controller,owner,'warningSats','2000');saveZapSetting(f.controller,owner,'warningSats','2000');
  assert.deepEqual(f.prefs.zap(owner),{defaultSats:42,warningSats:2000});assert.equal(f.writes(),2);
  const restored=f.create();assert.deepEqual(restored.getSnapshot().settings,f.controller.getSnapshot().settings);restored.dispose();
 }finally{f.controller.dispose();}
});
test('Zap autosave rejects partial/invalid input without saving or replacing valid preferences',()=>{
 const f=fixture();try{for(const raw of ['','0','-1','1.5','1e3','abc',' 42','42 ','100000001','+1','01'])saveZapSetting(f.controller,owner,'defaultSats',raw);
 assert.equal(f.writes(),0);assert.deepEqual(f.prefs.zap(owner),{defaultSats:21,warningSats:1000});
 saveZapSetting(f.controller,owner,'warningSats','100000000');assert.equal(f.prefs.zap(owner)?.warningSats,100000000);
 }finally{f.controller.dispose();}
});
test('Zap settings storage failure retains valid state; retry merges latest counterpart',()=>{
 const f=fixture();try{f.fail(true);saveZapSetting(f.controller,owner,'defaultSats','42');assert.equal(f.controller.getSnapshot().settings?.defaultSats,21);assert.equal(f.prefs.zap(owner)?.defaultSats,21);assert.match(f.controller.getSnapshot().settingsError!,/保存できません/);
 f.fail(false);saveZapSetting(f.controller,owner,'warningSats','2000');saveZapSetting(f.controller,owner,'defaultSats','42');assert.deepEqual(f.prefs.zap(owner),{defaultSats:42,warningSats:2000});assert.equal(f.controller.getSnapshot().settingsError,undefined);
 }finally{f.controller.dispose();}
});
test('Zap settings account changes ignore stale blur; logout never saves',()=>{
 const f=fixture();try{saveZapSetting(f.controller,owner,'defaultSats','42');f.switch(other);saveZapSetting(f.controller,owner,'defaultSats','99');assert.equal(f.writes(),1);assert.equal(f.controller.getSnapshot().settings?.defaultSats,21);
 saveZapSetting(f.controller,other,'warningSats','3000');f.switch(owner);assert.deepEqual(f.controller.getSnapshot().settings,{defaultSats:42,warningSats:1000});f.switch();saveZapSetting(f.controller,owner,'defaultSats','50');assert.equal(f.writes(),2);
 }finally{f.controller.dispose();}
});
test('Zap settings panel has two independent text fields, no save button; handlers commit only blur or Enter',()=>{
 const f=fixture();try{const html=renderToStaticMarkup(createElement(ZapActionContext.Provider,{value:{controller:f.controller,open:()=>{}}},createElement(ZapSettingsPanel)));
 assert.equal((html.match(/<input/g)??[]).length,2);assert.doesNotMatch(html,/<button|Zap設定を保存/);
 const source=readFileSync(new URL('../src/components/ZapModal.tsx',import.meta.url),'utf8');assert.match(source,/onBlur=\{commit\}/);assert.match(source,/e.key==='Enter'&&!e.nativeEvent.isComposing/);assert.match(source,/onChange=\{e=>\{setDraft/);
 }finally{f.controller.dispose();}
});
test('touch input font token applies to all editable surfaces without restricting viewport zoom',()=>{
 const read=(name:string)=>readFileSync(new URL('../src/styles/'+name,import.meta.url),'utf8');assert.match(read('base.css'),/any-pointer: coarse/);assert.match(read('base.css'),/--font-input-size: max\(16px, 1em\)/);
 for(const name of ['account.css','composer.css','profile-editor.css','zap.css'])assert.match(read(name),/font-size:\s*var\(--font-input-size,\s*1em\)/);
 assert.doesNotMatch(readFileSync(new URL('../index.html',import.meta.url),'utf8'),/user-scalable=no|maximum-scale=1/);
});
