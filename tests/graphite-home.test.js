import test from 'node:test';
import assert from 'node:assert/strict';
import core from '../core.js';
import { buildDashboardModel, buildHomeTrend, accountShare } from '../views/dashboard-model.js';
import { homeAxis, homeChartGeometry, homeChartSvg } from '../views/home-chart.js';
import { homeRankingHtml, renderGraphiteHome } from '../views/home.js';

const today=new Date(2026,11,25,12);
const session=(day,account,duration)=>({startedAt:'2026-12-'+String(day).padStart(2,'0')+' 10:00:00',account,game:'Test',duration});
const finance=line=>core.parseFinance(line).records[0];
const transfer=finance('2026-12-25 10:15:00 | Перенос времени. | 0 мин. | 10800 мин. | 10800 мин. | -');
const card=finance('2026-12-24 09:00:00 | Заявка обработана. | - | 41295 мин. | - | 2676 руб.');
const oldCard=finance('2026-12-01 08:00:00 | Заявка обработана. | - | 10800 мин. | - | 700 руб.');

test('Главная: баланс не зависит от периода, доход и чистые выплаты зависят',()=>{
  const rows=[session(18,'a',60),session(19,'a',60),session(25,'b',120)];
  const financeRows=[transfer,card,oldCard];
  const week=buildDashboardModel(rows,financeRows,'7d',today);
  const day=buildDashboardModel(rows,financeRows,'today',today);
  const all=buildDashboardModel(rows,financeRows,'all',today);
  assert.deepEqual(week.balance,day.balance);
  assert.deepEqual(day.balance,all.balance);
  assert.equal(week.balance.balanceRub,700);
  assert.equal(week.balance.balanceNetRub,679);
  assert.equal(week.income,10.5);
  assert.equal(week.previous.length,1);
  assert.equal(week.prevIncome,3.5);
  assert.equal(week.average,1.5);
  assert.equal(day.income,7);
  assert.equal(day.payouts.withdrawnNetRub,0);
  assert.equal(week.payouts.withdrawnNetRub,2595.72);
  assert.equal(all.payouts.withdrawnNetRub,3274.72);
  assert.equal(all.days,25);
  assert.equal(all.average,14/25);
});

test('Главная: среднее за календарный день учитывает дни без сессий, даже на переводе часов',()=>{
  const date=new Date(2026,2,31,12);
  const m=buildDashboardModel([{startedAt:'2026-03-25 10:00:00',account:'a',game:'Game',duration:420}],[],'7d',date);
  assert.equal(m.days,7);
  assert.equal(m.average,3.5);
  const trend=buildHomeTrend(m);
  assert.equal(trend.points.length,7);
  assert.equal(trend.points[0].value,24.5);
  assert.ok(trend.points.slice(1).every(p=>p.value===0));
});

test('Главная: сегодняшняя точка, нули, месяцы и годы истории не теряют суммы',()=>{
  const rows=[session(1,'a',60),session(25,'a',120)];
  const day=buildHomeTrend(buildDashboardModel(rows,[],'today',today));
  assert.equal(day.unit,'day');
  assert.equal(day.points.length,1);
  assert.equal(day.points[0].value,7);
  const all=buildHomeTrend(buildDashboardModel(rows,[],'all',today));
  assert.equal(all.points.length,25);
  assert.equal(all.points[2].value,0);
  const longRows=[{...rows[0],startedAt:'2024-12-01 10:00:00'},rows[1]];
  const long=buildHomeTrend(buildDashboardModel(longRows,[],'all',today));
  assert.equal(long.unit,'month');
  assert.equal(long.points.length,25);
  assert.equal(long.points.reduce((sum,p)=>sum+p.value,0),10.5);
  const veryLong=buildHomeTrend(buildDashboardModel([{...rows[0],startedAt:'2010-12-01 10:00:00'},rows[1]],[],'all',today));
  assert.equal(veryLong.unit,'year');
  assert.equal(veryLong.points.length,17);
  assert.equal(veryLong.points.reduce((sum,p)=>sum+p.value,0),10.5);
});

test('Главная: нет данных о балансе и выплатах до импорта финансов, сравнение с нулём не бесконечно',()=>{
  const m=buildDashboardModel([session(25,'a',60)],[],'today',today);
  assert.equal(m.balance.balanceRub,null);
  assert.equal(m.hasFinance,false);
  assert.equal(m.change,null);
  const empty=buildDashboardModel([],[],'all',today);
  assert.equal(empty.hasData,false);
  assert.equal(empty.average,null);
  assert.deepEqual(buildHomeTrend(empty).points,[]);
});

test('Главная: топ 5 из 20 аккаунтов, доли от всех начислений и нормализация логинов',()=>{
  const rows=Array.from({length:20},(_,i)=>session(25,'account_'+i,(i+1)*60));
  rows.push(session(25,' ACCOUNT_19 ',60));
  const m=buildDashboardModel(rows,[],'today',today);
  assert.equal(m.topAccounts.length,5);
  assert.equal(m.topAccounts[0].name,'account_19');
  assert.equal(m.topAccounts[0].value,73.5);
  assert.equal(accountShare(m.topAccounts[0].value,m.income),21/211*100);
  assert.ok(m.topAccounts.reduce((s,p)=>s+accountShare(p.value,m.income),0)<100);
  assert.equal(accountShare(0,0),0);
  assert.doesNotMatch(homeRankingHtml(m),/account_0\b/);
  const malicious=buildDashboardModel([session(25,'<tag>',60)],[],'today',today);
  assert.match(homeRankingHtml(malicious),/&lt;tag&gt;/);
  assert.doesNotMatch(homeRankingHtml(malicious),/<tag>/);
});

test('Главная: координаты соответствуют точным значениям, шкала покрывает максимум и график имеет доступную подпись',()=>{
  const axis=homeAxis([0,2.1,18]);
  assert.ok(axis.max>=18);
  assert.equal(axis.max,axis.step*4);
  const g=homeChartGeometry([{value:5,label:'<1>',detail:'1 дек.'},{value:0,label:'2',detail:'2 дек.'},{value:18,label:'3',detail:'3 дек.'}]);
  assert.ok(g.points[0].x<g.points[1].x);
  assert.ok(g.points[2].y<g.points[0].y&&g.points[0].y<g.points[1].y);
  const svg=homeChartSvg(g,'Начисления "по дням"');
  assert.match(svg,/aria-label="Начисления &quot;по дням&quot;"/);
  assert.match(svg,/&lt;1&gt;/);
  assert.doesNotMatch(svg,/NaN|Infinity|<1>/);
  assert.doesNotMatch(homeChartSvg(homeChartGeometry([{value:0,label:'Сегодня'}]),'Сегодня'),/NaN|Infinity/);
  const weekSvg=homeChartSvg(homeChartGeometry(Array.from({length:7},(_,i)=>({value:i,label:String(i+1)}))),'Неделя');
  assert.equal((weekSvg.match(/class="gh-chart-date gh-extra-date"/g)||[]).length,2);
  assert.equal((weekSvg.match(/class="gh-chart-date"/g)||[]).length,3);
});

test('Главная: скрытие финансов очищает ранги, точки графика и все денежные значения',t=>{
  const original=globalThis.document, nodes=new Map();
  const element=()=>({textContent:'',hidden:false,className:'',classList:{toggle(){},add(){}},querySelector(){return this},replaceChildren(){this.textContent='';}});
  globalThis.document={documentElement:{hasAttribute:name=>name==='data-private'},getElementById:id=>{if(!nodes.has(id))nodes.set(id,element());return nodes.get(id);}};
  t.after(()=>{if(original===undefined)delete globalThis.document;else globalThis.document=original;});
  const m=buildDashboardModel([session(25,'private_account',12000)],[transfer,card],'today',today);
  renderGraphiteHome(m);
  for(const id of ['gHomeBalanceNow','gHomeEarned','gHomeAverage','gHomePayout','gHomeSessions','gHomeTotalMinutes','gHomeMinutes'])assert.match(nodes.get(id).textContent,/••••/,id);
  assert.equal(nodes.get('gHomeTrend').textContent,'График скрыт');
  assert.equal(nodes.get('gHomeRanks').textContent,'Рейтинг скрыт');
  assert.equal(nodes.get('gHomeChange').hidden,true);
  assert.equal(nodes.get('gHomeMinutes').title,'');
  assert.doesNotMatch([...nodes.values()].map(n=>n.textContent).join(' '),/700|679|2676|private_account/);
});

test('Главная показывает даты, текущий баланс и доли по модели при наличии остатка RG',t=>{
  const original=globalThis.document,nodes=new Map();
  const element=()=>({classList:{toggle(){},remove(){}},querySelector(){return this},replaceChildren(){},
    setAttribute(){},addEventListener(){},style:{setProperty(){}}});
  globalThis.document={documentElement:{hasAttribute:()=>false},getElementById(id){
    if(!nodes.has(id))nodes.set(id,element());
    return nodes.get(id);
  }};
  t.after(()=>{if(original===undefined)delete globalThis.document;else globalThis.document=original;});
  const m=buildDashboardModel([session(24,'a',4000),session(25,'b',8000)],[transfer],'month',today);
  renderGraphiteHome(m);
  assert.match(nodes.get('gHomeDates').textContent,/^1.*25 декабря 2026/);
  assert.match(nodes.get('gHomeBalanceNow').textContent,/700,00/);
  assert.equal(nodes.has('gHomeNet'),false);
  assert.equal(nodes.has('gHomeCash'),false);
  assert.match(nodes.get('gHomeRanks').innerHTML,/66,7 %/);
  assert.equal(nodes.get('gHomeChange').hidden,true);
  assert.match(nodes.get('gHomeTrend').innerHTML,/gh-line/);
  for(const [mode,pattern] of [['today',/^25 декабря 2026/],['7d',/^19.*25 декабря/],['all',/^24.*25 декабря/]]){
    renderGraphiteHome(buildDashboardModel([session(24,'a',4000),session(25,'b',8000)],[transfer],mode,today));
    assert.match(nodes.get('gHomeDates').textContent,pattern);
    assert.equal(nodes.get('gHomeCompare').hidden,mode==='all');
  }
});
