import test from 'node:test';
import assert from 'node:assert/strict';
import {createPreferences,resolveTheme,backupStatusLabel,THEME_KEY,DEFAULT_PERIOD_KEY,LEGACY_PERIOD_KEY,PERIOD_LABELS} from '../preferences.js';
import {settingsMarkup} from '../views/graphite-settings.js';
import fs from 'node:fs';
const memory=(initial={})=>{const values=new Map(Object.entries(initial));return {getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,String(v)),values};};
test('Settings: empty storage uses dark, current month, visible financial values',()=>{
 const p=createPreferences(memory());assert.equal(p.theme,'dark');assert.equal(p.period,'month');assert.equal(p.unavailable,false);
});
test('Settings: existing theme, privacy and period keys migrate without changing older data',()=>{
 const s=memory({[THEME_KEY]:'light',[LEGACY_PERIOD_KEY]:'7d','rl-graphite-privacy':'true','rg-analytics-demo-sessions':'original'});
 const p=createPreferences(s);assert.equal(p.theme,'light');assert.equal(p.period,'7d');
 p.setPeriod('year');assert.equal(s.getItem(DEFAULT_PERIOD_KEY),'year');assert.equal(s.getItem(LEGACY_PERIOD_KEY),'7d');assert.equal(s.getItem('rg-analytics-demo-sessions'),'original');
});
test('Settings: explicit default survives reload while temporary period and ordinary mode stay independent',()=>{
 const s=memory({[LEGACY_PERIOD_KEY]:'month'});const p=createPreferences(s);assert.ok(p.setPeriod('30d'));
 s.setItem(LEGACY_PERIOD_KEY,'today');assert.equal(createPreferences(s).period,'30d');
});
test('Settings: all three theme choices persist; system follows device',()=>{
 const s=memory();const p=createPreferences(s);
 for(const choice of ['light','dark','system']){assert.ok(p.setTheme(choice));assert.equal(createPreferences(s).theme,choice);}
 assert.equal(resolveTheme('system',false),'light');assert.equal(resolveTheme('system',true),'dark');
 assert.equal(resolveTheme('light',true),'light');assert.equal(resolveTheme('dark',false),'dark');
});
test('Settings: retired visual flag cannot hide values or rewrite consent and finance',()=>{
 const s=memory({'rl-graphite-privacy':'true','rg-analytics-demo-finance':'original','rl-metrica-consent-policy-v1':'no'});
 const before=[...s.values];const p=createPreferences(s);
 assert.equal('privacy' in p,false);assert.equal('setPrivacy' in p,false);assert.deepEqual([...s.values],before);
 const html=settingsMarkup();
 assert.equal((html.match(/<section /g)||[]).length,4);
 assert.match(html,/data-pref-open="metrics"/);assert.match(html,/data-pref-open="update"/);
 for(const id of ['help','privacy','terms','consent'])assert.ok(html.includes('data-g-action="'+id+'"'));
 assert.doesNotMatch(fs.readFileSync(new URL('../index.html',import.meta.url),'utf8')+html,/data-g-action="mask"|скрывать финансовые/i);
});
test('Settings: invalid persisted or supplied preferences cannot create invalid state',()=>{
 const s=memory({[THEME_KEY]:'garbage',[LEGACY_PERIOD_KEY]:'__proto__',[DEFAULT_PERIOD_KEY]:'garbage','rl-graphite-privacy':'false'});
 const p=createPreferences(s);assert.equal(p.theme,'dark');assert.equal(p.period,'month');
 assert.equal(p.setPeriod('__proto__'),false);assert.equal(p.setTheme('bad'),false);
 assert.equal(p.period,'month');assert.equal(p.theme,'dark');
});
test('Settings: unavailable storage applies preferences in memory without claiming persistence',()=>{
 const p=createPreferences({getItem(){throw Error('blocked');},setItem(){throw Error('quota');}});
 assert.equal(p.unavailable,true);assert.equal(p.setTheme('light'),false);assert.equal(p.theme,'light');
 assert.equal(p.setPeriod('all'),false);assert.equal(p.period,'all');
});
test('Settings: storage write failure is recoverable on a successful retry',()=>{
 const s=memory(),write=s.setItem;let fail=true;s.setItem=(k,v)=>{if(fail)throw Error('quota');write(k,v);};
 const p=createPreferences(s);assert.equal(p.setTheme('system'),false);assert.equal(p.unavailable,true);
 fail=false;assert.equal(p.setTheme('system'),true);assert.equal(p.unavailable,false);assert.equal(createPreferences(s).theme,'system');
});
test('Settings: markup exposes accessible controls, actual backup link, six supported periods and no mock date',()=>{
 const html=settingsMarkup();for(const name of ['light','dark','system'])assert.match(html,new RegExp('data-pref-theme="'+name+'"'));
 for(const value of Object.keys(PERIOD_LABELS))assert.match(html,new RegExp('value="'+value+'"'));
 assert.doesNotMatch(html,/role="switch"/);assert.match(html,/data-open-page="backups"/);
 assert.match(html,/data-open-page="diagnostics"/);assert.doesNotMatch(html,/22 декабря|19:40/);
});
test('Settings: backup status handles missing or invalid timestamps',()=>{
 assert.match(backupStatusLabel(null),/ещё не создана/);assert.match(backupStatusLabel('bad'),/неизвестна/);
 assert.match(backupStatusLabel('2026-12-22T12:00:00Z'),/Последняя копия/);
});
test('Settings: startup and temporary period actions do not overwrite Graphite default',()=>{
 const app=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8'),html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
 assert.match(app,/document.getElementById\('globalPeriod'\).value=preferences.period/);
 assert.doesNotMatch(app,/localStorage.setItem\('rg-analytics-period'/);
 assert.match(app,/getElementById\('globalPeriod'\).addEventListener\('change',renderAll\)/);
 assert.match(app,/systemTheme.addEventListener\('change'/);assert.match(html,/saved==="system"/);
});
