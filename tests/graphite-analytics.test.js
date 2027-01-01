import test from 'node:test';
import assert from 'node:assert/strict';
import core from '../core.js';
import { buildAnalytics,contributionPage,contributionDelta,buildAnalyticsTrend,grainOptions,incomeShares } from '../views/comparison.js';
import { comparisonSummary,contributionRowsHtml } from '../views/analytics.js';
import { analyticsGeometry,analyticsSvg } from '../views/analytics-chart.js';
import { buildDashboardModel } from '../views/dashboard-model.js';

const today=new Date(2026,11,25,12);
const row=(date,account,game,duration)=>({startedAt:date+' 12:00:00',account,game,duration});
const rows=[row('2026-12-19','A','Game 1',180),row('2026-12-25','a','GAME  1',60),
  row('2026-12-12','A','Lost',120),row('2026-12-18','B','Game 1',60),row('2026-12-25','B','New',540),
  row('2026-12-26','C','Future',100),row('2026-12-11','A','Outside',999)];
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8, a+' != '+b);

test('Analytics: начисления и календарные границы согласованы с главной, вклад игр и аккаунтов сходится',()=>{
  const model=buildAnalytics(rows,'7d',{},today),home=buildDashboardModel(rows,[],'7d',today);
  close(model.now.income,home.income);close(model.before.income,home.prevIncome);
  assert.equal(model.now.count,3);assert.equal(model.before.count,2);assert.equal(model.now.accounts,2);
  assert.equal(model.groups.game.find(x=>x.key==='lost').active.count,0);
  assert.equal(model.groups.game.find(x=>x.key==='new').prior.count,0);
  for(const cut of ['game','account'])close(model.groups[cut].reduce((sum,item)=>sum+contributionDelta(item,false),0),model.now.income-model.before.income);
  const filtered=buildAnalytics(rows,'7d',{account:'a',game:'game 1'},today);
  assert.equal(filtered.now.minutes,240);assert.equal(filtered.before.minutes,0);
  assert.equal(filtered.options.game.length,5);
});
test('Analytics: 50 игр, 20 000 сессий; топ-5, остаток, 10 на странице, полнотекстовый поиск и сортировка',()=>{
  const data=Array.from({length:20000},(_,i)=>row('2026-12-25','A'+(i%12),'Game '+(i%50),i%50+1));
  const model=buildAnalytics(data,'all',{},today);
  assert.equal(model.now.count,20000);
  const items=model.groups.game,summary=contributionPage(items,{compare:false});
  assert.equal(summary.visible.length,5);assert.equal(summary.total,50);
  close(summary.remainder+summary.visible.reduce((s,x)=>s+x.active.income,0),model.now.income);
  const last=contributionPage(items,{compare:false,expanded:true,page:99,sort:'az'});
  assert.equal(last.page,4);assert.equal(last.visible.length,10);
  const unique=contributionPage(items,{compare:false,expanded:true,query:'GAME 49',page:4});
  assert.equal(unique.page,0);assert.equal(unique.matched,1);assert.equal(unique.visible[0].name,'Game 49');
  assert.equal(contributionPage(items,{compare:false,expanded:true,query:'not here'}).visible.length,0);
  const share=incomeShares(model,'game');assert.equal(share.length,6);assert.equal(share[5].name,'Остальные (45)');
  close(share.reduce((s,x)=>s+x.share,0),1);close(share.reduce((s,x)=>s+x.income,0),model.now.income);
});
test('Analytics: тренды суммируют данные без потерь, включая неодинаковые месяцы и годы',()=>{
  const fixture=[...rows,row('2024-12-31','A','Game',300),row('2025-12-31','A','Game',500),row('2026-11-25','A','Game',50)];
  for(const mode of ['today','7d','30d','month','year','all']){
    const model=buildAnalytics(fixture,mode,{},today);
    for(const grain of grainOptions(model)){
      const trend=buildAnalyticsTrend(model,grain);
      close(trend.current.reduce((s,p)=>s+p.income,0),model.now.income);
      close(trend.previous.reduce((s,p)=>s+p.income,0),model.before.income);
      assert.equal(trend.current.reduce((s,p)=>s+p.count,0),model.now.count);
    }
  }
  const unequal=buildAnalytics(fixture,'month',{},new Date(2026,2,31,12));
  const trend=buildAnalyticsTrend(unequal,'day');assert.equal(trend.current.length,31);assert.equal(trend.previous.length,28);
  assert.equal(buildAnalyticsTrend(buildAnalytics(fixture,'all',{},today),'day').grain,'month');
});
test('Analytics: пустые периоды, отсутствие предыдущих записей, безопасные нули и один день',()=>{
  const empty=buildAnalytics([],'all',{},today);assert.equal(empty.range,null);assert.equal(empty.now.average,null);
  assert.deepEqual(incomeShares(empty,'game'),[]);
  const current=buildAnalytics([row('2026-12-25','A','G',60)],'today',{},today);
  const summary=comparisonSummary(current,false);assert.doesNotMatch(summary,/Infinity|NaN|%/);
  const trend=buildAnalyticsTrend(current,'day'),g=analyticsGeometry(trend,'income',280);
  assert.equal(g.count,1);assert.equal(g.current[0].value,core.incomeForMinutes(60));
  assert.match(analyticsSvg(g,'day','income'),/ga-line-point/);
  const prior=buildAnalytics([row('2026-12-24','A','G',60)],'today',{},today);
  assert.equal(prior.now.count,0);assert.equal(prior.before.count,1);
  assert.equal(incomeShares(prior,'game').length,0);
});
test('Analytics: HTML не вставляет пользовательские теги и показывает суммы, минуты и денежный вклад',()=>{
  const model=buildAnalytics([row('2026-12-25','A','<img src=x onerror=alert(1)>',12345)],'all',{},today);
  const visible=contributionPage(model.groups.game,{compare:false});
  const html=contributionRowsHtml(model,'game',visible);
  assert.match(html,/&lt;img/);assert.doesNotMatch(html,/<img/);
  assert.match(html,/₽/);assert.match(html,/Всего минут/);
});

import { activityStats } from '../views/comparison.js';
import { activityHtml } from '../views/analytics.js';
test('Без базы для сравнения нет знака роста, доход ранжируется без оси изменений',()=>{
  for(const mode of ['today','all']){
    const model=buildAnalytics([row('2026-12-25','A','G',60)],mode,{},today);
    const html=comparisonSummary(model,false);
    assert.doesNotMatch(html,/ga-positive|%|Предыдущий период/);
    if(mode==='today')assert.match(html,/нет записей/);
    assert.doesNotMatch(contributionRowsHtml(model,'game',contributionPage(model.groups.game,{compare:false}),false),/ga-axis|ga-positive/);
  }
  const empty=buildAnalytics([],'all',{},today);
  assert.doesNotMatch(activityHtml(empty,false)+comparisonSummary(empty,false),/NaN|Infinity|undefined/);
});
test('Календарь не меняет дневные рекорды, показывает суммы и длительности',()=>{
  const model=buildAnalytics([row('2025-01-01','A','G',75),row('2025-01-01','A','G',60),row('2025-01-02','A','G',30),row('2025-12-31','B','Z',110)],'all',{},today);
  const a=activityStats(model);
  assert.equal(a.mean,4/365);assert.equal(a.peak,2);assert.equal(a.best.minutes,135);
  assert.ok(a.buckets.length<=31);assert.equal(a.buckets.reduce((n,b)=>n+b.count,0),4);
  assert.match(activityHtml(model),/110 мин/);assert.match(activityHtml(model),/₽/);
});
test('Равные начисления не отмечаются как рост или снижение',()=>{
  const m=buildAnalytics(['24','25'].map(d=>row('2026-12-'+d,'A','G',60)),'today',{},today);
  assert.doesNotMatch(comparisonSummary(m,false),/ga-positive|ga-negative|NaN|Infinity/);
});
