import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const read=(f:string)=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
test('login guidance shares relay action colors without changing other follow dialogs',()=>{
 const ui=read('src/components/FollowSwitch.tsx'),css=read('src/styles/account.css');
 assert.match(ui,/className=\{login\?"button-secondary":undefined\}/);assert.match(ui,/className=\{login\?"button-primary":undefined\}/);
 for(const [relay,shared] of [['save','primary'],['cancel','secondary']])assert.match(css,new RegExp(`:is\\(\\.account-panel button\\.relay-${relay}, button\\.button-${shared}\\)`));
 assert.match(css,/background: var\(--color-button-secondary\)/);assert.match(read('src/styles/tokens.css'),/--color-button-secondary: color-mix\(in srgb, var\(--color-card\)/);
});
test('push buttons share footer shadow while inline references and switches are excluded',()=>{
 const base=read('src/styles/base.css');assert.match(base,/:where\(button:not\(\[role="switch"\], \.broadcast-switch, \.about-profile, \.post-url--media\)\) \{ box-shadow: var\(--shadow-button\); \}/);
 assert.match(read('src/styles/tokens.css'),/--shadow-button: 2px 2px 3px -1px #0002;/);
 for(const f of ['post-card','composer','layout'])assert.match(read(`src/styles/${f}.css`),/box-shadow: var\(--shadow-button\)/);
 assert.match(base,/:focus-visible \{ outline: 2px solid/);assert.match(read('src/styles/post-card.css'),/\.reply-badge:active \{[^}]*box-shadow: none/);
});
