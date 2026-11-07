import test from 'node:test';import assert from 'node:assert/strict';import {createElement} from 'react';import {renderToStaticMarkup} from 'react-dom/server';import {readFileSync} from 'node:fs';
import {lightningAddress} from '../src/profile/lightning';import {LightningAddress} from '../src/components/LightningAddress';import {profileInfo,safeProfileInfo} from '../src/profile/data';import {PROFILE_FIELDS} from '../src/profile/editing';import type {Note} from '../src/timeline/store';
test('Lightning syntax accepts explicit names and plus tags, preserves spelling and rejects unsuitable values without normalization',()=>{
 for(const value of ['me@example.com','user+tips@Wallet.EXAMPLE','_@wallet.example','a.b-c_1@xn--example.example'])assert.equal(lightningAddress(value),value);
 for(const value of [undefined,null,{},[],1,'',' name@e.example','name@e.example ','name\n@e.example','name\u200b@e.example','name@','@e.example','A@e.example','name@@e.example','name@localhost','name@e..example','name@-e.example','name@e.example.','name@127.0.0.1','name@e.example:443','name@e.example/path','mailto:a@e.example','<img>@e.example'])assert.equal(lightningAddress(value),undefined,String(value));
});
test('kind0 metadata carries lud16 independently of nip05 and lud06 through shared safety conversion',()=>{
 const info=profileInfo({content:JSON.stringify({nip05:'id@example.com',lud16:'tips@example.com',lud06:'LNURL1_KEEP'}),tags:[]} as unknown as Note)!;
 assert.equal(info.nip05,'id@example.com');assert.equal(info.lud16,'tips@example.com');assert.equal(safeProfileInfo(info)?.lud16,info.lud16);
 for(const lud16 of ['',false,[],{},'bad',' a@example.com'])assert.equal(profileInfo({content:JSON.stringify({lud16}),tags:[]} as unknown as Note)?.lud16,undefined);
});
test('Lightning address is selectable full plain text, never a wallet/user link or button; absent/invalid is hidden',()=>{
 const long='a'.repeat(64)+'@'+'b'.repeat(63)+'.'+'c'.repeat(63)+'.example';const html=renderToStaticMarkup(createElement(LightningAddress,{value:long}));assert.ok(html.includes(long));assert.match(html,/⚡/);assert.match(html,/aria-label="Lightningアドレス"/);assert.doesNotMatch(html,/<a\b|<button\b|href=|onclick=|…/);
 for(const value of [undefined,'invalid',''])assert.equal(renderToStaticMarkup(createElement(LightningAddress,{value})), '');
 const source=readFileSync(new URL('../src/components/UserPage.tsx',import.meta.url),'utf8');assert.ok(source.indexOf('<LightningAddress')<source.indexOf('{info?.about&&'));const css=readFileSync(new URL('../src/styles/user-info.css',import.meta.url),'utf8');assert.match(css,/\.user-page__lightning[^}]*overflow-wrap: anywhere[^}]*user-select: text/);
 assert.deepEqual(PROFILE_FIELDS,['picture','display_name','name','nip05','lud16','about']);
});
