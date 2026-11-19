import {test} from 'node:test';
import assert from 'node:assert/strict';
import {softwareKeyboardVisible} from '../src/compose/floating';
test('tabs hide only for focused editing with substantial unzoomed viewport occlusion',()=>{
 assert.equal(softwareKeyboardVisible(true,800,460),true);
 assert.equal(softwareKeyboardVisible(false,800,460),false);
 assert.equal(softwareKeyboardVisible(true,800,720),false); // Safari browser chrome
 assert.equal(softwareKeyboardVisible(true,460,460),false); // normal resize / rotation
 assert.equal(softwareKeyboardVisible(true,320,300),false);
 assert.equal(softwareKeyboardVisible(true,800,400,2),false); // pinch zoom
 assert.equal(softwareKeyboardVisible(true,800,800),false); // hardware keyboard / dismissed
 assert.equal(softwareKeyboardVisible(true,800,undefined),false);
 assert.equal(softwareKeyboardVisible(true,800,NaN),false);
});
