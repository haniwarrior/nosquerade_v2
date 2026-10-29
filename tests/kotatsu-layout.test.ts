import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync,existsSync} from 'node:fs';
const read=(file:string)=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
test('header occludes content without scroll-driven clipping or measurement',()=>{
 const app=read('src/App.tsx'),css=read('src/styles/kotatsu.css');assert.equal(existsSync(new URL('../src/components/headerOcclusion.ts',import.meta.url)),false);assert.doesNotMatch(app,/syncHeaderOcclusion|header-occlusion/);assert.doesNotMatch(css,/clip-path|header-occlusion|background-attachment/);assert.doesNotMatch(css,/background-color:\s*transparent;\s*transition-delay/);assert.match(read('src/styles/layout.css'),/\.topbar\s*\{[^}]*position: sticky;[^}]*background: var\(--color-page\)/);
});
test('opaque header decoration and fixed page share stable viewport coordinates and reversible fades',()=>{
 const css=read('src/styles/kotatsu.css');assert.match(css,/\.kotatsu-background, \.kotatsu-background ~ \.topbar::before\s*\{[^}]*background-image: var\(--kotatsu-gradient\);[^}]*background-size: 100vw 100svh;[^}]*background-position: 50% 0/);assert.match(css,/\.topbar::before\s*\{[^}]*position: absolute;[^}]*pointer-events: none;[^}]*transition: opacity 2s/);assert.match(css,/is-active ~ \.topbar::before \{ opacity: 1;/);assert.match(css,/prefers-reduced-motion: reduce[^}]*\.topbar::before \{ transition-duration: 0s;/);
});

test('document canvas covers the lower edge while the timeline has no isolated viewport paint group',()=>{const css=read('src/styles/kotatsu.css'),base=read('src/styles/base.css');assert.doesNotMatch(css,/#root\s*\{[^}]*isolation/);assert.match(base,/body\s*\{[^}]*background: transparent/);assert.match(css,/--kotatsu-canvas-color: #350d20/);assert.match(css,/#350d2000 100%/);assert.match(css,/height: 100lvh; min-height: 100%/);assert.doesNotMatch(css,/(?:main|#root)\s*\{[^}]*(?:overflow|contain|height|transform|clip-path)/);});

test('kotatsu header mixes are scoped to ON and preserve normal-mode fallbacks and theme fades',()=>{
 const css=read('src/styles/kotatsu.css'),card=read('src/styles/post-card.css'),tokens=read('src/styles/tokens.css');
 const on=css.match(/:root\[data-kotatsu="on"\]\s*\{([^}]+)\}/)![1];
 assert.match(on,/--color-card: #fff5f0;/);
 assert.match(on,/--color-post-header: color-mix\(in srgb, var\(--color-card\) 85%, #ebbaa7\);/);
 assert.match(on,/--color-directed: color-mix\(in srgb, var\(--color-card\) 70%, #eb8e43\);/);
 assert.equal((css.match(/--color-post-header:/g)??[]).length,1);
 assert.equal((css.match(/--color-directed:/g)??[]).length,1);
 assert.match(card,/\.post-top\[data-state="standard"\] \{ --post-header-bg: var\(--color-post-header, var\(--color-strip\)\); \}/);
 assert.match(card,/\.post-top\[data-state="directed"\] \{ --post-header-bg: var\(--color-directed, #fff7ed\); \}/);
 assert.match(tokens,/--color-strip: #f8fafc;/);assert.match(tokens,/--color-directed: #fff7ed;/);
 assert.match(css,/:where\([\s\S]*?\.post-top[\s\S]*?\) \{ transition: background-color var\(--kotatsu-color-duration, 2s\)/);
 assert.match(css,/prefers-reduced-motion: reduce[\s\S]*--kotatsu-color-duration: 0s/);
});
