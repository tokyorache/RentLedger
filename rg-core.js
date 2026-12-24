/*
 * RG Analytics / Rentledger — чистая доменная логика.
 * Не обращается к DOM и хранилищу: модуль используют и приложение, и тесты.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RGCore = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // duration — минуты, списанные у арендатора: тариф уже учтён в их количестве
  // (60 минут за базовый час, 180 при 21 ₽/час). 3,5 ₽/час — доля владельца.
  // Комиссия 10% при переносе возвращается при выводе на карту, поэтому
  // в «Начислено» показываем полную долю владельца.
  const TARIFF_RUB_PER_HOUR = 3.5;
  const MINUTES_PER_HOUR = 60;
  const RUB_PER_MINUTE = TARIFF_RUB_PER_HOUR / MINUTES_PER_HOUR;
  const MAX_SESSION_MINUTES = 60 * 24 * 30;

  function incomeForMinutes(minutes) {
    return (Number(minutes) || 0) * RUB_PER_MINUTE;
  }

  function normalizeText(value) {
    return String(value ?? '').trim().replace(/\s+/g, ' ');
  }

  function normalizeAccount(value) {
    return normalizeText(value);
  }

  function accountKey(value) {
    return normalizeAccount(value).toLocaleLowerCase('ru-RU');
  }

  function normalizeGame(value) {
    return normalizeText(value);
  }

  function gameKey(value) {
    return normalizeGame(value).toLocaleLowerCase('ru-RU');
  }

  function textKey(value) {
    return normalizeText(value).toLocaleLowerCase('ru-RU');
  }

  function timestampKey(value) {
    const d = parseDateTime(value);
    return d ? String(d.getTime()) : String(value ?? '');
  }

  function valueUnit(raw) {
    const text = String(raw ?? '').replace(/\s/g, '').toLowerCase();
    if (!text || text === '-') return '';
    if (text.includes('$') || text.includes('usd') || text.includes('долл')) return 'USD';
    if (text.includes('₽') || text.includes('руб') || text.includes('rub')) return 'RUB';
    if (text.includes('мин')) return 'MIN';
    return '';
  }

  function valueKey(numeric, raw) {
    let n = numeric;
    if (n === null || n === undefined || n === '') n = parseAmount(raw);
    if (n === null || n === undefined || n === '') return '';
    const value = Number.isFinite(Number(n)) ? String(Number(n)) : String(n);
    const unit = valueUnit(raw);
    return unit ? value + ' ' + unit : value;
  }

  function sessionKey(item) {
    return JSON.stringify([
      timestampKey(item.startedAt), Number(item.duration) || 0, accountKey(item.account), gameKey(item.game)
    ]);
  }

  function financeKey(item) {
    return JSON.stringify([
      timestampKey(item.timestamp),
      textKey(item.description),
      valueKey(item.balanceBefore, item.balanceBeforeRaw),
      valueKey(item.quantity, item.quantityRaw),
      valueKey(item.balanceAfter, item.balanceAfterRaw),
      valueKey(item.amount, item.amountRaw)
    ]);
  }

  function parseAmount(raw) {
    const value = String(raw || '').trim().replace(/\s/g, '').replace(',', '.');
    if (!value || value === '-') return null;
    const match = value.match(/^(-?\d+(?:\.\d+)?)(?:мин\.?|руб\.?|₽|\$)?$/i);
    if (!match) return NaN;
    return Number(match[1]);
  }

  function accountTopupUsd(description) {
    const text = String(description || '');
    if (!/пополнение аккаунта/i.test(text)) return null;
    const amounts = [...text.matchAll(/(?:\$\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*\$)/g)]
      .map(m => Number(String(m[1] || m[2]).replace(',', '.'))).filter(Number.isFinite);
    if (!amounts.length) return null;
    return amounts.reduce((sum, n) => sum + n, 0);
  }

  function parseDelimitedLine(line, delimiter) {
    const cells = [];
    let value = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') { value += '"'; i++; }
        else quoted = !quoted;
      } else if (ch === delimiter && !quoted) { cells.push(value.trim()); value = ''; }
      else value += ch;
    }
    cells.push(value.trim());
    return cells;
  }

  function parseFinance(input) {
    const records = [], errors = [];
    if (String(input ?? '').includes('\uFFFD')) return { records, errors: ['Текст содержит символ U+FFFD: файл, вероятно, не в UTF-8. Сохраните его в UTF-8 и повторите импорт.'] };
    const lines = String(input ?? '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
    if (!lines.length) return { records, errors: ['Поле пустое. Вставьте финансовую историю RG.'] };
    const field = String.raw`(?:-|[-+]?\d+(?:[.,]\d+)?\s*(?:мин\.?|руб\.?|₽|\$)?)`;
    const financeDate = String.raw`(?:\d{4}-\d{2}-\d{2}|\d{2}\.\d{2}\.\d{4})\s+\d{1,2}:\d{2}(?::\d{2})?`;
    const spacedRow = new RegExp(String.raw`^(${financeDate})\s+(.+?)\s+(${field})\s+(${field})\s+(${field})\s+(${field})$`, 'i');
    const headerLike = line => /^(?:дата|время|date|timestamp)(?=\s|$)/i.test(String(line).trim());
    lines.forEach((line, index) => {
      if (/^\|?\s*:?-{2,}/.test(line)) return;
      const delimiter = line.includes('|') ? '|' : line.includes('\t') ? '\t' : line.includes(';') ? ';' : (parseDelimitedLine(line, ',').length === 6 ? ',' : null);
      let cells = delimiter ? parseDelimitedLine(line, delimiter) : [line];
      if (cells[0] === '') cells.shift();
      if (cells[cells.length - 1] === '') cells.pop();
      if (cells.length === 1) {
        if (headerLike(line)) return;
        const m = line.match(spacedRow);
        if (m) cells = [m[1], m[2], m[3], m[4], m[5], m[6]];
      }
      if (cells.length !== 6) {
        if (headerLike(line)) return;
        errors.push(`Строка ${index + 1}: не удалось выделить 6 колонок. Проверьте формат строки RG.`);
        return;
      }
      const [timestamp, description, balanceBeforeRaw, quantityRaw, balanceAfterRaw, amountRaw] = cells;
      if ((/дата|время|date|timestamp/i.test(timestamp)) && /операц|описан|operation|description/i.test(description)) return;
      let match = timestamp.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
      let yy, mm, dd, hh, mi, ss;
      if (match) [, yy, mm, dd, hh, mi, ss] = match;
      else {
        match = timestamp.match(/^(\d{2})\.(\d{2})\.(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
        if (!match) { errors.push(`Строка ${index + 1}: неверная дата и время («${timestamp}»).`); return; }
        [, dd, mm, yy, hh, mi, ss] = match;
      }
      if (ss === undefined) ss = '00';
      const date = new Date(Number(yy), Number(mm) - 1, Number(dd), Number(hh), Number(mi), Number(ss));
      if (date.getFullYear() !== Number(yy) || date.getMonth() !== Number(mm) - 1 || date.getDate() !== Number(dd) || Number(hh) > 23 || Number(mi) > 59 || Number(ss) > 59) {
        errors.push(`Строка ${index + 1}: дата или время не существуют.`);
        return;
      }
      const checkFields = [[balanceBeforeRaw, 'баланс до'], [quantityRaw, 'количество'], [balanceAfterRaw, 'баланс после'], [amountRaw, 'сумма']];
      let bad = false;
      for (const [raw, label] of checkFields) {
        const n = parseAmount(raw);
        if (n !== null && !Number.isFinite(n)) {
          errors.push(`Строка ${index + 1}: не удалось распознать поле «${label}» («${raw}»).`);
          bad = true;
        }
      }
      if (!description) { errors.push(`Строка ${index + 1}: отсутствует описание операции.`); bad = true; }
      if (bad) return;
      records.push({
        timestamp: `${yy}-${mm}-${dd} ${hh.padStart(2, '0')}:${mi}:${ss}`,
        sourceTimestamp: timestamp,
        description,
        balanceBeforeRaw,
        quantityRaw,
        balanceAfterRaw,
        amountRaw,
        balanceBefore: parseAmount(balanceBeforeRaw),
        quantity: parseAmount(quantityRaw),
        balanceAfter: parseAmount(balanceAfterRaw),
        amount: parseAmount(amountRaw),
        sourceRow: index + 1
      });
    });
    if (!records.length && !errors.length) errors.push('Не удалось найти строки финансовых операций. Проверьте, что таблица содержит шесть колонок.');
    return { records, errors };
  }

  function parseBulk(input) {
    if (String(input ?? '').includes('\uFFFD')) return { records: [], errors: ['Текст содержит символ U+FFFD: файл, вероятно, не в UTF-8. Сохраните его в UTF-8 и повторите импорт.'] };
    const lines = String(input ?? '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
    const guardedCsv = lines.some(line => /RentLedger CSV/i.test(line) && /formula-guard=apostrophe/i.test(line));
    const records = [], errors = [];
    let doubleTimeRows = 0;
    if (!lines.length) return { records, errors: ['Поле пустое. Вставьте данные из истории использований.'] };
    const doubleTime = value => /^\d+(?:[.,]\d+)?\s*\(\s*\d+(?:[.,]\d+)?\s*\)\s*(?:мин\.?)?$/i.test(String(value ?? '').replace(/\u00a0/g, ' ').trim());
    const delimiters = ['\t', ';', '|', ','];
    const parseDuration = value => {
      const match = String(value ?? '').replace(/\u00a0/g, ' ').trim()
        .match(/^(\d+(?:[.,]\d+)?)\s*(?:мин\.?)?$/i);
      return match ? Number(match[1].replace(',', '.')) : NaN;
    };
    const headerMap = cells => {
      const low = cells.map(x => x.toLocaleLowerCase('ru-RU'));
      const date = low.findIndex(x => /дата|date|start/.test(x));
      const duration = low.findIndex((x, i) => i !== date && /мин|длит|duration|minutes|время/.test(x));
      const account = low.findIndex(x => /аккаунт|логин|account|login/.test(x));
      const game = low.findIndex(x => /игр|game/.test(x));
      return date >= 0 && duration >= 0 && account >= 0 && game >= 0 ? { date, duration, account, game } : null;
    };
    let header = null, headerIndex = -1;
    for (let i = 0; i < lines.length && !header; i++) {
      for (const delimiter of delimiters) {
        const cells = parseDelimitedLine(lines[i], delimiter);
        if (cells.length < 4) continue;
        const ix = headerMap(cells);
        if (ix) { header = { delimiter, ix }; headerIndex = i; break; }
      }
    }
    const delimiter = header ? header.delimiter : delimiters.find(d => parseDelimitedLine(lines[0], d).length >= 4);
    const decodeCsvText = value => {
      const text = String(value ?? '');
      if (!guardedCsv || !text.startsWith("'")) return text;
      if (text.startsWith("''")) return text.slice(1);
      return /^'[=+\-@\t\r]/.test(text) ? text.slice(1) : text;
    };
    const add = (dateText, durationRaw, account, game, row) => {
      const m = String(dateText || '').match(/^(\d{4})-(\d{2})-(\d{2}) (\d{1,2}):(\d{2}):(\d{2})$/);
      if (!m) { errors.push('Строка ' + row + ': неверный формат даты и времени. Ожидается ГГГГ-ММ-ДД ЧЧ:ММ:СС.'); return; }
      const [, yy, mm, dd, hh, mi, ss] = m;
      const d = new Date(Number(yy), Number(mm) - 1, Number(dd), Number(hh), Number(mi), Number(ss));
      if (d.getFullYear() !== Number(yy) || d.getMonth() !== Number(mm) - 1 || d.getDate() !== Number(dd) || Number(hh) > 23 || Number(mi) > 59 || Number(ss) > 59) {
        errors.push('Строка ' + row + ': дата или время не существуют.');
        return;
      }
      if (doubleTime(durationRaw)) { doubleTimeRows++; return; }
      const duration = parseDuration(durationRaw);
      if (!Number.isFinite(duration) || duration <= 0) { errors.push('Строка ' + row + ': длительность должна быть положительным числом.'); return; }
      if (duration > MAX_SESSION_MINUTES) { errors.push('Строка ' + row + ': длительность больше 30 суток — проверьте значение.'); return; }
      const acc = normalizeAccount(decodeCsvText(account)), gm = normalizeGame(decodeCsvText(game));
      if (!acc) { errors.push('Строка ' + row + ': не указан логин аккаунта.'); return; }
      if (!gm) { errors.push('Строка ' + row + ': не указана игра.'); return; }
      records.push({
        startedAt: yy + '-' + mm + '-' + dd + ' ' + hh.padStart(2, '0') + ':' + mi + ':' + ss,
        sourceStartedAt: String(dateText),
        duration,
        account: acc,
        game: gm,
        sourceRow: row
      });
    };
    if (delimiter) {
      const rows = lines.map(x => parseDelimitedLine(x, delimiter));
      const col = header ? header.ix : { date: 0, duration: 1, account: 2, game: 3 };
      for (let i = header ? headerIndex + 1 : 0; i < lines.length; i++) {
        const row = rows[i];
        // A copied detailed report may include title/footnote lines around the table.
        if (header && !/\d{4}-\d{2}-\d{2}|\d{2}\.\d{2}\.\d{4}/.test(row[col.date] || '')) continue;
        if (Math.max(col.date, col.duration, col.account, col.game) >= row.length) {
          errors.push('Строка ' + (i + 1) + ': не хватает колонок. Нужны дата, длительность, аккаунт и игра.');
          continue;
        }
        add(row[col.date], row[col.duration], row[col.account], row[col.game], i + 1);
      }
      if (!records.length && !errors.length && !doubleTimeRows) errors.push('В файле нет строк использований.');
      if (doubleTimeRows) errors.unshift('Строк с двойным временем: ' + doubleTimeRows + '. Отчёт неполный — он разрезает сессии. Сформируйте отчёт за период, который включает сессии целиком.');
      return { records, errors, blocked: doubleTimeRows > 0 };
    }
    const remainder = lines.length % 4;
    if (remainder) errors.push('После удаления пустых строк осталось ' + lines.length + ' строк. В конце неполный блок из ' + remainder + ' строк.');
    for (let i = 0; i < lines.length - remainder; i += 4) add(lines[i], lines[i + 1], lines[i + 2], lines[i + 3], i / 4 + 1);
    if (doubleTimeRows) errors.unshift('Строк с двойным временем: ' + doubleTimeRows + '. Отчёт неполный — он разрезает сессии. Сформируйте отчёт за период, который включает сессии целиком.');
    return { records, errors, blocked: doubleTimeRows > 0 };
  }

  function parseDateTime(value) {
    if (value instanceof Date) return Number.isFinite(value.getTime()) ? new Date(value.getTime()) : null;
    const m = String(value ?? '').trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (!m) return null;
    const [, yy, mm, dd, hh, mi, ss = '00'] = m;
    const d = new Date(Number(yy), Number(mm) - 1, Number(dd), Number(hh), Number(mi), Number(ss));
    if (d.getFullYear() !== Number(yy) || d.getMonth() !== Number(mm) - 1 || d.getDate() !== Number(dd)) return null;
    if (Number(hh) > 23 || Number(mi) > 59 || Number(ss) > 59) return null;
    return d;
  }

  function formatDateTime(value, withSeconds = false) {
    const d = value instanceof Date ? value : parseDateTime(value);
    if (!d || !Number.isFinite(d.getTime())) return String(value ?? '—');
    const options = {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: false
    };
    if (withSeconds) options.second = '2-digit';
    return d.toLocaleString('ru-RU', options).replace(',', '');
  }

  function startOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }

  function getPeriodRange(mode, nowInput) {
    const now = nowInput ? new Date(nowInput) : new Date();
    const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
    const tomorrow = new Date(y, m, d + 1);
    if (mode === 'month') {
      const prevLastDay = new Date(y, m, 0).getDate();
      return {
        mode: 'month',
        start: new Date(y, m, 1),
        end: tomorrow,
        previousStart: new Date(y, m - 1, 1),
        previousEnd: new Date(y, m - 1, Math.min(d, prevLastDay) + 1),
        compare: true
      };
    }
    if (mode === '30d') {
      return {
        mode: '30d',
        start: new Date(y, m, d - 29),
        end: tomorrow,
        previousStart: new Date(y, m, d - 59),
        previousEnd: new Date(y, m, d - 29),
        compare: true
      };
    }
    if (mode === 'year') {
      return {
        mode: 'year',
        start: new Date(y, m - 11, 1),
        end: tomorrow,
        previousStart: new Date(y, m - 23, 1),
        previousEnd: new Date(y, m - 11, 1),
        compare: true
      };
    }
    return { mode: 'all', start: null, end: null, previousStart: null, previousEnd: null, compare: false };
  }

  function isInPeriod(value, period) {
    const d = value instanceof Date ? value : parseDateTime(value);
    if (!d || !Number.isFinite(d.getTime())) return false;
    if (!period || period.mode === 'all' || !period.start) return true;
    return d >= period.start && d < period.end;
  }

  function isInPreviousPeriod(value, period) {
    if (!period || !period.compare || !period.previousStart) return false;
    const d = value instanceof Date ? value : parseDateTime(value);
    if (!d || !Number.isFinite(d.getTime())) return false;
    return d >= period.previousStart && d < period.previousEnd;
  }

  function dayKey(date) {
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
  }

  function monthKey(date) {
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
  }

  /** Непрерывное окно последних (до maxMonths) календарных месяцев с данными. */
  function buildMonthWindow(keys, maxMonths = 12) {
    const numbers = [...new Set(keys.filter(k => /^\d{4}-\d{2}$/.test(k)).map(k => {
      const [y, m] = k.split('-').map(Number);
      return y * 12 + (m - 1);
    }))].sort((a, b) => a - b);
    if (!numbers.length) return [];
    const last = numbers[numbers.length - 1];
    const start = Math.max(numbers[0], last - (maxMonths - 1));
    const out = [];
    for (let n = start; n <= last; n++) out.push(Math.floor(n / 12) + '-' + String(n % 12 + 1).padStart(2, '0'));
    return out;
  }

  /** Дубликат — совпадение с уже сохранённым ключом ИЛИ с более ранним вхождением в пакете. */
  function classifyBatch(records, keyFn, existingKeys) {
    const seen = new Set(existingKeys || []);
    const duplicateFlags = [];
    let newCount = 0;
    for (const record of records) {
      const key = keyFn(record);
      const duplicate = seen.has(key);
      duplicateFlags.push(duplicate);
      if (!duplicate) newCount++;
      seen.add(key);
    }
    return { newCount, duplicateCount: records.length - newCount, duplicateFlags };
  }

  function isNonEmptyString(value) {
    return typeof value === 'string' && value.trim().length > 0;
  }

  function sessionRecordError(x) {
    if (!x || typeof x !== 'object') return 'запись не является объектом';
    if (!isNonEmptyString(x.id)) return 'отсутствует id';
    if (!parseDateTime(x.startedAt)) return 'некорректная дата начала';
    const duration = Number(x.duration);
    if (!Number.isFinite(duration) || duration <= 0) return 'некорректная длительность';
    if (duration > MAX_SESSION_MINUTES) return 'неправдоподобная длительность (больше 30 суток)';
    if (!isNonEmptyString(x.account)) return 'не указан аккаунт';
    if (!isNonEmptyString(x.game)) return 'не указана игра';
    return null;
  }

  function financeRecordError(x) {
    if (!x || typeof x !== 'object') return 'запись не является объектом';
    if (!isNonEmptyString(x.id)) return 'отсутствует id';
    if (!parseDateTime(x.timestamp)) return 'некорректная дата и время';
    if (!isNonEmptyString(x.description)) return 'пустое описание';
    for (const field of ['balanceBeforeRaw', 'quantityRaw', 'balanceAfterRaw', 'amountRaw']) {
      if (typeof x[field] !== 'string') return 'отсутствует поле ' + field;
    }
    for (const field of ['balanceBefore', 'quantity', 'balanceAfter', 'amount']) {
      if (x[field] !== null && x[field] !== undefined && !Number.isFinite(Number(x[field]))) return 'некорректное число в поле ' + field;
    }
    return null;
  }

  function reconcileFinanceNumbers(x) {
    const record = { ...x };
    const pairs = [['balanceBefore', 'balanceBeforeRaw'], ['quantity', 'quantityRaw'], ['balanceAfter', 'balanceAfterRaw'], ['amount', 'amountRaw']];
    for (const [field, rawField] of pairs) {
      const parsed = parseAmount(x[rawField]);
      const present = x[field] !== null && x[field] !== undefined && x[field] !== '';
      if (present) {
        if (parsed !== null && Number.isFinite(parsed) && Math.abs(Number(x[field]) - parsed) > 1e-9) {
          return { error: `поле ${field} противоречит текстовому ${rawField}` };
        }
      } else if (parsed !== null && Number.isFinite(parsed)) {
        record[field] = parsed;
      } else if (record[field] === undefined) {
        record[field] = null;
      }
    }
    return { value: record };
  }

  function validateImportLog(entries) {
    if (entries === undefined || entries === null) return { ok: true, value: [], errors: [] };
    if (!Array.isArray(entries)) return { ok: false, value: [], errors: ['Журнал изменений должен быть массивом'] };
    const value = [], errors = [];
    entries.slice(0, 100).forEach((x, i) => {
      if (!x || typeof x !== 'object') { errors.push(`Журнал изменений, запись ${i + 1}: не объект`); return; }
      if (!isNonEmptyString(x.type)) { errors.push(`Журнал изменений, запись ${i + 1}: пустой тип`); return; }
      if (!x.importedAt || !Number.isFinite(Date.parse(x.importedAt))) { errors.push(`Журнал изменений, запись ${i + 1}: некорректная дата`); return; }
      const action = x.action === undefined ? 'import' : String(x.action);
      if (!['import', 'delete', 'restore'].includes(action)) { errors.push(`Журнал изменений, запись ${i + 1}: неизвестное действие`); return; }
      const counts = {};
      for (const field of ['total', 'added', 'duplicates', 'errors']) {
        const n = x[field] === undefined ? 0 : Number(x[field]);
        if (!Number.isFinite(n) || n < 0) { errors.push(`Журнал изменений, запись ${i + 1}: некорректное поле ${field}`); return; }
        counts[field] = n;
      }
      value.push({ id: String(x.id || ''), type: x.type, importedAt: x.importedAt, action, ...counts });
    });
    return { ok: errors.length === 0, value, errors };
  }

  /**
   * Optional costs attached to an account: { [accountKey]: { accountCost, games } }.
   * Amounts are RUB; missing values stay absent/null. Invalid entries are reported, not guessed.
   */
  function validateAccountCosts(input) {
    const errors = [], value = {};
    if (input === undefined || input === null) return { ok: true, errors, value };
    if (typeof input !== 'object' || Array.isArray(input)) {
      errors.push('Стоимость игр: ожидался объект по аккаунтам.');
      return { ok: false, errors, value };
    }
    for (const [account, raw] of Object.entries(input)) {
      const key = accountKey(account);
      if (!key || !raw || typeof raw !== 'object' || Array.isArray(raw)) {
        errors.push('Стоимость игр: некорректная запись аккаунта «' + account + '».');
        continue;
      }
      if (value[key]) { errors.push('Стоимость игр: аккаунт «' + account + '» указан повторно.'); continue; }
      const entry = { accountCost: null, games: {} };
      if (raw.accountCost !== undefined && raw.accountCost !== null && raw.accountCost !== '') {
        const n = Number(raw.accountCost);
        if (!Number.isFinite(n) || n < 0) errors.push('Стоимость игр, аккаунт «' + account + '»: общая стоимость должна быть числом не меньше нуля.');
        else entry.accountCost = Math.round(n * 100) / 100;
      }
      if (raw.games !== undefined) {
        if (!raw.games || typeof raw.games !== 'object' || Array.isArray(raw.games)) {
          errors.push('Стоимость игр, аккаунт «' + account + '»: поле games должно быть объектом.');
        } else {
          for (const [game, amount] of Object.entries(raw.games)) {
            const gameId = gameKey(game);
            const n = Number(amount);
            if (!gameId || gameId === '__proto__' || gameId === 'constructor') {
              errors.push('Стоимость игр, аккаунт «' + account + '»: некорректное название игры.');
            } else if (!Number.isFinite(n) || n <= 0) {
              errors.push('Стоимость игры «' + game + '», аккаунт «' + account + '»: значение должно быть положительным числом.');
            } else if (Object.hasOwn(entry.games, gameId)) {
              errors.push('Стоимость игры «' + game + '», аккаунт «' + account + '»: после нормализации названия совпали с другой игрой.');
            } else {
              entry.games[gameId] = Math.round(n * 100) / 100;
            }
          }
        }
      }
      if (entry.accountCost === null && !Object.keys(entry.games).length) continue;
      value[key] = entry;
    }
    return { ok: errors.length === 0, errors, value };
  }

  /** Полная проверка JSON-бэкапа до любого изменения состояния. */
  function validateBackup(data) {
    const errors = [];
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, errors: ['Корень файла должен быть объектом.'], value: null };
    if (data.format !== 'rg-analytics-backup') errors.push('Неверный формат файла (ожидается rg-analytics-backup).');
    if (data.version !== 1) errors.push('Неподдерживаемая версия резервной копии (ожидается 1).');
    if (!Array.isArray(data.sessions)) errors.push('В файле нет массива sessions.');
    if (!Array.isArray(data.finance)) errors.push('В файле нет массива finance.');
    const log = validateImportLog(data.importLog);
    if (!log.ok) errors.push(...log.errors.slice(0, 3));
    if (Array.isArray(data.sessions)) {
      const seen = new Set();
      data.sessions.forEach((x, i) => {
        const err = sessionRecordError(x);
        if (err) { errors.push(`Сессия ${i + 1}: ${err}.`); return; }
        if (seen.has(x.id)) errors.push(`Сессия ${i + 1}: повторяется id «${x.id}».`);
        else seen.add(x.id);
      });
    }
    let finance = [];
    if (Array.isArray(data.finance)) {
      const seen = new Set();
      data.finance.forEach((x, i) => {
        const err = financeRecordError(x);
        if (err) { errors.push(`Финансовая операция ${i + 1}: ${err}.`); return; }
        if (seen.has(x.id)) errors.push(`Финансовая операция ${i + 1}: повторяется id «${x.id}».`);
        else seen.add(x.id);
        const reconciled = reconcileFinanceNumbers(x);
        if (reconciled.error) { errors.push(`Финансовая операция ${i + 1}: ${reconciled.error}.`); return; }
        finance.push(reconciled.value);
      });
    }
    const costs = validateAccountCosts(data.accountCosts);
    if (!costs.ok) errors.push(...costs.errors.slice(0, 3));
    if (errors.length) return { ok: false, errors, value: null };
    return {
      ok: true,
      errors: [],
      value: {
        sessions: data.sessions.map(x => ({ ...x, duration: Number(x.duration) })),
        finance,
        importLog: log.value,
        accountCosts: costs.value,
        exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : null
      }
    };
  }

  return {
    TARIFF_RUB_PER_HOUR,
    MINUTES_PER_HOUR,
    RUB_PER_MINUTE,
    MAX_SESSION_MINUTES,
    incomeForMinutes,
    normalizeText,
    normalizeAccount,
    accountKey,
    normalizeGame,
    gameKey,
    textKey,
    sessionKey,
    financeKey,
    parseAmount,
    accountTopupUsd,
    validateAccountCosts,
    parseDelimitedLine,
    parseFinance,
    parseBulk,
    parseDateTime,
    formatDateTime,
    startOfDay,
    getPeriodRange,
    isInPeriod,
    isInPreviousPeriod,
    dayKey,
    monthKey,
    buildMonthWindow,
    classifyBatch,
    isNonEmptyString,
    sessionRecordError,
    financeRecordError,
    validateImportLog,
    validateBackup
  };
});
