import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync(new URL('../404.html',import.meta.url),'utf8');
const index=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);

test('404: minimal Graphite page uses the exact current wordmark and one action',()=>{
 assert.match(html,/<title>Страница не найдена — RentLedger<\/title>/);
 assert.match(html,/<meta name="robots" content="noindex,follow">/);
 assert.match(html,/class="not-found-code" aria-hidden="true">404</);
 assert.match(html,/<h1[^>]*>Страница не найдена<\/h1>/);
 assert.equal((html.match(/<a\s/g)||[]).length,1);
 assert.match(html,/href="\.\/index\.html" data-section-link="dashboard">На главную/);
 const mark=s=>s.match(/<svg class="g-wordmark"[^]*?<\/svg>/)[0];
 assert.equal(mark(html),mark(index));
 assert.doesNotMatch(html,/not-found-(?:orbit|grid|preview|shortcuts)|missingPath|<script[^>]+src=|serviceWorker\.register|metrica/i);
 assert.match(html,/safe-area-inset-bottom/);
 assert.match(html,/:focus-visible/);
 assert.match(html,/min-height:48px/);
});
function boot(url,saved,systemDark=false){
 let href;const attrs={},dataset={theme:'dark'};
 vm.runInNewContext(scripts[0],{
  location:new URL(url),localStorage:{getItem:()=>saved},
  matchMedia:()=>({matches:systemDark}),
  document:{documentElement:{dataset},querySelector:selector=>({setAttribute:(name,value)=>attrs[selector]=value}),createElement:()=>({}),head:{appendChild:base=>href=base.href}}
 });
 return {base:new URL(href,url),theme:dataset.theme,attrs};
}
test('404: nested locations use the correct base for fonts, icons and home',()=>{
 for(const [url,base] of [
  ['https://tokyorache.github.io/RentLedger/missing/deep','/RentLedger/'],
  ['https://tokyorache.github.io/RentLedger/missing/deep/','/RentLedger/'],
  ['https://tokyorache.github.io/RentLedger','/RentLedger/'],
  ['https://rentledger.ru/missing/deep?x=1#test','/'],
  ['https://rentledger.ru/RentLedger/missing','/'],
  ['https://www.rentledger.ru/RentLedger/missing','/'],
  ['http://127.0.0.1:8080/RentLedger/missing','/RentLedger/'],
  ['file:///tmp/404.html','/tmp/'],
 ]){
  const result=boot(url,'dark');
  assert.equal(result.base.pathname,base,url);
  assert.equal(new URL('./index.html',result.base).pathname,base+'index.html');
  assert.equal(new URL('./fonts/Manrope-Medium.ttf',result.base).pathname,base+'fonts/Manrope-Medium.ttf');
 }
});
test('404: shared theme preference, system theme and early status-bar colors',()=>{
 for(const [saved,dark,theme,color,status] of [
 ['dark',false,'dark','#101112','black-translucent'],['light',true,'light','#f3f4f6','default'],
 ['system',false,'light','#f3f4f6','default'],['system',true,'dark','#101112','black-translucent'],
 [null,false,'dark','#101112','black-translucent']]){
 const result=boot('https://rentledger.ru/a/b',saved,dark);
 assert.equal(result.theme,theme);
 assert.equal(result.attrs['meta[name="theme-color"]'],color);
 assert.equal(result.attrs['meta[name="apple-mobile-web-app-status-bar-style"]'],status);
 }
});
test('404: returning home selects dashboard without touching ledger or other preferences',()=>{
 let clicked;const writes=[];
 vm.runInNewContext(scripts[1],{document:{querySelector:()=>({addEventListener:(event,fn)=>{assert.equal(event,'click');clicked=fn;}})},localStorage:{setItem:(k,v)=>writes.push([k,v])}});
 clicked();
 assert.deepEqual(writes,[['rg-analytics-active-page','dashboard'],['rl-graphite-active-page','dashboard']]);
});
