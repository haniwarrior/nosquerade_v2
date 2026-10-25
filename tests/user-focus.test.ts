import {test} from 'node:test';
import assert from 'node:assert/strict';
import {restoreUserFocus,userFocusInput} from '../src/user/focus';
const key=(value:string)=>Object.assign(new Event('keydown'),{key:value});
class Trigger extends EventTarget{dataset:Record<string,string>={};focused=false;options?:FocusOptions;focus(options?:FocusOptions){this.focused=true;this.options=options;}}
test('pointer restoration keeps preventScroll focus, clears suppression on keyboard use/blur and never changes keyboard restoration',()=>{
 const trigger=new Trigger(),element=trigger as unknown as HTMLElement;
 restoreUserFocus(element,false);assert.equal(trigger.focused,true);assert.deepEqual(trigger.options,{preventScroll:true});assert.equal(trigger.dataset.userFocus,'pointer');
 trigger.dispatchEvent(key('Shift'));assert.equal(trigger.dataset.userFocus,'pointer');trigger.dispatchEvent(key('Tab'));assert.equal(trigger.dataset.userFocus,undefined);
 restoreUserFocus(element,false);trigger.dispatchEvent(new Event('blur'));assert.equal(trigger.dataset.userFocus,undefined);
 restoreUserFocus(element,false);restoreUserFocus(element,false);restoreUserFocus(element,true);assert.equal(trigger.dataset.userFocus,undefined);trigger.dispatchEvent(key('Enter'));assert.equal(trigger.dataset.userFocus,undefined);
});
test('modal input follows the last pointer/keyboard interaction and releases its listeners',()=>{
 const dialog=new EventTarget(),input=userFocusInput(dialog,false);assert.equal(input.keyboard(),false);dialog.dispatchEvent(key('Tab'));assert.equal(input.keyboard(),true);
 dialog.dispatchEvent(new Event('pointerdown'));assert.equal(input.keyboard(),false);dialog.dispatchEvent(key('Escape'));assert.equal(input.keyboard(),true);
 input.dispose();dialog.dispatchEvent(new Event('pointerdown'));assert.equal(input.keyboard(),true);
 const next=userFocusInput(dialog,true);assert.equal(next.keyboard(),true);next.dispose();
});
