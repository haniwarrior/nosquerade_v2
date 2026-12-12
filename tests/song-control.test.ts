import test from 'node:test';import assert from 'node:assert/strict';import {createElement as h} from 'react';import {renderToStaticMarkup as render} from 'react-dom/server';import {SongControlButton} from '../src/components/SongControlButton';
test('card and floating music controls share decorative currentColor SVGs and unchanged accessible status labels',()=>{
 for(const status of ['stopped','playing','paused','starting','error'] as const)for(const className of [undefined,'song-floating']){
  const html=render(h(SongControlButton,{id:'fixture',status,className,onToggle:()=>{},onStop:()=>false}));assert.match(html,/<button[^>]*type="button"/);assert.match(html,/aria-label=".*（長押しまたはShift\+Enterで完全停止）"/);assert.doesNotMatch(html,/[▶⏸]|<img|<title|tabindex/);
  if(status==='starting'){assert.match(html,/aria-busy="true"/);assert.doesNotMatch(html,/<svg/);continue;}
  assert.match(html,/<svg[^>]*viewBox="0 0 16 16"[^>]*width="1em" height="1em" fill="currentColor" aria-hidden="true" focusable="false"/);assert.match(html,new RegExp('data-song-icon="'+(status==='playing'?'pause':'play')+'"'));assert.match(html,status==='playing'?/d="M3 2h4v12H3zM9 2h4v12H9z"/:/d="M4 2l10 6-10 6z"/);
 }
});
