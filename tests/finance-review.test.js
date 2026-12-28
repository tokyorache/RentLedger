import test from 'node:test';
import assert from 'node:assert/strict';
import core from '../core.js';
import {buildFinanceSummary} from '../selectors.js';
import {buildFinanceLedger,createManualFinance,sessionMutationIssue,financePeriod,graphiteBalance,investmentSummary} from '../views/finance-model.js';
import {resultMarkup,operationMarkup} from '../views/graphite-finance.js';
import {buildDashboardModel} from '../views/dashboard-model.js';
import {buildAccountRows,expandAccount} from '../views/accounts.js';
import {editOneAccountCost} from '../views/graphite-accounts.js';
import {state} from '../store.js?v=13';
import {analyzeImportSource,buildImportReview} from '../views/import-model.js';
import {planBackup} from '../views/backup-model.js';

const now=new Date(2026,11,26), at=d=>'2026-12-'+d+' 10:00:00';
const s=(d,duration=1200,game='One')=>({id:'s'+d,account:'Alpha',game,duration,startedAt:at(d)});
const manual=(kind,d,amount='',quantity='')=>createManualFinance({id:'gf-manual-'+d,kind,timestamp:at(d),amount,quantity},now).row;
const rg=(d,body)=>({id:'rg-'+d,...core.parseFinance(at(d)+' | '+body).records[0]});
const card=(d,n)=>rg(d,'Заявка обработана. | - | 10800 мин. | - | '+n+' руб.');
const credit=rg(20,'Перенос времени. | 0 мин. | 10800 мин. | 10800 мин. | -');
const v1=(finance,sessions=[])=>({format:'rg-analytics-backup',version:1,sessions,finance});
const preview=(line,sessions,finance)=>buildImportReview(analyzeImportSource(line),{sessions,finance});

test('CR-03 Backfill cannot silently double a posted manual transfer',()=>{
 const sessions=[s(18)],finance=[manual('transfer',20)];
 assert.equal(buildFinanceLedger(sessions,finance).rows.at(-1).creditMinutes,1080);
 assert.ok(sessionMutationIssue(sessions,[...sessions,s(17)],finance));
 const p=preview(at(17)+';1200;Alpha;One',sessions,finance);
 assert.equal(p.canApply,false);
 assert.match(p.globalErrors.join(' '),/перевод|перенос/i);
 assert.ok(planBackup(v1(finance,sessions),v1([],[s(17)])).error);
 assert.ok(planBackup(v1([],[s(17)]),v1(finance,sessions)).error);
 assert.equal(preview(at(21)+';1200;Alpha;One',sessions,finance).canApply,true);
});

test('CR-04 Disputed manual withdrawals stay visible outside confirmed totals',()=>{
 const finance=[credit,card(21,100),manual('card',22,'2676')];
 const book=buildFinanceLedger([],finance);
 assert.equal(book.invalid.length,1);
 for(const p of [financePeriod(book,finance,'all').payouts,buildDashboardModel([],finance,'all').payouts,buildFinanceSummary([],finance)]){
   assert.deepEqual([p.withdrawnRub,p.withdrawnNetRub,p.withdrawnFeeRub,p.withdrawnCardCount,p.lastWithdrawalAt],[100,97,3,1,at(21)]);
 }
 assert.match(operationMarkup(book.rows.at(-1)),/не учтено|не включено/i);
 const other=[manual('steam',21,'7','600')];
 assert.equal(buildDashboardModel([s(18,30)],other,'all').payouts.withdrawnSteamUsd,0);
 assert.equal(buildDashboardModel([s(18)],other,'all').payouts.withdrawnSteamUsd,7);
});

test('CR-05 Merge requires reconciliation of manual and RG matches in either order',()=>{
 const a=v1([credit,manual('card',21,'700')]),b=v1([credit,card(21,700)]);
 for(const [x,y] of [[a,b],[b,a]]) assert.match(planBackup(x,y).error,/совпад|свер|похож/i);
 assert.equal(planBackup(a,b,'replace').error,'');
 const separate=planBackup(a,v1([credit,card(22,700)]));
 assert.equal(separate.error,'');
 assert.equal(separate.next.finance.length,3);
 assert.equal(a.finance.length,2);
});

test('CR-10 Transfer of all minutes without amount invalidates prior money balance',()=>{
 const line='Перенос времени. | - | - | - | -';
 const unknown=rg(22,line),book=buildFinanceLedger([s(21)],[credit,unknown]);
 assert.deepEqual([book.minutes,book.main,book.mainAt,book.rows.at(-1).creditMinutes],[0,null,null,null]);
 assert.ok(book.issues.some(x=>x.id===unknown.id));
 assert.equal(graphiteBalance([s(21)],[credit,unknown]).balanceRub,null);
 const p=preview(at(22)+' | '+line,[s(21)],[credit]);
 assert.equal(p.projected.mainRub,null);
 assert.ok(p.warnings.length);
});

test('CR-11 Unknown Steam source invalidates both wallets until a new checkpoint',()=>{
 const steam=rg(21,'Пополнение Steam | - | 800 мин. | - | 5 $'), f=[credit,steam];
 const b=buildFinanceLedger([],f);
 assert.deepEqual([b.minutes,b.main,b.mainAt,b.actualMinutes],[null,null,null,10800]);
 assert.equal(graphiteBalance([],f).balanceRub,null);
 assert.equal(buildDashboardModel([],f,'all').balance.balanceAt,null);
 assert.equal(buildFinanceSummary([],f).balanceMinutes,null);
 assert.equal(buildFinanceLedger([],[...f,manual('card',22,'650')]).invalid.length,1);
 const restored=[...f,rg(23,'Остаток | - | - | 10800 мин. | -'),manual('card',24,'650')];
 assert.equal(buildFinanceLedger([],restored).invalid.length,0);
});

test('CR-16 Account and game costs without sessions are accounted for and editable',()=>{
 const costs={alpha:{accountCost:1000,games:{}},beta:{accountCost:2000,games:{}},gamma:{accountCost:null,games:{other:300}}};
 const rows=buildAccountRows([s(18)],'all',now,costs);
 const r=investmentSummary(rows,{withdrawnNetRub:100},true);
 assert.deepEqual([r.total,r.known,r.cost,r.earned,r.net],[3,3,3300,70,-3200]);
 assert.equal(rows.find(x=>x.name==='beta').count,0);
 const old=state.accountCosts;
 try {
   state.accountCosts=costs;
   assert.equal(expandAccount('Beta','costs'),'beta');
 } finally {state.accountCosts=old;}
 assert.equal(editOneAccountCost(costs,'beta',null,'2500').value.beta.accountCost,2500);
});

test('CR-21 The percentage card itself discloses partial investment coverage',()=>{
 const rows=buildAccountRows([s(18),s(19,1200,'Two')],'all',now,{alpha:{games:{one:100}}});
 const p={withdrawnNetRub:0,withdrawnSteamUsd:0};
 assert.equal(investmentSummary(rows,p,true).percent,70);
 const first=resultMarkup(rows,p,true).split('</section>')[0];
 assert.match(first,/частич|неполн/i);
 assert.match(first,/1 из 2 игр/i);
});

test('RG time note is metadata, but damaged data and malformed notes block import',()=>{
 const text=['Дата;Минуты;Аккаунт;Игра',at(18)+';1200;Alpha;One','* время в отчете UTC+4'].join('\n');
 assert.equal(preview(text,[],[]).canApply,true);
 for(const bad of ['неверно;;Beta;Other','* время в отчете UTC+4;30;Beta;Other','* время в отчете UTC+40','повреждено']){
   const p=preview(text+'\n'+bad,[],[]);
   assert.equal(p.canApply,false);
   assert.deepEqual(p.bad.map(x=>x.no),[4]);
 }
});

test('RG time note also works before unheaded rows and on the edge of a four-line report',()=>{
 const note='* время в отчете UTC+4';
 const block=[at(18),'1200','Alpha','One'].join('\n');
 for(const text of [note+'\n'+at(18)+';1200;Alpha;One',note+'\n'+block,block+'\n'+note]){
   const p=preview(text,[],[]);
   assert.equal(p.canApply,true,text);
   assert.equal(p.valid[0].record.startedAt,at(18));
 }
});

test('CR-03 Pinned transfer survives a round trip, inconsistent minutes are flagged, not credited again',()=>{
 const transfer={...manual('transfer',20),quantity:1200,quantityRaw:'1200 мин.'};
 const source=core.validateBackup(JSON.parse(JSON.stringify(v1([transfer],[s(18)])))).value;
 const posted=buildFinanceLedger(source.sessions,source.finance);
 assert.equal(posted.main,1080);
 const trial=buildFinanceLedger([...source.sessions,s(17)],source.finance);
 assert.equal(trial.invalid[0].id,transfer.id);
 assert.equal(trial.main,null);
 assert.equal(trial.rows.at(-1).quantity,1200);
 assert.equal(source.finance[0].quantityRaw,'1200 мин.');
});

test('CR-04 Full v1 restore retains a disputed payout for reconciliation with a warning',()=>{
 const source=v1([credit,card(21,100),manual('card',22,'2676')]);
 const plan=planBackup(v1([]),source,'replace');
 assert.equal(plan.error,'');
 assert.match(plan.warning,/сверк/i);
 assert.equal(plan.next.finance.length,3);
 assert.equal(plan.next.finance.at(-1).amount,2676);
 assert.equal(buildFinanceSummary([],plan.next.finance).withdrawnNetRub,97);
 assert.ok(planBackup(v1([]),v1([manual('transfer',20)]),'replace').error);
});

test('CR-05 Shared IDs cannot mask a new overlapping RG/manual pair during merge',()=>{
 const m=manual('card',21,'700'),r=card(21,700);
 const both=v1([credit,m,r]);
 for(const old of [v1([credit,m]),v1([credit,r]),v1([])]){
   assert.match(planBackup(old,both).error,/совпад|свер|похож/i);
 }
 assert.equal(planBackup(both,both).total,0);
 assert.equal(planBackup(both,both).error,'');
});

test('RG metadata does not hide damaged rows before the session header',()=>{
 const text=['* время в отчете UTC+4','Дата;Минуты;Аккаунт;Игра',at(18)+';1200;Alpha;One'].join('\n');
 assert.equal(preview(text,[],[]).canApply,true);
 for(const bad of ['неверно;;Beta;Other','* время в отчете UTC+4 повреждено','повреждено']){
   const p=preview(bad+'\n'+text,[],[]);
   assert.equal(p.canApply,false);
   assert.deepEqual(p.bad.map(x=>x.no),[1]);
 }
});
