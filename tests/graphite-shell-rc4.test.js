import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const html=read('index.html');

test('RC4: initial HTML already contains the Graphite brand, navigation, footer and loading state',()=>{
 assert.match(html,/<html[^>]+data-graphite=""/);
 assert.match(html,/<meta name="theme-color" content="#101112">/);
 assert.match(html,/<aside class="g-side">/);
 assert.match(html,/<header class="g-head">/);
 assert.match(html,/<nav class="g-bottom"/);
 assert.match(html,/<footer class="g-footer">/);
 assert.match(html,/class="g-loading" role="status"/);
 assert.match(html,/<script type="module" src="\.\/app\.bundle\.js\?v=150"/);
 for(const name of ['dashboard','analytics','accounts','finance','sessions','history','settings','diagnostics','backups']){
  assert.equal((html.match(new RegExp('<section id="'+name+'"','g'))||[]).length,1,name);
 }
 assert.doesNotMatch(html,/class="(?:topbar|mobile-tabbar|top-nav)|id="(?:dashboardChart|dashboardMetric|sessionsTable|financeJournal|financePeriod|bulkInput|financeInput|accountCostDialog|importLogContent|graphitePreview|brandHome|themeToggle|mobileTabbar)"/);
});
test('RC4: Graphite mounts existing elements without swapping the header/nav or keeping hidden legacy views',()=>{
 const app=read('app.js'),shell=read('views/graphite.js'),finance=read('views/graphite-finance.js'),sessions=read('views/graphite-sessions.js');
 assert.doesNotMatch(shell,/oldNav|oldHeader|\.outerHTML|legacyHistory|legacyBackup|\.service-theme-card/);
 assert.doesNotMatch(finance+sessions,/gf-legacy|ss-legacy|bulkImportCard|financeImportCard/);
 assert.doesNotMatch(app,/checkBulk|checkFinance|initImportCards|renderFinance\(/);
 assert.match(shell,/mountGraphiteImport\(/);
 assert.match(html,/id="importBackupFile"/);
 for(const id of ['clearFinanceData','clearFinanceConfirm','clearSessions','clearSessionsConfirm'])assert.match(html,new RegExp('id="'+id+'"'));
});

test('mobile editable controls have a 16px floor without viewport zoom restrictions',()=>{
 const css=read('graphite.css');
 const rule=css.slice(css.lastIndexOf('@media (max-width: 650px), (pointer: coarse)'));
 for(const target of ['input:not(', 'textarea', 'select', '[contenteditable]'])assert.ok(rule.includes(target));
 assert.match(rule,/font-size:\s*max\(16px, 1rem\)\s*!important/);
 const viewport=html.match(/<meta name="viewport"[^>]+>/)?.[0];
 assert.ok(viewport);
 assert.doesNotMatch(viewport,/maximum-scale|user-scalable/i);
});
