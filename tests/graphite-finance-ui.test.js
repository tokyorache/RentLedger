import test from 'node:test';
import assert from 'node:assert/strict';
import core from '../core.js';
import {buildFinanceSummary,buildPayoutSummary} from '../selectors.js';
import {buildFinanceLedger,createManualFinance,financePeriod,ledgerPage,manualOverlap,investmentSummary,financeKind,graphiteBalance,classifyFinanceImportBatch} from '../views/finance-model.js';
import {balanceDetails,reconciliation,payoutDetails,journalPage,walletMarkup,operationMarkup,resultMarkup} from '../views/graphite-finance.js';
import {buildAccountRows} from '../views/accounts.js';
const now=new Date(2026,11,26,12);
const session=(day,minutes,account='a',game='game')=>({id:'s'+day+account,startedAt:`2026-12-${String(day).padStart(2,'0')} 09:00:00`,duration:minutes,account,game});
function manual(kind,day,amount='',quantity=''){
 const result=createManualFinance({kind,timestamp:`2026-12-${String(day).padStart(2,'0')}T10:00:00`,amount,quantity,id:'gf-manual-'+kind+day},now);
 assert.ok(result.row,result.error);return result.row;
}
function imported(line,id='imported'){
 const p=core.parseFinance(line);assert.deepEqual(p.errors,[]);return {id,...p.records[0]};
}
const transfer=imported('2026-12-24 10:00:00 | Перенос времени. | 0 мин. | 10800 мин. | 10800 мин. | -','tr');
const card=imported('2026-12-25 10:00:00 | Заявка обработана. | - | 41295 мин. | - | 2676 руб.','ca');
const steam=imported('2026-12-25 11:00:00 | Заявка на вывод денег. Пополнение аккаунта: Test (5 $) | 10800 мин. | 800 мин. | 10000 мин. | -','st');

test('Graphite Finance: manual transfer moves all accumulated minutes; 10% withheld once, 3% payout once',()=>{
 const rows=[manual('transfer',24),manual('card',25,'700')];
 const book=buildFinanceLedger([session(24,12000),session(25,60)],rows);
 assert.equal(book.minutes,60);assert.ok(Math.abs(book.main)<1e-8);assert.equal(book.invalid.length,0);
 const t=book.rows.find(r=>r.kind==='transfer');assert.equal(t.quantity,12000);assert.equal(t.feeMinutes,1200);assert.equal(t.creditMinutes,10800);
 const c=book.rows.find(r=>r.kind==='card');assert.equal(c.net,679);assert.equal(c.feeRub,21);
 assert.equal(buildPayoutSummary(rows).withdrawnNetRub,679);
});
test('Graphite Finance: actual main balance takes precedence, a processed card cannot debit it a second time',()=>{
 const book=buildFinanceLedger([session(24,12000),session(25,120)], [transfer,card,steam]);
 assert.equal(book.minutes,120);assert.equal(book.main,10000);assert.equal(book.actualMinutes,10000);
 assert.equal(book.actualAt,steam.timestamp);assert.equal(book.invalid.length,0);
 const payout=buildPayoutSummary([transfer,card,steam]);assert.equal(payout.withdrawnNetRub,2595.72);assert.equal(payout.withdrawnSteamUsd,5);
 const c=book.rows.find(r=>r.kind==='card');assert.equal(c.main,10800);
 assert.ok(Math.abs(book.mainGrossRub-buildFinanceSummary([],[transfer,card,steam]).balanceRub)<1e-8);
});
test('Graphite Finance: manual Steam, refund and fee affect only accumulated minutes',()=>{
 const book=buildFinanceLedger([session(24,1800)],[manual('steam',24,'5','800'),manual('fee',25,'','100'),manual('refund',26,'','50')]);
 assert.equal(book.minutes,950);assert.equal(book.main,0);assert.equal(book.invalid.length,0);
});
test('Graphite Finance: snapshot is a comparison record only, preserved by existing backup format',()=>{
 const snapshot=manual('snapshot',25,'','123');const rows=[transfer,snapshot];
 const s=[session(24,12000),session(25,120)];
 const before=buildFinanceLedger(s,[transfer]),after=buildFinanceLedger(s,rows);
 assert.equal(after.minutes,before.minutes);assert.equal(after.main,before.main);assert.equal(after.snapshot.expected,120);assert.equal(after.snapshot.value,123);
 assert.equal(after.rows.length,before.rows.length);assert.equal(buildFinanceSummary(s,rows).balanceMinutes,10800);
 const checked=core.validateBackup({format:'rg-analytics-backup',version:1,sessions:s,finance:rows});assert.equal(checked.ok,true);assert.equal(financeKind(checked.value.finance[1]),'snapshot');
});
test('Graphite Finance: cannot transfer below 1000 or overspend either wallet',()=>{
 const book=buildFinanceLedger([session(24,900)],[manual('transfer',24),manual('card',25,'100'),manual('steam',26,'5','1000')]);
 assert.equal(book.invalid.length,3);assert.equal(book.minutes,900);assert.equal(book.main,0);
 const exact=buildFinanceLedger([session(24,1000)],[manual('transfer',24)]);assert.equal(exact.minutes,0);assert.equal(exact.main,900);
});
test('Graphite Finance: imported Steam without balance leaves unresolved source rather than inventing a debit',()=>{
 const row=imported('2026-12-25 10:00:00 | Пополнение Steam | - | 100 мин. | - | 5 $');
 const book=buildFinanceLedger([session(24,1000)],[row]);assert.equal(book.minutes,null);assert.equal(book.main,null);assert.equal(book.issues.length,1);
});
test('Graphite Finance: period affects chart, journal and payouts, not either current wallet',()=>{
 const rows=[transfer,card,steam],book=buildFinanceLedger([session(24,12000),session(25,120)],rows);
 const today=financePeriod(book,rows,'today',now);assert.equal(today.payouts.withdrawnNetRub,0);assert.equal(today.rows.length,0);
 const all=financePeriod(book,rows,'all',now);assert.equal(all.payouts.withdrawnNetRub,2595.72);assert.equal(all.payouts.withdrawnSteamUsd,5);assert.equal(all.points.length,2);assert.equal(book.main,10000);
 assert.equal(ledgerPage(all.rows,'payouts','all',0).total,2);assert.equal(ledgerPage(all.rows,'ledger','fees',0).total,2);
});
test('Graphite Finance: pagination reaches last record and handles more than 10000 sessions',()=>{
 const sessions=Array.from({length:12000},(_,i)=>({...session(24,1),id:'s'+i}));
 const book=buildFinanceLedger(sessions,[transfer]);assert.equal(book.rows.filter(r=>r.kind==='earned').length,1);assert.equal(book.rows[0].quantity,12000);
 const rows=Array.from({length:51},(_,i)=>({...book.rows[1],row:{...transfer,id:'r'+i}}));
 const page=ledgerPage(rows,'ledger','all',99);assert.equal(page.page,7);assert.equal(page.visible.length,2);assert.equal(page.total,51);
});
test('Graphite Finance: manual import duplicate requires exact timestamp and semantic identity',()=>{
 const m=manual('card',25,'2676');assert.equal(manualOverlap(m,card),true);assert.equal(manualOverlap(m,{...card,timestamp:'2026-12-25 10:00:01'}),false);assert.equal(manualOverlap(card,{...card,id:'other'}),false);
 assert.equal(manualOverlap(manual('transfer',24),transfer),true);
});
test('Graphite Finance: manual input rejects incorrect dates, zero payouts, negative amounts and invalid precision',()=>{
 for(const params of [{kind:'card',amount:'0'},{kind:'steam',amount:'5',quantity:'-100'},{kind:'card',amount:'1.234'},{kind:'transfer',timestamp:'2026-02-31T12:00:00'},{kind:'card',amount:'100',timestamp:'2026-12-27T12:00:00'}])assert.ok(createManualFinance({timestamp:'2026-12-25T10:00:00',...params},now).error);
});
test('Graphite Finance: result uses existing account payback; missing costs are not zero investments',()=>{
 const accounts=buildAccountRows([session(24,1200,'a'),session(25,600,'b')],'all',now,{a:{accountCost:0,games:{}},b:{accountCost:null,games:{}}});
 const payout=buildPayoutSummary([card]),result=investmentSummary(accounts,payout,true);
 assert.equal(result.known,1);assert.equal(result.cost,0);assert.equal(result.partial,true);assert.equal(result.net,2595.72);
 assert.equal(investmentSummary(accounts,payout,false).net,null);
 assert.equal(investmentSummary([],payout,true).net,null);
});
test('Graphite Finance: escaped text and IDs in visible HTML',()=>{
 const malicious={...steam,id:'<id>',description:'<img src=x onerror=alert(1)>',amountRaw:'<script>'};
 const book=buildFinanceLedger([session(24,12000)],[transfer,malicious]);const row=book.rows.at(-1);
 assert.match(walletMarkup(book),/10.?000/);
 const html=operationMarkup(row);assert.match(html,/&lt;img/);assert.doesNotMatch(html,/<img|<script/);assert.match(html,/&lt;id&gt;/);
 const accounts=buildAccountRows([session(24,12000,'<img>')],'all',now,{});
 assert.match(resultMarkup(accounts,buildPayoutSummary([card]),true),/&lt;img&gt;/);
});


test('Graphite Finance: later imported checkpoint does not invalidate earlier manual transfers and payouts',()=>{
 const rows=[manual('transfer',24),manual('card',25,'350'),steam];
 const book=buildFinanceLedger([session(24,12000),session(25,120)],rows);
 assert.equal(book.invalid.length,0);assert.equal(book.rows.find(r=>r.kind==='card').main,5400);assert.equal(book.main,10000);
 assert.equal(book.mainCalculated,false);assert.equal(graphiteBalance([], [transfer,card,steam]).balanceMinutes,10000);
});
test('Graphite Finance: shared Graphite Home balance includes valid manual movement, legacy balance remains factual',()=>{
 const rows=[transfer,manual('card',25,'350')];const sessions=[session(24,12000)];
 const home=graphiteBalance(sessions,rows),classic=buildFinanceSummary(sessions,rows);
 assert.equal(home.balanceRub,350);assert.equal(home.balanceNetRub,339.5);assert.equal(home.calculated,true);
 assert.equal(classic.balanceRub,700);assert.equal(classic.balanceMinutes,10800);
});
test('Graphite Finance: preview and confirmation use the same import deduplication including manual records and in-batch repeats',()=>{
 const manualRows=[manual('transfer',24),manual('card',25,'2676')];
 const result=classifyFinanceImportBatch([transfer,card,steam,{...steam,id:'another'}],manualRows);
 assert.deepEqual(result.duplicateFlags,[true,true,false,true]);assert.equal(result.manualCount,2);assert.equal(result.newCount,1);
});

test('Finance overview: only main account contributes to estimated payout',()=>{
 const book=buildFinanceLedger([session(24,12000),session(25,240)],[transfer]);
 const html=balanceDetails(book);
 for(const amount of ['630,00','70,00','700,00','21,00','679,00'])assert.ok(html.includes(amount),html);
 assert.match(walletMarkup(book),/остаток из RG/);
 assert.match(walletMarkup(buildFinanceLedger([], [transfer,manual('card',25,'350')])),/расчётный остаток/);
 for(const sessions of [[],[session(24,12000)]]){
  const empty=buildFinanceLedger(sessions,[]);
  assert.match(balanceDetails(empty),/нужен остаток/);
  assert.match(walletMarkup(empty),/Нет данных о счёте/);
 }
});
test('Finance journal: movements, sessions and review are separate',()=>{
 const book=buildFinanceLedger([session(24,12000)],[transfer,card,steam]);
 assert.equal(journalPage(book.rows,'all',0).total,3);
 assert.equal(journalPage(book.rows,'earned',0).total,1);
 assert.equal(journalPage(book.rows,'ambiguous',0).total,reconciliation(book).count);
 assert.doesNotMatch(payoutDetails(book,'steam'),/₽/);
 assert.doesNotMatch(payoutDetails(book,'card'),/\$/);
});
test('Finance review: snapshot detects discrepancy without changing payout',()=>{
 const sessions=[session(24,12000)];
 const before=buildFinanceLedger(sessions,[transfer]);
 const after=buildFinanceLedger(sessions,[transfer,manual('snapshot',25,'','100')]);
 assert.equal(reconciliation(after).mismatch,true);
 assert.equal(balanceDetails(after),balanceDetails(before));
});
