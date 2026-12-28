import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {filterHelp,helpMarkup} from '../views/graphite-help.js';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('FAQ search handles case, words, ё and empty results',()=>{
 assert.ok(filterHelp('  ОТЧЁТ   СЕССИИ ').some(t=>t[0]==='sessions'));
 assert.ok(filterHelp('месяц повтор').some(t=>t[0]==='months'));
 assert.deepEqual(filterHelp('неттакогоответа'),[]);
 assert.equal(filterHelp('').length,11);
});
test('FAQ uses accessible disclosure and real routes; feedback only mailto',()=>{
 const html=helpMarkup(),shell=read('index.html'),js=read('views/graphite.js');
 assert.equal((html.match(/<details /g)||[]).length,11);
 assert.match(html,/type="search"[^>]+aria-label=/);
 assert.match(html,/role="status" aria-live="polite"/);
 for(const target of ['sessions','finance'])assert.ok(html.includes('data-import-to="'+target+'"'));
 for(const target of ['backups','diagnostics'])assert.ok(html.includes('data-page="'+target+'"'));
 assert.match(html,/href="mailto:rentledger@mail.ru"/);
 assert.match(shell,/href="mailto:rentledger@mail.ru">Обратная связь/);
 assert.doesNotMatch(html,/mailto:[^"]+\?|<form|<textarea|<script/);
 assert.match(read('views/onboarding.js'),/data-g-action="guide"/);
 assert.match(js,/help:helpMarkup\(\), guide:helpMarkup\(\)/);
 assert.match(read('sw.js'),/['"]\.\/app\.bundle\.js['"]/);
});
test('early paint uses saved Graphite theme and appropriate status bar metadata',()=>{
 const html=read('index.html'),script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
 for(const [saved,system,expected] of [['light',true,'light'],['dark',false,'dark'],['system',false,'light'],['system',true,'dark'],[null,false,'dark'],['throw',false,'dark']]){
  const dataset={},meta={};
  runInNewContext(script,{document:{documentElement:{dataset},querySelector:key=>({setAttribute:(_,value)=>meta[key]=value})},localStorage:{getItem(){if(saved==='throw')throw Error('blocked');return saved;}},matchMedia:()=>({matches:system})});
  assert.equal(dataset.theme,expected);
  assert.equal(meta['meta[name=theme-color]'],expected==='light'?'#f3f4f6':'#101112');
  assert.equal(meta['meta[name=apple-mobile-web-app-status-bar-style]'],expected==='light'?'default':'black-translucent');
 }
 assert.ok(html.indexOf('<style>')<html.indexOf('rel="stylesheet"'));
 const manifest=JSON.parse(read('manifest.webmanifest'));
 assert.equal(manifest.background_color,'#101112');
 assert.equal(manifest.theme_color,'#101112');
 for(const k of ['id','start_url','scope'])assert.equal(manifest[k],'./');
});
