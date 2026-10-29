import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync,existsSync} from 'node:fs';
const read=(file:string)=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
test('header occludes content without scroll-driven clipping or measurement',()=>{
 const app=read('src/App.tsx'),css=read('src/styles/kotatsu.css');assert.equal(existsSync(new URL('../src/components/headerOcclusion.ts',import.meta.url)),false);assert.doesNotMatch(app,/syncHeaderOcclusion|header-occlusion/);assert.doesNotMatch(css,/clip-path|header-occlusion|background-attachment/);assert.doesNotMatch(css,/background-color:\s*transparent;\s*transition-delay/);assert.match(read('src/styles/layout.css'),/\.topbar\s*\{[^}]*position: sticky;[^}]*background: var\(--color-page\)/);
});
test('opaque header decoration and fixed page share stable viewport coordinates and reversible fades',()=>{
 const css=read('src/styles/kotatsu.css');assert.match(css,/\.kotatsu-background, \.kotatsu-background ~ \.topbar::before\s*\{[^}]*background-image: var\(--kotatsu-gradient\);[^}]*background-size: 100vw 100svh;[^}]*background-position: 50% 0/);assert.match(css,/\.topbar::before\s*\{[^}]*position: absolute;[^}]*pointer-events: none;[^}]*transition: opacity 2s/);assert.match(css,/is-active ~ \.topbar::before \{ opacity: 1;/);assert.match(css,/prefers-reduced-motion: reduce[^}]*\.topbar::before \{ transition-duration: 0s;/);
});

test('document canvas covers the lower edge while the timeline has no isolated viewport paint group',()=>{const css=read('src/styles/kotatsu.css'),base=read('src/styles/base.css');assert.doesNotMatch(css,/#root\s*\{[^}]*isolation/);assert.match(base,/body\s*\{[^}]*background: transparent/);assert.match(css,/--kotatsu-canvas-color: #350d20/);assert.match(css,/#350d2000 100%/);assert.match(css,/height: 100lvh; min-height: 100%/);assert.doesNotMatch(css,/(?:main|#root)\s*\{[^}]*(?:overflow|contain|height|transform|clip-path)/);});
