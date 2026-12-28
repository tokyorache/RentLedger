import test from 'node:test';
import assert from 'node:assert/strict';
import core from '../core.js';
import {analyzeImportSource, buildImportReview} from '../views/import-model.js';
import {classifyFinanceOperation, buildPayoutSummary, cardPayout} from '../selectors.js';

const date = '2026-05-14 11:37:19';
const card = 'Заявка обработана.';
const review = (text, hint) => buildImportReview(analyzeImportSource(text, hint));
const backup = row => core.validateBackup({
  format: 'rg-analytics-backup', version: 1, sessions: [], finance: [{id:'f', ...row}]
});

test('CR-01 Разряды не сдвигают финансовые колонки', () => {
  for (const space of [' ', '\u00a0', '\u202f']) {
    const line = date+' '+card+' - 41'+space+'295 мин. - 2'+space+'676 руб.';
    const batch = review(line, 'finance');
    assert.equal(batch.canApply, true);
    const r = batch.valid[0].record;
    assert.deepEqual([r.description,r.balanceBefore,r.quantity,r.balanceAfter,r.amount], [card,null,41295,null,2676]);
    assert.equal(r.amountRaw, '2'+space+'676 руб.');
  }
  for (const tail of ['1 234 567 8 9', '- 41 29 мин. - 2 67 руб.', '| - | 1 мин. | - | 2 67 руб.']) {
    const batch = review(date+' '+card+' '+tail, 'finance');
    assert.equal(batch.canApply, false, tail);
    assert.equal(batch.bad.length, 1);
  }
});

test('CR-02 Неполная строка CSV требует исправления или явного пропуска', () => {
  const csv = ['Подробный отчет','Дата;Минуты;Аккаунт;Игра',date+';30;Alpha;Game',
    'неверно;;Beta;Other','Всего: 2'].join('\n');
  const source = analyzeImportSource(csv);
  const batch = buildImportReview(source);
  assert.deepEqual([batch.valid.length,batch.bad.length,batch.canApply], [1,1,false]);
  assert.equal(batch.bad[0].no, 4);
  assert.equal(buildImportReview(source,{omitted:new Set([3])}).canApply, true);
  assert.match(core.parseBulk(csv).errors[0], /Строка 4/);
});

test('CR-13 Разделители в кавычках не меняют формат финансовой строки', () => {
  for (const sep of [',',';','\t','|']) {
    const line = [date,'"Текст | с ; и , и\tзнаком ""А"""','-','1 мин.','-','"2 676,50 ₽"'].join(sep);
    const parsed = core.parseFinance(line);
    assert.deepEqual(parsed.errors, [], sep);
    assert.equal(parsed.records[0].description, 'Текст | с ; и , и\tзнаком "А"');
    assert.equal(parsed.records[0].amount, 2676.5);
    assert.equal(review(line).canApply, true);
  }
});

test('CR-14 Две исходные метки на границе DST сохраняются отдельно', () => {
  const old = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';
    const times = ['2026-03-08 02:30:00','2026-03-08 03:30:00'];
    const csv = times.map(t => t+';30;Alpha;Game').join('\n');
    const rows = core.parseBulk(csv).records;
    assert.deepEqual(rows.map(r=>r.startedAt), times);
    assert.notEqual(core.sessionKey(rows[0]), core.sessionKey(rows[1]));
    assert.equal(review(csv).valid.length, 2);
    assert.equal(buildImportReview(analyzeImportSource(csv),{sessions:rows}).duplicates.length, 2);
    const finance = times.map(t=>t+' | '+card+' | - | - | - | 10 ₽').join('\n');
    assert.equal(review(finance).valid.length, 2);
    assert.match(core.formatDateTime(times[0]), /02:30/);
    const keys = rows.map(core.sessionKey);
    process.env.TZ = 'UTC';
    assert.deepEqual(rows.map(core.sessionKey), keys);
  } finally {
    if (old === undefined) delete process.env.TZ;
    else process.env.TZ = old;
  }
});

test('CR-19 JSON v1 отличает противоречие от отсутствующего числа', () => {
  const row = {timestamp:date,description:card,balanceBeforeRaw:'-',quantityRaw:'-',balanceAfterRaw:'-',amountRaw:'-'};
  for (const field of ['amount','balanceBefore','quantity','balanceAfter']) {
    const result = backup({...row,[field]:2676});
    assert.equal(result.ok, false, field);
    assert.match(result.errors[0], new RegExp(field+'Raw'));
  }
  assert.equal(backup({...row,amountRaw:'ошибка',amount:2676}).ok, false);
  assert.equal(backup({...row,amountRaw:'2 676 руб.'}).value.finance[0].amount, 2676);
  assert.equal(backup({...row,amountRaw:'0 ₽',amount:0}).ok, true);
  assert.equal(backup(row).value.finance[0].amount, null);
});

test('CR-20 Половина копейки округляется вверх до расчёта комиссии по заявке', () => {
  const row = core.parseFinance(date+' | '+card+' | - | - | - | 1,005 ₽').records[0];
  const totals = rows => {
    const s = buildPayoutSummary(rows);
    return [s.withdrawnRub,s.withdrawnFeeRub,s.withdrawnNetRub];
  };
  assert.deepEqual(totals([row]), [1.01,0.03,0.98]);
  assert.deepEqual(cardPayout(1.005), {feeKop:3,netKop:98});
  assert.deepEqual(cardPayout(1.0049), {feeKop:3,netKop:97});
  assert.equal(classifyFinanceOperation(row).amount, 1.01);
  assert.equal(row.amountRaw, '1,005 ₽');
  assert.deepEqual(totals([backup(row).value.finance[0],row]), [2.02,0.06,1.96]);
});

test('CR-23 Литеральные кавычки в pipe не превращают описание в выплату', () => {
  const description = 'Заявка "обработана."';
  const line = date+' | '+description+' | - | - | - | 10 ₽';
  const r = core.parseFinance(line).records[0];
  assert.equal(r.description, description);
  assert.notEqual(classifyFinanceOperation(r).kind, 'card');
  assert.equal(core.parseFinance(line.replace(description,'"Незакрытая')).errors.length, 1);
  assert.equal(core.parseFinance(line.replace(description,'"Текст"хвост')).errors.length, 1);
});

test('CR-13 Заголовок с разделителем сразу после даты не считается операцией', () => {
  for (const sep of [',',';','\t','|']) {
    const header = ['Дата','Описание','До','Количество','После','Сумма'].join(sep);
    const row = [date,card,'-','-','-','10 ₽'].join(sep);
    assert.equal(review(header+'\n'+row).canApply, true, sep);
  }
});

test('CR-01 Неверная группа разрядов не заменяет отсутствующий баланс', () => {
  const batch = review(date+' '+card+' - 41 295 мин. 2 67 руб.', 'finance');
  assert.equal(batch.canApply, false);
  assert.equal(batch.bad.length, 1);
  const full = date+' Перенос времени. 1 234 мин. 10 мин. 1 244 мин. -';
  assert.equal(review(full).valid[0].record.balanceAfter, 1244);
});

test('CR-14 Один отчёт и JSON v1 сохраняют метки даже при пропуске календарной даты устройством', async () => {
  const {planBackup} = await import('../views/backup-model.js');
  const {backupPayload} = await import('../views/backup-storage.js');
  const old = process.env.TZ;
  try {
    const labels = ['2011-12-30 12:00:00','2026-03-08 02:30:00','2026-03-08 03:30:00',
      '2026-03-29 02:30:00','2026-03-29 03:30:00','2026-11-01 01:30:00'];
    const csv = labels.map(t=>t+';60;A;G').join('\n');
    const operations = labels.map(t=>t+' | '+card+' | - | - | - | 10 ₽').join('\n');
    const empty = {format:'rg-analytics-backup',version:1,sessions:[],finance:[]};
    let wire;
    for (const zone of ['Europe/Astrakhan','America/New_York','Europe/Berlin','UTC','Pacific/Apia']) {
      process.env.TZ = zone;
      const sessions = review(csv).valid.map((u,i)=>({...u.record,id:'s'+i}));
      const finance = review(operations).valid.map((u,i)=>({...u.record,id:'f'+i}));
      assert.deepEqual(sessions.map(s=>s.sourceStartedAt), labels, zone);
      assert.deepEqual(finance.map(f=>f.sourceTimestamp), labels, zone);
      wire ??= JSON.stringify(backupPayload({sessions,finance,importLog:[],accountCosts:{}}));
      const restored = planBackup(empty,JSON.parse(wire),'replace');
      assert.equal(restored.error, '', zone);
      assert.deepEqual(restored.next.sessions, sessions);
      assert.deepEqual(restored.next.finance, finance);
      for (const text of [csv,operations]) {
        const batch = buildImportReview(analyzeImportSource(text),restored.next);
        assert.deepEqual([batch.valid.length,batch.duplicates.length,batch.bad.length],[0,labels.length,0],zone);
      }
    }
  } finally {
    if (old === undefined) delete process.env.TZ;
    else process.env.TZ = old;
  }
});

test('CR-01 Без единиц и границ колонок неоднозначные разряды требуют уточнения', () => {
  for (const tail of ['10 000 20 000','- 41 295 -']) {
    assert.equal(review(date+' '+card+' '+tail,'finance').canApply, false);
  }
  assert.equal(review(date+' | '+card+' | - | 41 | 295 | -').canApply, true);
});
