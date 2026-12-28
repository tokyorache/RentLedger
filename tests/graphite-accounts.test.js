import test from 'node:test';
import assert from 'node:assert/strict';
import {buildAccountRows} from '../views/accounts.js';
import {sortAccountRows,accountGamePage,editOneAccountCost,accountTableHtml,accountTrend,paybackMarkup} from '../views/graphite-accounts.js';

const now=new Date(2026,11,25,12);
const row=(account,game,duration,day=25)=>({account,game,duration,startedAt:'2026-12-'+String(day).padStart(2,'0')+' 10:00:00'});
const costs={a:{accountCost:100,games:{game:50,old:71}},b:{accountCost:null,games:{game:80}}};

test('Graphite accounts: сортировка, неактивные аккаунты, окупаемость независимо от периода',()=>{
 const rows=buildAccountRows([row('A','Game',600),row('B','Game',120),row('C','Other',120,5)],'7d',now,costs);
 assert.equal(rows.length,3);assert.equal(rows.find(r=>r.name==='C').income,0);
 assert.deepEqual(sortAccountRows(rows,'income',-1).map(r=>r.name),['A','B','C']);
 assert.deepEqual(sortAccountRows(rows,'rate',1).map(r=>r.name),['B','A','C']);
 assert.deepEqual(sortAccountRows(rows,'income',-1,true).map(r=>r.name),['A','B','C']);
 assert.equal(rows.find(r=>r.name==='A').payback.cost,100);
});
test('Graphite accounts: поиск 50 игр, страницы по 10, последняя страница и пустой результат',()=>{
 const rows=buildAccountRows(Array.from({length:20000},(_,i)=>row('A','Game '+(i%50),60+i%50)),'all',now);
 const games=rows[0].games;
 assert.equal(games.length,50);assert.equal(accountGamePage(games).visible.length,10);
 assert.equal(accountGamePage(games,'',9).page,4);
 const found=accountGamePage(games,'GAME 49',4);assert.equal(found.total,1);assert.equal(found.visible[0].name,'Game 49');assert.equal(found.page,0);
 assert.equal(accountGamePage(games,'not found').visible.length,0);
});
test('Graphite accounts: целевое редактирование стоимости, сохранённые без сессий записи не теряются',()=>{
 const edit=editOneAccountCost(costs,'A','game','123,45');assert.equal(edit.ok,true);
 assert.deepEqual(edit.value.a,{accountCost:100,games:{game:123.45,old:71}});
 assert.deepEqual(edit.value.b,costs.b);assert.equal(costs.a.games.game,50);
 const clear=editOneAccountCost(edit.value,'A','game','');assert.equal(clear.ok,true);
 assert.deepEqual(clear.value.a.games,{old:71});
 const zero=editOneAccountCost(clear.value,'A',null,'0');assert.equal(zero.value.a.accountCost,0);
 assert.equal(editOneAccountCost(costs,'A','game','0').ok,false);
 assert.equal(editOneAccountCost(costs,'A','game','-12').ok,false);
 assert.equal(editOneAccountCost(costs,'A','game','1.234').ok,false);
 assert.equal(editOneAccountCost(costs,'A','__proto__','15').value.a.games['__proto__'],15);
 assert.equal(editOneAccountCost(costs,'A',null,'').value.a.accountCost,null);
});
test('Graphite accounts: таблица экранирует имена, в приватном режиме нет сумм, минут, графиков или процентов',()=>{
 const rows=buildAccountRows([row('<A>','<Game>',12345)],'all',now,{'<a>':{accountCost:101,games:{}}});
 const html=accountTableHtml(rows,'all',now,false,'income',-1);
 assert.match(html,/&lt;A&gt;/);assert.doesNotMatch(html,/<A>/);assert.match(html,/gac-spark/);
 const hidden=accountTableHtml(rows,'all',now,true,'name',1);
 assert.doesNotMatch(hidden,/gac-spark|progressbar|12.?345|101,00/);
 assert.match(hidden,/••••/);assert.doesNotMatch(paybackMarkup(rows[0].payback,true),/progressbar|%/);
});
test('Graphite accounts: график совпадает с начислениями, ноль вложений и отсутствие цены различаются',()=>{
 const rows=buildAccountRows([row('A','Game',600,19),row('A','Game',120,25),row('B','Game',60)],'7d',now,{a:{accountCost:0,games:{}}});
 const a=rows.find(x=>x.name==='A'),b=rows.find(x=>x.name==='B');
 assert.equal(accountTrend(a,'7d',now).points.length,7);
 assert.ok(Math.abs(accountTrend(a,'7d',now).points.reduce((s,p)=>s+p.value,0)-a.income)<1e-8);
 assert.match(paybackMarkup(a.payback),/Без вложений/);assert.match(paybackMarkup(b.payback),/Не указана/);
});
