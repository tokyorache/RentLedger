import test from 'node:test';
import assert from 'node:assert/strict';
import {buildAccountRows} from '../views/accounts.js';
import {accountTotals,sortAccountRows,accountGamePage,editOneAccountCost,accountTableHtml,accountTrend,paybackMarkup} from '../views/graphite-accounts.js';

const now=new Date(2026,11,25,12);
const row=(account,game,duration,day=25)=>({account,game,duration,startedAt:'2026-12-'+String(day).padStart(2,'0')+' 10:00:00'});
const costs={a:{accountCost:100,games:{game:50,old:71}},b:{accountCost:null,games:{game:80}}};

test('Graphite accounts: сортировка, неактивные аккаунты, окупаемость независимо от периода',()=>{
 const rows=buildAccountRows([row('A','Game',600),row('B','Game',120),row('C','Other',120,5)],'7d',now,costs);
 assert.equal(rows.length,3);assert.equal(rows.find(r=>r.name==='C').income,0);
 assert.deepEqual(sortAccountRows(rows,'income',-1).map(r=>r.name),['A','B','C']);
 assert.deepEqual(sortAccountRows(rows,'rate',1).map(r=>r.name),['B','A','C']);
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
test('Graphite accounts: таблица экранирует имена, показывает вложения и окупаемость',()=>{
 const rows=buildAccountRows([row('<A>','<Game>',12345)],'all',now,{'<a>':{accountCost:101,games:{}}});
 const html=accountTableHtml(rows,'all',now,'income',-1);
 assert.match(html,/&lt;A&gt;/);assert.doesNotMatch(html,/<A>/);assert.doesNotMatch(html,/gac-spark/);assert.match(html,/Вложено/);assert.match(html,/Окупился/);
 assert.match(html,/101,00/);assert.match(html,/progressbar/);
});
test('Graphite accounts: график совпадает с начислениями, ноль вложений и отсутствие цены различаются',()=>{
 const rows=buildAccountRows([row('A','Game',600,19),row('A','Game',120,25),row('B','Game',60)],'7d',now,{a:{accountCost:0,games:{}}});
 const a=rows.find(x=>x.name==='A'),b=rows.find(x=>x.name==='B');
 assert.equal(accountTrend(a,'7d',now).points.length,7);
 assert.ok(Math.abs(accountTrend(a,'7d',now).points.reduce((s,p)=>s+p.value,0)-a.income)<1e-8);
 assert.match(paybackMarkup(a.payback),/Без вложений/);assert.match(paybackMarkup(b.payback),/Не указана/);
});

test('Сводка суммирует только положительные остатки, не компенсирует их превышением и не дублирует стоимость игр',()=>{
 const rows=buildAccountRows([row('A','Game',6000),row('B','Game',120),row('C','Other',120),row('D','Free',600)],'today',now,{...costs,d:{accountCost:0,games:{free:99}}});
 const totals=accountTotals(rows);
 assert.deepEqual(totals,{invested:180,remaining:73,positive:2,paid:1,unknown:1,partial:0});
 assert.match(paybackMarkup(rows[0].payback),/width:100%/);
 assert.match(paybackMarkup(rows[0].payback),/350%/);
 assert.deepEqual(accountTotals([]),{invested:0,remaining:0,positive:0,paid:0,unknown:0,partial:0});
});
test('Частичный расчёт включает покупки без сессий и исключает начисления игр без цены',()=>{
 const rows=buildAccountRows([row('A','Game',120,5),row('A','Other',6000)],'today',now,{a:{accountCost:null,games:{game:50,old:71}}});
 const p=rows[0].payback;
 assert.equal(accountTotals(rows).remaining,114);assert.equal(p.earned,7);
 assert.match(paybackMarkup(p),/Частично · 2 из 3/);
 assert.match(paybackMarkup(p.games.find(g=>g.key==='old'),true),/71,00/);
 assert.doesNotMatch(paybackMarkup(p.games.find(g=>g.key==='other'),true),/progressbar|%/);
 assert.match(accountTableHtml(rows,'today',now,'name',1),/Частично/);
});
