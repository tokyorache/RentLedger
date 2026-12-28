import test from 'node:test';
import assert from 'node:assert/strict';
import { compareGames, buildAnalytics, contributionPage } from '../views/comparison.js';
import { comparisonSummary, contributionRowsHtml } from '../views/analytics.js';
import { renderBalance, payoutHint } from '../views/balance.js';
import { money, usdMoney, privateMode } from '../ui.js?v=2';

const today = new Date(2026, 11, 25, 12);
const row = (day, game, duration) => ({startedAt: '2026-12-'+String(day).padStart(2,'0')+' 10:00:00',game,duration});

test('Graphite: сравнение семи календарных дней учитывает обе границы и исчезнувшие игры', () => {
  const result = compareGames([
    row(11,'Outside',999), row(12,'Lost Game',120), row(18,'DEMO game',60),
    row(19,'Demo Game',60), row(25,'Demo  Game',60), row(26,'Future',999)
  ],'7d',today);
  assert.equal(result.minutes,120);
  assert.equal(result.previous,180);
  assert.equal(result.compare,true);
  assert.deepEqual(result.games.map(g=>[g.name,g.minutes,g.previous]),[
    ['Lost Game',0,120],['DEMO game',120,60]
  ]);
});

test('Graphite: 50 игр, сортировка по вкладу и отсутствие сравнения за всё время', () => {
  const rows = Array.from({length:50},(_,i)=>row(25,'Игра '+i,i+1));
  const result = compareGames(rows,'all',today);
  assert.equal(result.games.length,50);
  assert.equal(result.minutes,1275);
  assert.equal(result.previous,0);
  assert.equal(result.compare,false);
  assert.equal(result.games[0].name,'Игра 49');
  assert.equal(result.games.at(-1).name,'Игра 0');
});

function mockDocument(t, nodes, hidden) {
  const original=globalThis.document;
  globalThis.document={
    documentElement:{hasAttribute:name=>name==='data-private' && hidden},
    getElementById:id=>nodes[id]
  };
  t.after(()=>{if(original===undefined)delete globalThis.document;else globalThis.document=original;});
}
test('Graphite: начальный список ограничен пятью играми, поиск охватывает все 50 и экранирует имена', ()=>{
  const rows=Array.from({length:49},(_,i)=>row(25,'Игра '+i,i+2)).concat(row(25,'<Игра 50>',1)).map(r=>({...r,account:'demo'}));
  const model=buildAnalytics(rows,'all',{},today);
  const first=contributionPage(model.groups.game,{compare:false});
  assert.equal(first.visible.length,5);assert.equal(first.total,50);
  assert.doesNotMatch(contributionRowsHtml(model,'game',first,false),/Игра 50/);
  const found=contributionPage(model.groups.game,{compare:false,expanded:true,query:'ИГРА 50'});
  assert.equal(found.matched,1);
  const html=contributionRowsHtml(model,'game',found,false);
  assert.match(html,/&lt;Игра 50&gt;/);
  assert.doesNotMatch(html,/<Игра 50>/);
});

test('Graphite: в режиме конфиденциальности суммы и ранжирование по доходу скрыты',t=>{
  mockDocument(t,{},true);
  assert.equal(privateMode(),true);
  assert.equal(money(700),'•••• ₽');
  assert.equal(usdMoney(20),'•••• $');
  const model=buildAnalytics([row(25,'Zebra',12000),row(25,'Alpha',60)].map(r=>({...r,account:'demo'})),'all',{},today);
  const page=contributionPage(model.groups.game,{compare:false,hidden:true,sort:'amount',expanded:true});
  assert.equal(page.sort,'sessions');
  const summary=comparisonSummary(model,true),html=contributionRowsHtml(model,'game',page,true);
  assert.doesNotMatch(summary+html,/700|703|12000|₽|Всего минут|Начисления/);
  assert.ok(html.indexOf('Alpha')<html.indexOf('Zebra'));
});

test('Graphite: представление баланса скрывает остаток, минуты и оценку выплаты',t=>{
  const nodes={dashboardBalanceNow:{},dashboardBalanceHint:{},dashboardBalanceEstimate:{}};
  mockDocument(t,nodes,true);
  renderBalance('dashboard',{balanceRub:700,balanceAt:'2026-12-25 10:00:00',balanceMinutes:10800,balanceFeeRub:21,balanceNetRub:679});
  assert.equal(nodes.dashboardBalanceNow.textContent,'•••• ₽');
  assert.equal(nodes.dashboardBalanceHint.textContent,'•••• мин');
  assert.equal(nodes.dashboardBalanceEstimate.textContent,'Финансовые показатели скрыты');
  assert.doesNotMatch(payoutHint({withdrawnCardCount:1,withdrawnFeeRub:80.28,withdrawnNetRub:2595.72}),/80,28|595,72/);
});
