import test from 'node:test';
import assert from 'node:assert/strict';
import core from '../core.js';
import {buildFinanceSummary} from '../selectors.js';
import {buildFinanceLedger,createManualFinance,financePeriod,manualOverlap,classifyFinanceImportBatch} from '../views/finance-model.js';
import {buildDashboardModel} from '../views/dashboard-model.js';
import {operationMarkup} from '../views/graphite-finance.js';
import {analyzeImportSource,buildImportReview} from '../views/import-model.js';
import {backupPayload} from '../views/backup-storage.js';
import {planBackup} from '../views/backup-model.js';

const zones=['UTC','Europe/Astrakhan','America/New_York','Europe/Berlin','Pacific/Apia','Asia/Tokyo'];
const now=new Date('2026-12-28T12:00:00Z');
const card='Заявка обработана. | - | 10800 мин. | - | 100 руб.';
const funding='Перенос времени. | 0 мин. | 10800 мин. | 10800 мин. | -';
const imported=(timestamp,body,id)=>({id,...core.parseFinance(timestamp+' | '+body).records[0]});
const manual=timestamp=>createManualFinance({id:'gf-manual-pay',kind:'card',amount:'100',timestamp},now).row;
const copy=finance=>JSON.parse(JSON.stringify(backupPayload({finance,sessions:[],importLog:[],accountCosts:{}},now)));
function inZones(run){
 const old=process.env.TZ;
 try{for(const zone of zones){process.env.TZ=zone;run(zone);}}
 finally{if(old===undefined)delete process.env.TZ;else process.env.TZ=old;}
}

test('DST: a later credit cannot fund a prior manual card payout in any device zone',()=>{
 const pay=manual('2026-03-08 02:45:00'),credit=imported('2026-03-08 03:15:00',funding,'credit');
 const original=copy([credit,pay]);
 inZones(zone=>{
  const rows=original.finance,book=buildFinanceLedger([],rows);
  assert.deepEqual(book.invalid.map(x=>x.id),[pay.id],zone);
  assert.deepEqual(book.rows.map(x=>x.row.id),[pay.id,credit.id]);
  assert.equal(book.main,10800);
  assert.match(operationMarkup(book.rows[0]),/02:45/);
  const today=new Date(2026,2,8,12),home=buildDashboardModel([],rows,'today',today);
  assert.equal(home.balance.balanceMinutes,10800);
  for(const p of [home.payouts,financePeriod(book,rows,'today',today).payouts,buildFinanceSummary([],rows)]){
   assert.deepEqual([p.withdrawnRub,p.withdrawnNetRub,p.withdrawnFeeRub,p.withdrawnCardCount,p.lastWithdrawalAt],[0,0,0,0,null],zone);
  }
  const plan=planBackup(copy([]),original,'replace');
  assert.equal(plan.error,'');
  assert.deepEqual(copy(plan.next.finance),original);
  assert.deepEqual(buildFinanceLedger([],plan.next.finance).invalid,book.invalid);
 });
});

test('CR-05: minute-only v1 timestamp and zero seconds require review in either merge direction',()=>{
 const credit=imported('2026-12-20 10:00:00',funding,'credit');
 const short='2026-12-21 10:00',pay=manual(short+':00');
 const rg={...imported(short,card,'rg'),timestamp:short};
 const a=copy([credit,pay]),b=copy([credit,rg]);
 const before=JSON.stringify([a,b]);
 inZones(zone=>{
  for(const [x,y] of [[a,b],[b,a]]){
   assert.match(planBackup(x,y,'merge').error,/совпад|свер/i,zone);
   const replaced=planBackup(x,y,'replace');
   assert.equal(replaced.error,'');
   assert.deepEqual(copy(replaced.next.finance),y);
  }
  assert.equal(rg.quantityRaw,'10800 мин.');
  assert.ok(manualOverlap(pay,rg)&&manualOverlap(rg,pay));
  assert.equal(classifyFinanceImportBatch([rg],[pay]).manualCount,1);
  const source=analyzeImportSource(short+' | '+card);
  const review=buildImportReview(source,{finance:[credit,{...pay,timestamp:short}]});
  assert.deepEqual([review.possible.length,review.valid.length,review.canApply],[1,0,false]);
  assert.equal(source.units[0].record.sourceTimestamp,short);
  const separate=buildImportReview(source,{finance:a.finance,included:new Set([source.units[0].start])});
  assert.equal(separate.valid.length,1);
  const repeat=buildImportReview(source,b);
  assert.deepEqual([repeat.duplicates.length,repeat.valid.length,repeat.canApply],[1,0,false]);
  const independent=planBackup(a,copy([credit,imported(short+':01',card,'later')]));
  assert.equal(independent.error,'');
  assert.equal(independent.next.finance.length,3);
  assert.equal(JSON.stringify([a,b]),before);
 });
});

test('DST: sessions, daily endpoints, last payout and last balance follow report time',()=>{
 inZones(zone=>{
  for(const day of ['2026-03-08','2026-03-29','2011-12-30']){
   const early=day+' 02:45:00',late=day+' 03:15:00';
   const session={id:'s',startedAt:early,duration:1200,account:'A',game:'G'};
   const transfer=createManualFinance({id:'gf-manual-tr',kind:'transfer',timestamp:late},now).row;
   assert.ok(transfer,zone);
   const book=buildFinanceLedger([session],[transfer]);
   assert.deepEqual([book.minutes,book.main,book.invalid.length],[0,1080,0],zone);
   assert.deepEqual(book.daily.map(p=>p.value),[0]);
   const rows=[imported(late,card,'b'),imported(early,card,'a')];
   const p=buildFinanceSummary([],rows);
   assert.deepEqual([p.lastWithdrawalAt,p.withdrawnNetRub],[late,194],zone);
   assert.equal(buildFinanceSummary([],[imported(late,funding,'b'),imported(early,funding,'a')]).balanceAt,late);
   const period=financePeriod(buildFinanceLedger([],rows),rows,'all');
   assert.equal(period.payouts.withdrawnNetRub,194);
   assert.equal(period.points.at(-1).date,late);
   assert.equal(buildDashboardModel([],rows,'all').payouts.withdrawnNetRub,194);
  }
 });
});

test('Equal report times keep sessions first and the existing operation order',()=>{
 const time='2026-12-21 10:00:00';
 const session={id:'s',startedAt:time,duration:1200,account:'A',game:'G'};
 const pay=manual(time),credit={...imported(time,funding,'credit'),timestamp:'2026-12-21T10:00'};
 assert.deepEqual(buildFinanceLedger([session],[pay,credit]).rows.map(x=>x.kind),['earned','card','transfer']);
 assert.equal(buildFinanceLedger([session],[credit,pay]).invalid.length,0);
 assert.equal(buildFinanceLedger([session],[pay,credit]).invalid.length,1);
});
