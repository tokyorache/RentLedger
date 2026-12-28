import test from 'node:test';
import assert from 'node:assert/strict';
import core from '../core.js';
import {buildAccountStats,buildFinanceSummary} from '../selectors.js';
import {buildDashboardModel} from '../views/dashboard-model.js';
import {buildAnalytics} from '../views/comparison.js';
import {buildFinanceLedger,financePeriod} from '../views/finance-model.js';

test('Acceptance: amounts, sessions and minutes agree across all four sections, including per-payout rounding',()=>{
 const today=new Date(2026,11,26,12);
 const sessions=[
  {id:'a',account:'Alpha',game:'Game A',startedAt:'2026-12-24 09:00:00',duration:12000},
  {id:'b',account:'Beta',game:'Game B',startedAt:'2026-12-25 09:00:00',duration:61},
  {id:'c',account:'alpha',game:'Game A',startedAt:'2026-12-26 09:00:00',duration:59},
  {id:'d',account:'Gamma',game:'Game C',startedAt:'2026-11-25 09:00:00',duration:60}
 ];
 const finance=[
  '2026-12-24 10:00:00 | Перенос времени. | 0 мин. | 10800 мин. | 10800 мин. | -',
  '2026-12-25 10:00:00 | Заявка обработана. | - | 162 мин. | - | 10,50 руб.',
  '2026-12-26 10:00:00 | Заявка обработана. | - | 162 мин. | - | 10,50 руб.'
 ].map((line,i)=>{const parsed=core.parseFinance(line);assert.deepEqual(parsed.errors,[]);return {...parsed.records[0],id:'f'+i};});
 const ledger=buildFinanceLedger(sessions,finance);
 for(const mode of ['today','7d','month','all']){
  const d=buildDashboardModel(sessions,finance,mode,today);
  const a=buildAnalytics(sessions,mode,{},today).now;
  const f=buildFinanceSummary(d.sessions,finance.filter(r=>core.isInPeriod(r.timestamp,d.period)));
  const accounts=buildAccountStats(d.sessions).map(([,s])=>s);
  const period=financePeriod(ledger,finance,mode,today);
  assert.equal(d.mins,a.minutes);assert.equal(d.mins,f.earnedMinutes);
  assert.equal(d.sessions.length,a.count);assert.equal(a.count,f.sessionCount);
  assert.equal(d.mins,accounts.reduce((sum,s)=>sum+s.minutes,0));
  assert.equal(d.sessions.length,accounts.reduce((sum,s)=>sum+s.count,0));
  assert.ok(Math.abs(d.income-accounts.reduce((sum,s)=>sum+s.income,0))<1e-8);
  assert.equal(d.income,a.income);assert.equal(d.income,f.earnedRub);
  assert.deepEqual(d.payouts,period.payouts);
  assert.equal(d.payouts.withdrawnNetRub,f.withdrawnNetRub);
 }
 assert.equal(ledger.rows.find(r=>r.kind==='transfer').feeMinutes,1200);
 const payouts=financePeriod(ledger,finance,'month',today).payouts;
 assert.equal(payouts.withdrawnRub,21);assert.equal(payouts.withdrawnFeeRub,.64);assert.equal(payouts.withdrawnNetRub,20.36);
});
