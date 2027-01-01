import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const css=readFileSync(new URL('../graphite.css',import.meta.url),'utf8');

test('Visual QA: long account labels yield space to money in the dashboard ranking',()=>{
 assert.match(css,/\.gh-rank-main span\s*\{[^}]*flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap/);
 assert.match(css,/\.gh-rank-main strong\s*\{[^}]*flex:0 0 auto;[^}]*max-width:57%/);
});
test('Visual QA: backup reminders respond to actual card width, not viewport width',()=>{
 assert.match(css,/\.bk-side\s*\{container-type:inline-size\}/);
 assert.match(css,/@container\(max-width:360px\)\s*\{\s*\[data-graphite\] \.bk-side \.pref-row\{display:grid;grid-template-columns:auto minmax\(0,1fr\)/);
 assert.match(css,/\.bk-side \.pref-select\{grid-column:2;[^}]*max-width:100%;width:100%/);
 assert.match(css,/\.bk-side \.pref-select select\{min-width:0\}/);
 assert.match(css,/\.bk-side \.pref-select::after\{[^}]*pointer-events:none/);
});

test('Visual QA: import primary actions retain their contrast on hover and result buttons have room on compact screens',()=>{
 assert.match(css,/@media\(hover:hover\)\{\s*\.im button:not\(\.im-main\):hover:not\(:disabled\)\{background:var\(--soft\)\}/);
 assert.match(css,/\.im button\.im-main:hover:not\(:disabled\)\{opacity:\.9\}/);
 assert.match(css,/\.im button\.im-main\{background:var\(--text\);color:var\(--canvas\)\}/);
 assert.match(css,/@media\(max-width:390px\)\{\s*\.im \.im-out:has\(\.im-result\) \.im-actions\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}/);
});

test('RC8: narrow headings and tabs can wrap when text is enlarged',()=>{
 assert.match(css,/\.g-head h1\s*\{font-size:var\(--font-lg\);min-width:0;overflow-wrap:anywhere/);
 assert.match(css,/\.g-head \.g-actions\s*\{flex-shrink:0/);
 assert.match(css,/\.ga-tabs button\s*\{font-size:clamp\(11px,3\.25cqi,14px\);min-width:0;white-space:normal;overflow-wrap:anywhere/);
 assert.match(css,/\.gf-tabs button\{white-space:normal;overflow-wrap:anywhere/);
 assert.match(css,/\.g-period \.g-choices > button \{[^}]*white-space:nowrap;min-width:var\(--tap\)/);
});

test('RC8: Manrope uses five bundled font weights with the OFL notice',()=>{
 const weights={Regular:400,Medium:500,SemiBold:600,Bold:700,ExtraBold:800};
 for(const [name,weight] of Object.entries(weights)){
  const file='Manrope-'+name+'.ttf';
  assert.ok(css.includes('src:url("./fonts/'+file+'") format("truetype");font-style:normal;font-weight:'+weight+';font-display:swap'));
  const font=readFileSync(new URL('../fonts/'+file,import.meta.url));
  assert.equal(font.readUInt32BE(0),0x00010000);
  assert.ok(font.length>10000);
 }
 assert.match(readFileSync(new URL('../fonts/Manrope-LICENSE.txt',import.meta.url),'utf8'),/SIL OPEN FONT LICENSE Version 1\.1/);
});

test('Period controls share Home tokens and responsive geometry across tabs',()=>{
 assert.match(css,/--period-width:483px; --period-radius:16px; --period-inset:4px; --period-gap:2px/);
 assert.match(css,/\.g-choices \{[^}]*grid-template-columns:var\(--period-columns\);gap:var\(--period-gap\);[^}]*width:var\(--period-width\)/);
 assert.match(css,/\.g-period \.g-choices > button \{[^}]*padding:var\(--period-inset\) var\(--period-padding-inline\);font-size:var\(--period-size\);[^}]*font-weight:550/);
 assert.match(css,/\.g-period \.g-choices > button\[aria-pressed=true\] \{[^}]*background:var\(--picked\);color:var\(--text\);font-weight:700/);
 assert.match(css,/@container\(max-width:900px\) \{[^}]*\.g-period[^}]*\}\s*\.g-choices \{--period-size:12px;--period-padding-inline:0px;width:100%/);
 assert.match(css,/@container\(max-width:340px\) \{\s*\.g-choices \{--period-size:11px;--period-columns:1\.15fr \.92fr 1\.15fr 1fr \.72fr;--period-gap:0px/);
 assert.doesNotMatch(css,/\.(?:gh|ga|gf)-period-slot \.g-(?:period|choices)[^{]*\{/);
 assert.doesNotMatch(css,/\[data-installed\] \.g-period/);
 assert.match(css,/\.ga-tools \{[^}]*grid-template-columns:var\(--period-width\)/);
 assert.match(css,/\.gf-tools\{[^}]*grid-template-columns:var\(--period-width\) minmax\(0,230px\);[^}]*align-items:stretch/);
 assert.match(css,/@container\(max-width:900px\)\{\.gf-tools\{grid-template-columns:minmax\(0,1fr\)\}\}/);
 // Finances intentionally keeps an independent filter state but clones the same choices.
 const finance=readFileSync(new URL('../views/graphite-finance.js',import.meta.url),'utf8');
 assert.match(finance,/document\.querySelector\('\.g-period \.g-choices'\)\.cloneNode\(true\)/);
});
