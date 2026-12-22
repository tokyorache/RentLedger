import test from 'node:test';
import assert from 'node:assert/strict';
import core from '../core.js';

function local(y, m, d, hh = 0, mm = 0) {
  return new Date(y, m - 1, d, hh, mm);
}

test('тариф: доход считается в одном месте с учётом комиссии 10%', () => {
  assert.equal(core.TARIFF_RUB_PER_HOUR, 3.5);
  assert.equal(core.TRANSFER_FEE, 0.10);
  assert.ok(Math.abs(core.incomeForMinutes(60) - 3.15) < 1e-9);
  assert.ok(Math.abs(core.incomeForMinutes(180) - 9.45) < 1e-9);
  assert.ok(Math.abs(core.incomeForMinutes(3) - 0.1575) < 1e-9);
  assert.equal(core.incomeForMinutes(0), 0);
});

test('нормализация аккаунта не зависит от регистра и пробелов', () => {
  assert.equal(core.accountKey('  Ivan  '), core.accountKey('ivan'));
  assert.equal(core.accountKey('Ivan   Petrov'), core.accountKey('ivan petrov'));
  assert.equal(core.normalizeAccount('  Ivan   Petrov  '), 'Ivan Petrov');
});

test('gameKey нормализует регистр и пробелы', () => {
  assert.equal(core.gameKey(' Dota  2 '), core.gameKey('dota 2'));
  assert.equal(core.normalizeGame('  Dota  2  '), 'Dota 2');
});

test('sessionKey нормализует регистр аккаунта и игры', () => {
  const a = { startedAt: '2026-12-01 10:00:00', duration: 15, account: 'Ivan', game: 'Dota 2' };
  const b = { ...a, duration: '15', account: ' ivan ', game: ' dota  2 ' };
  assert.equal(core.sessionKey(a), core.sessionKey(b));
});

test('financeKey нормализует текстовые поля', () => {
  const a = { timestamp: '2026-12-01 10:00:00', description: 'Заявка обработана.', balanceBeforeRaw: '-', quantityRaw: '-', balanceAfterRaw: '-', amountRaw: '100 руб.' };
  const b = { ...a, description: '  ЗАЯВКА ОБРАБОТАНА. ', amountRaw: ' 100  руб.' };
  assert.equal(core.financeKey(a), core.financeKey(b));
});

test('classifyBatch: первое вхождение нового ключа — новое, повторы и существующие — дубликаты', () => {
  const records = [{ k: 'a' }, { k: 'b' }, { k: 'a' }, { k: 'c' }, { k: 'c' }];
  const result = core.classifyBatch(records, x => x.k, ['c']);
  assert.deepEqual(result.duplicateFlags, [false, false, true, true, true]);
  assert.equal(result.newCount, 2);
  assert.equal(result.duplicateCount, 3);
});

test('classifyBatch: две одинаковые новые записи дают 1 новую и 1 дубликат', () => {
  const result = core.classifyBatch([{ k: 'x' }, { k: 'x' }], x => x.k, []);
  assert.deepEqual(result.duplicateFlags, [false, true]);
  assert.equal(result.newCount, 1);
  assert.equal(result.duplicateCount, 1);
});

test('classifyBatch не мутирует переданный Set существующих ключей', () => {
  const existing = new Set(['old']);
  core.classifyBatch([{ k: 'new' }], x => x.k, existing);
  assert.deepEqual([...existing], ['old']);
});

test('parseAmount понимает единицы, пробелы, запятую и прочерк', () => {
  assert.equal(core.parseAmount('41295 мин.'), 41295);
  assert.equal(core.parseAmount('2 676,50 руб.'), 2676.5);
  assert.equal(core.parseAmount('-'), null);
  assert.equal(core.parseAmount(''), null);
  assert.ok(Number.isNaN(core.parseAmount('не число')));
  assert.ok(Number.isNaN(core.parseAmount('12,34,56')));
});

test('parseDateTime проверяет реальные даты', () => {
  assert.ok(core.parseDateTime('2026-12-20 17:45:00') instanceof Date);
  assert.equal(core.parseDateTime('2026-02-30 10:00:00'), null);
  assert.equal(core.parseDateTime('2026-12-20 24:00:00'), null);
  assert.equal(core.parseDateTime('не дата'), null);
  assert.ok(core.parseDateTime('2026-12-20 7:05') instanceof Date);
});

test('период «текущий месяц»: с 1-го числа по конец сегодняшнего дня', () => {
  const now = local(2026, 12, 20, 17, 30);
  const p = core.getPeriodRange('month', now);
  assert.equal(p.start.getTime(), local(2026, 12, 1).getTime());
  assert.equal(p.end.getTime(), local(2026, 12, 21).getTime());
  assert.equal(p.previousStart.getTime(), local(2026, 11, 1).getTime());
  assert.equal(p.previousEnd.getTime(), local(2026, 11, 21).getTime());
  assert.equal(p.compare, true);

  assert.equal(core.isInPeriod('2026-12-01 00:00:00', p), true);
  assert.equal(core.isInPeriod('2026-12-20 23:59:59', p), true);
  assert.equal(core.isInPeriod('2026-12-21 00:00:00', p), false);
  assert.equal(core.isInPeriod('2026-11-30 23:59:59', p), false);
});

test('предыдущий месяц короче текущего: конец предыдущего окна ограничен его последним днём', () => {
  const p = core.getPeriodRange('month', local(2026, 3, 31));
  assert.equal(p.previousEnd.getTime(), local(2026, 3, 1).getTime());
  assert.equal(core.isInPreviousPeriod('2026-02-28 23:59:59', p), true);
  assert.equal(core.isInPreviousPeriod('2026-03-01 00:00:00', p), false);
});

test('период «30 дней» — скользящее окно, предыдущее окно сдвинуто на 30 дней', () => {
  const p = core.getPeriodRange('30d', local(2026, 12, 20));
  assert.equal(p.start.getTime(), local(2026, 11, 21).getTime());
  assert.equal(p.end.getTime(), local(2026, 12, 21).getTime());
  assert.equal(p.previousStart.getTime(), local(2026, 10, 22).getTime());
  assert.equal(p.previousEnd.getTime(), local(2026, 11, 21).getTime());
  assert.equal(core.isInPeriod('2026-11-21 00:00:00', p), true);
  assert.equal(core.isInPeriod('2026-11-20 23:59:59', p), false);
});

test('период «12 месяцев» — 12 календарных месяцев включая текущий, одинаково для всех разделов', () => {
  const now = local(2026, 12, 20);
  const p = core.getPeriodRange('year', now);
  assert.equal(p.start.getTime(), local(2026, 1, 1).getTime());
  assert.equal(p.end.getTime(), local(2026, 12, 21).getTime());
  assert.equal(p.previousStart.getTime(), local(2025, 1, 1).getTime());
  assert.equal(p.previousEnd.getTime(), local(2026, 1, 1).getTime());
  assert.equal(core.isInPeriod('2025-12-31 23:59:59', p), false);
  assert.equal(core.isInPeriod('2026-01-01 00:00:00', p), true);
  assert.equal(core.isInPeriod('2026-12-31 00:00:00', p), false);
  assert.equal(core.isInPreviousPeriod('2025-12-31 23:59:59', p), true);
});

test('период «всё время» не фильтрует валидные даты и отключает сравнение', () => {
  const p = core.getPeriodRange('all', local(2026, 12, 20));
  assert.equal(p.compare, false);
  assert.equal(core.isInPeriod('2020-01-01 00:00:00', p), true);
  assert.equal(core.isInPeriod('не дата', p), false);
  assert.equal(core.isInPreviousPeriod('2026-01-01 00:00:00', p), false);
});

test('buildMonthWindow строит непрерывный диапазон и не теряет ранние месяцы', () => {
  const keys = ['2025-11', '2026-01', '2026-12'];
  const window = core.buildMonthWindow(keys);
  assert.equal(window.length, 12);
  assert.equal(window[0], '2026-01');
  assert.equal(window[11], '2026-12');

  const sparse = core.buildMonthWindow(['2026-02', '2026-06', '2026-12']);
  assert.equal(sparse[0], '2026-02');
  assert.equal(sparse[sparse.length - 1], '2026-12');
  assert.equal(sparse.length, 11);
  assert.ok(sparse.includes('2026-03'));

  const capped = core.buildMonthWindow(['2025-01', '2026-12']);
  assert.equal(capped.length, 12);
  assert.equal(capped[0], '2026-01');

  assert.deepEqual(core.buildMonthWindow([]), []);
});

test('parseBulk: 4 строки на запись', () => {
  const text = ['2026-12-01 15:00:46', '3', 'demo_account', 'Battlefield 2042', '2026-12-01 18:38:33', '24', 'demo_account', 'Grand Theft Auto V'].join('\n');
  const { records, errors } = core.parseBulk(text);
  assert.equal(errors.length, 0);
  assert.equal(records.length, 2);
  assert.equal(records[0].startedAt, '2026-12-01 15:00:46');
  assert.equal(records[0].duration, 3);
  assert.equal(records[1].game, 'Grand Theft Auto V');
});

test('parseBulk: таблица с заголовком и разделителем ;', () => {
  const text = ['Дата и время;Аккаунт;Игра;Минуты', '2026-12-01 15:00:46;user;Dota 2;15', '2026-12-01 16:00:00;user;CS2;30'].join('\n');
  const { records, errors } = core.parseBulk(text);
  assert.equal(errors.length, 0);
  assert.equal(records.length, 2);
  assert.equal(records[1].duration, 30);
  assert.equal(records[1].startedAt, '2026-12-01 16:00:00');
});

test('parseBulk: скопированный «Подробный отчет» с преамбулой, заголовком и «Пользователем»', () => {
  const text = [
    'Отчет использования аккаунтов',
    'Подробный отчет',
    '* двойное время xx (yy) означает:',
    'xx - время вошедшее в отчет (играли в выбранный интервал)',
    'yy - общее время игровой сессии',
    'Дата\tВремя\tАккаунт\tИгра\tПользователь',
    '2026-12-22 15:57:36\t24\tdemo_account\tDead by Daylight\t',
    '2026-12-22 16:10:00\t20\tdemo_account\tBattlefield 2042\tdemo_user',
    'Всего: 2',
  ].join('\n');
  const { records, errors } = core.parseBulk(text);
  assert.equal(errors.length, 0);
  assert.equal(records.length, 2);
  assert.equal(records[0].duration, 24);
  assert.equal(records[1].duration, 20);
  assert.equal(records[1].game, 'Battlefield 2042');
  assert.equal(records[1].account, 'demo_account');
  assert.equal(records[1].sourceRow, 8);
});

test('parseBulk: 4-строчный формат с email и Epic-игрой', () => {
  const text = [
    '2026-01-26 14:09:28', '1', 'demo_account', 'LEGO Batman The Videogame',
    '2026-01-27 14:48:11', '33', 'demo@example.com', 'Grand Theft Auto V (Epic)',
    '2026-01-27 17:18:48', '67', 'demo@example.com', 'Grand Theft Auto V (Epic)'
  ].join('\n');
  const { records, errors, blocked } = core.parseBulk(text);
  assert.equal(blocked, false);
  assert.equal(errors.length, 0);
  assert.equal(records.length, 3);
  assert.equal(records[1].account, 'demo@example.com');
  assert.equal(records[2].duration, 67);
});

test('parseBulk: двойное время — неполный отчёт, импорт блокируется', () => {
  const text = [
    '2026-01-26 14:09:28', '1', 'demo_account', 'LEGO Batman The Videogame',
    '2026-01-27 14:48:11', '33 (180)', 'demo@example.com', 'Grand Theft Auto V (Epic)',
    '2026-01-27 17:18:48', '67', 'demo@example.com', 'Grand Theft Auto V (Epic)'
  ].join('\n');
  const result = core.parseBulk(text);
  assert.equal(result.blocked, true);
  assert.ok(result.errors.some(error => /двойным временем/i.test(error)));
  assert.ok(result.errors.some(error => /включает сессии целиком/i.test(error)));
  assert.equal(result.records.length, 2);
});

test('parseBulk: отчёт об ошибках с номером строки, а не общий сбой', () => {
  const text = ['2026-02-30 15:00:46', '3', 'user', 'Game', '2026-12-01 18:38:33', '-2', 'user', 'Game'].join('\n');
  const { records, errors } = core.parseBulk(text);
  assert.equal(records.length, 0);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /не существуют/);
  assert.match(errors[1], /положительным/);
});

test('parseFinance: строка RG с разделителями | и заголовок', () => {
  const text = [
    'Дата и время | Операция | Баланс до | Количество | Баланс после | Сумма',
    '2026-05-14 11:37:19 | Заявка обработана. | - | 41295 мин. | - | 2676 руб.',
    '2026-05-15 09:00:00 | Пополнение Steam | 12 500 мин. | 2 000 мин. | 10 500 мин. | 2 400 руб.'
  ].join('\n');
  const { records, errors } = core.parseFinance(text);
  assert.equal(errors.length, 0);
  assert.equal(records.length, 2);
  assert.equal(records[0].amount, 2676);
  assert.equal(records[0].balanceAfter, null);
  assert.equal(records[1].quantity, 2000);
  assert.equal(records[1].balanceAfter, 10500);
});

test('parseFinance: Markdown-разделитель пропускается, неверная дата попадает в ошибки', () => {
  const text = ['| Дата и время | Описание операции | Баланс до | Количество | Баланс после | Сумма |', '| --- | --- | --- | --- | --- | --- |', '| 2026-05-14 11:37:19 | Заявка обработана. | - | 100 | - | 50 руб. |', '| 2026-02-30 11:37:19 | X | - | 100 | - | 50 руб. |'].join('\n');
  const { records, errors } = core.parseFinance(text);
  assert.equal(records.length, 1);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /дата или время не существуют/);
});

function validBackup() {
  return {
    format: 'rg-analytics-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    sessions: [{ id: 's1', startedAt: '2026-12-01 15:00:46', duration: 3, account: 'user', game: 'Dota 2' }],
    finance: [{ id: 'f1', timestamp: '2026-05-14 11:37:19', description: 'Заявка обработана.', balanceBeforeRaw: '-', quantityRaw: '-', balanceAfterRaw: '-', amountRaw: '2676 руб.', balanceBefore: null, quantity: null, balanceAfter: null, amount: 2676 }],
    importLog: [{ id: 'i1', type: 'Использование', importedAt: new Date().toISOString(), total: 1, added: 1, duplicates: 0, errors: 0 }]
  };
}

test('validateBackup принимает корректный файл', () => {
  const result = core.validateBackup(validBackup());
  assert.equal(result.ok, true);
  assert.equal(result.value.sessions.length, 1);
  assert.equal(result.value.finance.length, 1);
});

test('validateBackup отклоняет финансовую запись без сырых полей, не роняясь', () => {
  const data = validBackup();
  data.finance[0] = { id: 'f1', timestamp: '2026-05-14 11:37:19', description: 'x' };
  const result = core.validateBackup(data);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(e => /balanceBeforeRaw/.test(e)));
});

test('validateBackup отклоняет HTML в числовом поле журнала импорта', () => {
  const data = validBackup();
  data.importLog[0].total = '<img src=x onerror=alert(1)>';
  const result = core.validateBackup(data);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(e => /Журнал изменений/.test(e)));
});

test('validateBackup отклоняет неверную длительность и отсутствие id', () => {
  const a = validBackup();
  a.sessions[0].duration = 0;
  assert.equal(core.validateBackup(a).ok, false);
  const b = validBackup();
  delete b.sessions[0].id;
  assert.equal(core.validateBackup(b).ok, false);
});

test('validateBackup отклоняет файл другого формата', () => {
  const data = validBackup();
  data.format = 'something-else';
  assert.equal(core.validateBackup(data).ok, false);
});

test('formatDateTime не показывает сырой ISO в интерфейсе', () => {
  const formatted = core.formatDateTime('2026-12-19 18:59:33');
  assert.match(formatted, /^19\.12\.2026[, ]/);
  assert.equal(core.formatDateTime('не дата'), 'не дата');
});

test('BIZ-01: ключи не зависят от допустимого форматирования даты и суммы', () => {
  const s1={startedAt:'2026-12-01 07:00:00',duration:30,account:'A',game:'G'};
  const s2={...s1,startedAt:'2026-12-01 7:00:00'};
  assert.equal(core.sessionKey(s1), core.sessionKey(s2));
  const f1={timestamp:'2026-12-01 10:00:00',description:'Заявка обработана.',balanceBeforeRaw:'-',quantityRaw:'-',balanceAfterRaw:'-',amountRaw:'100 руб.'};
  const f2={...f1,amountRaw:'100,00 руб.'};
  assert.equal(core.financeKey(f1), core.financeKey(f2));
});

test('BIZ-02: неправдоподобно большая длительность отклоняется', () => {
  const s={startedAt:'2026-12-01 07:00:00',duration:core.MAX_SESSION_MINUTES+1,account:'A',game:'G',id:'x'};
  assert.equal(core.sessionRecordError(s).includes('30 суток'), true);
  assert.equal(core.sessionRecordError({...s,duration:core.MAX_SESSION_MINUTES}), null);
  const parsed=core.parseBulk(['2026-12-01 07:00:00',String(core.MAX_SESSION_MINUTES+1),'A','G'].join('\n'));
  assert.ok(parsed.errors.some(e=>/30 суток/.test(e)));
});

test('BK-01: неизвестная или отсутствующая версия backup отклоняется', () => {
  const b=validBackup();
  assert.equal(core.validateBackup({...b,version:999}).ok,false);
  const noVersion={...b}; delete noVersion.version;
  assert.equal(core.validateBackup(noVersion).ok,false);
});

test('D-02: повторяющиеся id в backup отклоняются', () => {
  const b=validBackup();
  b.sessions=[b.sessions[0],{...b.sessions[0]}];
  const result=core.validateBackup(b);
  assert.equal(result.ok,false);
  assert.ok(result.errors.some(e=>/повторяется id/.test(e)));
});


test('журнал изменений: старые записи получают action=import, удаление сохраняет действие', () => {
 const base = { importedAt: new Date().toISOString(), total: 1, added: 1, duplicates: 0, errors: 0 };
 const old = core.validateImportLog([{ ...base, id: 'i1', type: 'Сессия' }]);
 assert.equal(old.ok, true);
 assert.equal(old.value[0].action, 'import');
 const del = core.validateImportLog([{ ...base, id: 'i2', type: 'Сессия', action: 'delete', total: 2, added: 0 }]);
 assert.equal(del.ok, true);
 assert.equal(del.value[0].action, 'delete');
 const bad = core.validateImportLog([{ ...base, id: 'i3', type: 'Сессия', action: 'drop' }]);
 assert.equal(bad.ok, false);
});

test('parseFinance: дата RG в формате ДД.ММ.ГГГГ ЧЧ:ММ и сумма в долларах в описании', () => {
 const line = '21.03.2026 18:56\tЗаявка на вывод денег. Пополнение аккаунта: test (5 $)\t17355.7 мин.\t6982 мин.\t10373.7 мин.\t-';
 const { records, errors } = core.parseFinance(line);
 assert.equal(errors.length, 0);
 assert.equal(records.length, 1);
 assert.equal(records[0].timestamp, '2026-03-21 18:56:00');
 assert.equal(records[0].sourceTimestamp, '21.03.2026 18:56');
 assert.equal(records[0].amount, null);
 assert.match(records[0].description, /Пополнение аккаунта/);
});

test('accountTopupUsd: сумма пополнения аккаунта извлекается из описания в долларах', () => {
 assert.equal(core.accountTopupUsd('Заявка на вывод денег. Пополнение аккаунта: test (5 $)'), 5);
 assert.equal(core.accountTopupUsd('Пополнение аккаунта: a ($2,5), b (3 $)'), 5.5);
 assert.equal(core.accountTopupUsd('Заявка обработана.'), null);
 assert.equal(core.accountTopupUsd('Пополнение аккаунта: test'), null);
});
