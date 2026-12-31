import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('RC4: installed PWA uses Graphite directly; old query values no longer choose an alternate shell',()=>{
 const html=read('index.html'),app=read('app.js'),settings=read('views/graphite-settings.js');
 const manifest=JSON.parse(read('manifest.webmanifest'));
 const root=new URL('https://example.test/RentLedger/');
 assert.equal(new URL(manifest.id,root).href,root.href);
 assert.equal(new URL(manifest.scope,root).href,root.href);
 assert.equal(new URL(manifest.start_url,root).href,root.href);
 assert.match(html, /<html[^>]+data-graphite=""/);
 assert.match(app, /const graphite = mountGraphite\(/);
 assert.doesNotMatch(app, /URLSearchParams|const preview/);
 assert.doesNotMatch(html+settings, /graphitePreview|graphite=0|graphite=1|Открыть обычную версию/);
 assert.match(app, /localStorage\.getItem\(pageKey\) \|\| localStorage\.getItem\('rg-analytics-active-page'\)/);
});

test('RC1: return link from 404 supports both navigation keys',()=>{
 for(const file of ['404.html']){
  const source=read(file);
  assert.match(source,/localStorage\.setItem\('rg-analytics-active-page',/);
  assert.match(source,/localStorage\.setItem\('rl-graphite-active-page',/);
 }
});

test('RC1: service worker includes diagnostics version module and installed icons',()=>{
 const sw=read('sw.js'),manifest=JSON.parse(read('manifest.webmanifest'));
 assert.match(read('views/diagnostics.js'),/version\.js\?v=12/);
 for(const ref of [...manifest.icons.map(i=>i.src.split('?')[0]),'./app.bundle.js','./manifest.webmanifest']){
  assert.ok(sw.includes("'"+ref+"'"),ref);
 }
});
