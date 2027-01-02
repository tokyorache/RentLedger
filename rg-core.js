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

  const dateTimePattern = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/;
  // Check calendar components only. UTC getters avoid local DST and skipped
  // dates. This temporary date is never used as an instant for the report.
  function validReportTime(yy, mm, dd, hh, mi, ss = '00') {
    const d = new Date(Date.UTC(+yy, +mm - 1, +dd));
    return d.getUTCFullYear() === +yy && d.getUTCMonth() === +mm - 1 && d.getUTCDate() === +dd
      && +hh < 24 && +mi < 60 && +ss < 60;
  }

  function reportParts(value) {
    const m = String(value ?? '').trim().match(dateTimePattern);
    return m && validReportTime(...m.slice(1)) ? m : null;
  }

  // RG supplies wall-clock labels without an offset. Local DST can map two
  // different labels to the same instant, so never use an epoch for identity.
  function timestampKey(value) {
    const m = reportParts(value);
    if (!m) return null;
    const [, yy, mm, dd, hh, mi, ss = '00'] = m;
    return yy + '-' + mm + '-' + dd + ' ' + hh.padStart(2, '0') + ':' + mi + ':' + ss;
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
      timestampKey(item.startedAt) ?? String(item.startedAt ?? ''), Number(item.duration) || 0, accountKey(item.account), gameKey(item.game)
    ]);
  }

  function financeKey(item) {
    return JSON.stringify([
      timestampKey(item.timestamp) ?? String(item.timestamp ?? ''),
      textKey(item.description),
      valueKey(item.balanceBefore, item.balanceBeforeRaw),
      valueKey(item.quantity, item.quantityRaw),
      valueKey(item.balanceAfter, item.balanceAfterRaw),
      valueKey(item.amount, item.amountRaw)
    ]);
  }

  function parseAmount(raw) {
    const value = String(raw ?? '').trim();
    if (!value || value === '-') return null;
    const match = value.match(/^(-?(?:\d+|\d{1,3}(?:[ \u00a0\u2009\u202f]\d{3})+)(?:[.,]\d+)?)\s*(?:мин\.?|руб\.?|rub|usd|₽|\$)?$/i);
    if (!match) return NaN;
    return Number(match[1].replace(/\s/g, '').replace(',', '.'));
  }

  function accountTopupUsd(description) {
    const text = String(description || '');
    if (!/пополнение аккаунта/i.test(text)) return null;
    const amounts = [...text.matchAll(/(?:\$\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*\$)/g)]
      .map(m => Number(String(m[1] || m[2]).replace(',', '.'))).filter(Number.isFinite);
    if (!amounts.length) return null;
    return amounts.reduce((sum, n) => sum + n, 0);
  }

  // Keep leading/trailing empty TSV fields. Trimming tabs changes the schema.
  function trimReportLine(line){
    if(!line.trim())return '';
    let start=0,end=line.length;
    while(start<end&&/[^\S\t]/.test(line[start]))start++;
    while(end>start&&/[^\S\t]/.test(line[end-1]))end--;
    return line.slice(start,end);
  }
  function parseDelimitedLine(line, delimiter) {
    if (!line.includes('"')) return line.split(delimiter).map(cell => cell.trim());
    const cells = [];
    let value = '';
    let quoted = false, closed = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch !== '"') value += ch;
        else if (line[i + 1] === '"') { value += '"'; i++; }
        else { quoted = false; closed = true; }
      } else if (ch === delimiter) {
        cells.push(value.trim());
        value = '';
        closed = false;
      } else if (closed) {
        if (!/\s/.test(ch)) return [];
      } else if (ch === '"' && !value.trim()) {
        quoted = true;
        value = '';
      } else value += ch;
    }
    if (quoted) return [];
    cells.push(value.trim());
    return cells;
  }

  // Only a unit can anchor a grouped number in a space-separated row.
  // Never let extra numeric fragments slide into the description.
  function spacedFinanceCells(timestamp, body) {
    const parts = [...body.matchAll(/\S+/g)];
    const number = /^-?\d+(?:[.,]\d+)?$/;
    const unit = /(?:мин\.?|руб\.?|rub|usd|₽|\$)$/i;
    const fields = [];
    let i = parts.length;
    while (i > 1 && fields.length < 4) {
      const end = parts[--i];
      if (unit.test(end[0])) {
        // Keep the entire digit run for parseAmount to validate, including
        // malformed groupings. Never reinterpret a fragment as another field.
        while (i && number.test(parts[i - 1][0])) i--;
      }
      fields.unshift(body.slice(parts[i].index, end.index + end[0].length));
    }
    if (!i || fields.length !== 4) return [];
    // Bare adjacent numbers can also be one grouped amount. Require an
    // explicit separator or unit in that case.
    if (fields.some((v, j) => j && /^-?\d{1,3}$/.test(fields[j - 1]) && /^\d{3}(?:[.,]\d+)?$/.test(v))) return [];
    const last = parts[i - 1][0];
    if (last === '-' || number.test(last) || unit.test(last)) return [];
    return [timestamp, body.slice(0, parts[i].index).trim(), ...fields];
  }

  function parseFinance(input) {
    const records = [], errors = [];
    if (String(input ?? '').includes('\uFFFD')) return { records, errors: ['Текст содержит символ U+FFFD: файл, вероятно, не в UTF-8. Сохраните его в UTF-8 и повторите импорт.'] };
    const lines = String(input ?? '').split(/\r?\n/).map(trimReportLine).filter(Boolean);
    if (!lines.length) return { records, errors: ['Поле пустое. Вставьте финансовую историю RG.'] };
    const financeDate = String.raw`(?:\d{4}-\d{2}-\d{2}|\d{2}\.\d{2}\.\d{4})\s+\d{1,2}:\d{2}(?::\d{2})?`;
    const rowStart = new RegExp('^(' + financeDate + ')(?=\\s|[|;,])');
    const heading=[/^(дата( и время)?|время|date( and time)?|timestamp)$/i,/^(описание( операции)?|операция|operation|description)$/i,
      /^(баланс до|до|balance before)$/i,/^(количество|quantity)$/i,/^(баланс после|после|balance after)$/i,/^(сумма|amount)$/i];
    let invalidHeader=false;
    lines.forEach((line, index) => {
      if (/^\|?\s*:?-{2,}/.test(line)) return;
      if(/^\|?\s*"?(?:дата|время|date|timestamp)(?=[\s"|;,]|$)/i.test(line)){
        if(/^дата и время\s+(описание операции|операция)\s+баланс до\s+количество\s+баланс после\s+сумма$/i.test(line))return;
        const sep=line.match(/[|;,\t]/)?.[0];
        const fields=sep?parseDelimitedLine(line,sep):[];
        if(sep==='|'&&fields[0]==='')fields.shift();
        if(sep==='|'&&fields.at(-1)==='')fields.pop();
        if(fields.length!==6||!heading.every((rule,i)=>rule.test(fields[i])))invalidHeader=true;
        return;
      }
      // The separator follows the timestamp, never infer it from the description.
      const start = line.match(rowStart);
      const rest = start ? line.slice(start[0].length).replace(/^ +/, '') : line;
      const delimiter = rest.match(/^[|;,\t]/)?.[0] || line.match(/^"[^"]+" *([|;,\t])/)?.[1];
      const cells = delimiter ? parseDelimitedLine(line, delimiter)
        : start ? spacedFinanceCells(start[1], rest) : [];
      if (delimiter === '|' && cells[0] === '') cells.shift();
      if (delimiter === '|' && cells.at(-1) === '') cells.pop();
      if (cells.length !== 6) {
        errors.push(`Строка ${index + 1}: не удалось выделить 6 колонок. Проверьте формат строки RG.`);
        return;
      }
      const [timestamp, description, balanceBeforeRaw, quantityRaw, balanceAfterRaw, amountRaw] = cells;
      let match = timestamp.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
      let yy, mm, dd, hh, mi, ss;
      if (match) [, yy, mm, dd, hh, mi, ss] = match;
      else {
        match = timestamp.match(/^(\d{2})\.(\d{2})\.(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
        if (!match) { errors.push(`Строка ${index + 1}: неверная дата и время («${timestamp}»).`); return; }
        [, dd, mm, yy, hh, mi, ss] = match;
      }
      if (ss === undefined) ss = '00';
      if (!validReportTime(yy, mm, dd, hh, mi, ss)) {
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
    if(invalidHeader)return {records:[],errors:['Неверный заголовок финансового отчёта. Нужны колонки даты, операции, баланса до, количества, баланса после и суммы в указанном порядке.'],invalidHeader:true};
    return { records, errors };
  }

  function parseBulk(input, { details = false } = {}) {
    if (String(input ?? '').includes('\uFFFD')) return { records: [], errors: ['Текст содержит символ U+FFFD: файл, вероятно, не в UTF-8. Сохраните его в UTF-8 и повторите импорт.'] };
    const lines = String(input ?? '').split(/\r?\n/).map(trimReportLine).filter(Boolean);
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
    const schema = {
      date:/^(?:дата(?: и время| начала)?|начало|date(?: and time)?|start(?:ed[_ ]?at)?|timestamp)$/i,
      duration:/^(?:мин(?:уты|ут|\.)?|длительность|время|duration|minutes)(?:\s*[, (]+\s*мин(?:уты|ут|\.)?\)?)?$/i,
      account:/^(?:аккаунт|логин(?: аккаунта)?|account|login)$/i,
      game:/^(?:игра|название игры|game)$/i
    };
    let header = null, headerIndex = -1;
    for (let i = 0; i < lines.length && !header; i++) {
      if (/^"?\d{4}-\d\d-\d\d /.test(lines[i])||!/дата|начало|date|start|timestamp|минут|duration|minutes|аккаунт|account/i.test(lines[i])) continue;
      for (const delimiter of delimiters) {
        const cells = parseDelimitedLine(lines[i], delimiter);
        if (cells.length < 2 || !cells.some(c=>schema.date.test(c)) && cells.filter(c=>Object.values(schema).some(rule=>rule.test(c))).length<3) continue;
        const ix = {};
        let invalid = cells.length<4 || cells.length>5;
        for (const [j,cell] of cells.entries()) {
          const key = Object.keys(schema).find(k=>schema[k].test(cell));
          if (!key) {
            if (j!==4 || !/^(?:пользователь|user|начислено,?\s*₽)$/i.test(cell)) invalid=true;
          } else if (Object.hasOwn(ix,key)) invalid=true;
          else ix[key]=j;
        }
        if (invalid || Object.keys(ix).length!==4) {
          return {records:[], errors:['Неверный заголовок таблицы. Проверьте колонки даты, минут, аккаунта и игры.'],
            blocked:true, invalidHeader:true, layout:'table'};
        }
        header = {delimiter,ix,width:cells.length};headerIndex=i;break;
      }
    }
    // A report label, not a rule for converting user timestamps.
    const timeNote = /^\*\s+время в отч[её]те UTC[+-](?:[0-9]|1[0-4])$/i;
    const first = lines.find(line => !timeNote.test(line)) || '';
    const delimiter = header ? header.delimiter : delimiters.find(d => parseDelimitedLine(first, d).length >= 4);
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
      if (!validReportTime(yy, mm, dd, hh, mi, ss)) {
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
      // Only recognized report metadata may precede the column headings.
      const preamble = [
        /^отч[её]т использования аккаунтов$/i, /^подробный отч[её]т$/i,
        /^\* двойное время xx \(yy\) означает:$/i,
        /^xx [-–—] время вошедшее в отч[её]т \(играли в выбранный интервал\)$/i,
        /^yy [-–—] общее время игровой сессии$/i
      ];
      for (let i = 0; i < headerIndex; i++) {
        if (timeNote.test(lines[i]) || preamble.some(pattern => pattern.test(lines[i]))) continue;
        if (rows[i].length === 3 && rows[i][0] === 'RentLedger CSV' && rows[i][1] === 'version=1' && rows[i][2] === 'formula-guard=apostrophe') continue;
        errors.push('Строка ' + (i + 1) + ': нераспознанные данные перед заголовком отчёта.');
      }
      for (let i = headerIndex + 1; i < lines.length; i++) {
        const row = rows[i];
        // A broken CSV row is data, even when its date or duration is missing.
        if (timeNote.test(lines[i])) continue;
        if (header && row.length === 1 && /^(?:всего|итого)\s*:?\s*\d+\s*$/i.test(row[0])) continue;
        const width=header?.width??4;
        if (row.length!==width) {
          errors.push('Строка ' + (i + 1) + ': ожидалось колонок: '+width+', получено: '+row.length+'. Проверьте разделитель и кавычки. Для дробных минут используйте табуляцию или «;». Для пятой колонки нужен заголовок.');
          continue;
        }
        add(row[col.date], row[col.duration], row[col.account], row[col.game], i + 1);
      }
      if (!records.length && !errors.length && !doubleTimeRows) errors.push('В файле нет строк использований.');
      if (doubleTimeRows) errors.unshift('Строк с двойным временем: ' + doubleTimeRows + '. Отчёт неполный — он разрезает сессии. Сформируйте отчёт за период, который включает сессии целиком.');
      return { records, errors, blocked: doubleTimeRows > 0, ...(details ? {layout: 'table', headerIndex} : {}) };
    }
    if (timeNote.test(lines[0])) lines.shift();
    if (lines.length % 4 === 1 && timeNote.test(lines.at(-1))) lines.pop();
    const remainder = lines.length % 4;
    if (remainder) errors.push('После удаления пустых строк осталось ' + lines.length + ' строк. В конце неполный блок из ' + remainder + ' строк.');
    for (let i = 0; i < lines.length - remainder; i += 4) add(lines[i], lines[i + 1], lines[i + 2], lines[i + 3], i / 4 + 1);
    if (doubleTimeRows) errors.unshift('Строк с двойным временем: ' + doubleTimeRows + '. Отчёт неполный — он разрезает сессии. Сформируйте отчёт за период, который включает сессии целиком.');
    return { records, errors, blocked: doubleTimeRows > 0, ...(details ? {layout: 'blocks', headerIndex: -1, blockLines: lines} : {}) };
  }

  function parseDateTime(value) {
    if (value instanceof Date) return Number.isFinite(value.getTime()) ? new Date(value.getTime()) : null;
    const m = String(value ?? '').trim().match(dateTimePattern);
    if (!m) return null;
    const [, yy, mm, dd, hh, mi, ss = '00'] = m;
    const d = new Date(Number(yy), Number(mm) - 1, Number(dd), Number(hh), Number(mi), Number(ss));
    if (d.getFullYear() !== Number(yy) || d.getMonth() !== Number(mm) - 1 || d.getDate() !== Number(dd)) return null;
    if (Number(hh) > 23 || Number(mi) > 59 || Number(ss) > 59) return null;
    return d;
  }

  function formatDateTime(value, withSeconds = false) {
    if (typeof value === 'string') {
      const parts = reportParts(value);
      if (!parts) return value;
      const [, yy, mm, dd, hh, mi, ss = '00'] = parts;
      return dd + '.' + mm + '.' + yy + ' ' + hh.padStart(2, '0') + ':' + mi + (withSeconds ? ':' + ss : '');
    }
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
    if (mode === 'today' || mode === '7d' || mode === '30d') {
      const days = mode === 'today' ? 1 : mode === '7d' ? 7 : 30;
      // Календарные границы сохраняют местную полночь даже в дни перевода часов.
      return {
        mode,
        start: new Date(y, m, d + 1 - days),
        end: tomorrow,
        previousStart: new Date(y, m, d + 1 - days * 2),
        previousEnd: new Date(y, m, d + 1 - days),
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
    if (!reportParts(x.startedAt)) return 'некорректная дата начала';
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
    if (!reportParts(x.timestamp)) return 'некорректная дата и время';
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
      if (parsed !== null && !Number.isFinite(parsed)) {
        return { error: 'некорректное значение в поле ' + rawField };
      }
      if (present) {
        if (parsed === null || Number(x[field]) !== parsed) {
          return { error: `поле ${field} противоречит текстовому ${rawField}` };
        }
      } else if (parsed !== null) {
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
    const value = [], errors = [], richIds = new Set();
    entries.forEach((x, i) => {
      if (!x || typeof x !== 'object') { errors.push(`Журнал изменений, запись ${i + 1}: не объект`); return; }
      if (!isNonEmptyString(x.type)) { errors.push(`Журнал изменений, запись ${i + 1}: пустой тип`); return; }
      if (!x.importedAt || !Number.isFinite(Date.parse(x.importedAt))) { errors.push(`Журнал изменений, запись ${i + 1}: некорректная дата`); return; }
      const action = x.action === undefined ? 'import' : String(x.action);
      if (!['import', 'delete', 'restore', 'edit'].includes(action)) { errors.push(`Журнал изменений, запись ${i + 1}: неизвестное действие`); return; }
      const counts = {};
      for (const field of ['total', 'added', 'duplicates', 'errors']) {
        const n = x[field] === undefined ? 0 : Number(x[field]);
        if (!Number.isFinite(n) || n < 0) { errors.push(`Журнал изменений, запись ${i + 1}: некорректное поле ${field}`); return; }
        counts[field] = n;
      }
      const entry = { id: String(x.id || ''), type: x.type, importedAt: x.importedAt, action, ...counts };
      if (x.detail !== undefined) {
        const d = x.detail;
        const fields = ['sessions', 'finance', 'accountCosts'];
        const kinds = ['import', 'edit', 'delete', 'restore', 'undo', 'rollback', 'cost', 'snap', 'manual'];
        const object = v => v && typeof v === 'object' && !Array.isArray(v);
        const sig = v => typeof v === 'string' && /^\d+:[a-f0-9]+:[a-f0-9]+$/.test(v);
        const id = v => typeof v === 'string' && !!v;
        const validator = d?.field === 'sessions' ? sessionRecordError : r=>financeRecordError(r)||reconcileFinanceNumbers(r).error;
        const validRows = rows => Array.isArray(rows) && rows.every(r => !validator(r));
        const validMarks = rows => Array.isArray(rows) && rows.every(r => object(r) && id(r.id) && sig(r.sig));
        const validChanges = rows => Array.isArray(rows) && rows.every(r => object(r) && !validator(r.before) && !validator(r.after) && r.before.id === r.after.id && sig(r.sig));
        const validShape = d => {
          const a=d.added.length, r=d.removed.length, c=d.changed.length, k=d.costs.length;
          const expected = ['import','snap','manual'].includes(d.kind)?'import':['delete','rollback'].includes(d.kind)?'delete':d.kind==='restore'?'restore':'edit';
          if (action!==expected || (d.kind==='cost' && d.field!=='accountCosts') ||
            (['snap','manual'].includes(d.kind) && d.field!=='finance')) return false;
          if (['import','snap','manual','restore'].includes(d.kind)) return a>0&&!r&&!c&&!k;
          if (['delete','rollback'].includes(d.kind)) return (r>0||d.expired)&&!a&&!c&&!k;
          if (d.kind==='cost') return k>0&&!a&&!r&&!c;
          return !a&&!r&&(c>0||k>0);
        };
        const validCosts = rows => Array.isArray(rows) && rows.every(r => object(r) && id(r.account) &&
          [r.before, r.after].every(v => v === null || (object(v) && validateAccountCosts({[r.account]:v}).ok)));
        if (!object(d) || !id(entry.id) || richIds.has(entry.id) || !fields.includes(d.field) || !kinds.includes(d.kind) ||
            (d.financeOrder!==undefined && (d.field!=='finance' || !['delete','rollback'].includes(d.kind) ||
              !Array.isArray(d.financeOrder) || !d.financeOrder.every(id) || new Set(d.financeOrder).size!==d.financeOrder.length)) ||
            !validMarks(d.added) || !validRows(d.removed) || !validChanges(d.changed) ||
            !validCosts(d.costs) || (d.field === 'accountCosts' && (d.added.length || d.removed.length || d.changed.length)) ||
            (d.field !== 'accountCosts' && d.costs.length) ||
            (d.minutes !== undefined && (!Number.isFinite(d.minutes) || d.minutes<0 || d.field!=='sessions')) ||
            (d.ref !== undefined && (!id(d.ref)||d.ref===entry.id)) || (d.expired !== undefined && typeof d.expired !== 'boolean') ||
            (d.expired && (!['delete','rollback'].includes(d.kind)||d.removed.length || d.pending)) ||
            (d.pending !== undefined && (!object(d.pending) || !sig(d.pending.before) || !sig(d.pending.after) || d.pending.before===d.pending.after)) ||
            new Set([...d.added.map(r=>r.id),...d.removed.map(r=>r.id),...d.changed.map(r=>r.before.id)]).size!==d.added.length+d.removed.length+d.changed.length ||
            new Set(d.costs.map(r=>r.account)).size!==d.costs.length || !validShape(d)) {
          errors.push(`Журнал изменений, запись ${i + 1}: повреждены сведения об изменении`);
        } else {
          richIds.add(entry.id);
          entry.detail = {field:d.field, kind:d.kind, added:d.added, removed:d.removed, changed:d.changed, costs:d.costs,
            ...(d.financeOrder?{financeOrder:d.financeOrder}:{}), ...(d.minutes===undefined?{}:{minutes:d.minutes}), ...(d.ref ? {ref:d.ref} : {}), ...(d.expired ? {expired:true} : {}), ...(d.pending ? {pending:d.pending} : {})};
        }
      }
      value.push(entry);
    });
    return { ok: errors.length === 0, value, errors };
  }

  function ownValue(map, key) {
    return map && Object.hasOwn(map, key) ? map[key] : undefined;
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
      if (Object.hasOwn(value, key)) { errors.push('Стоимость игр: аккаунт «' + account + '» указан повторно.'); continue; }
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
            if (!gameId) {
              errors.push('Стоимость игр, аккаунт «' + account + '»: некорректное название игры.');
            } else if (!Number.isFinite(n) || n <= 0) {
              errors.push('Стоимость игры «' + game + '», аккаунт «' + account + '»: значение должно быть положительным числом.');
            } else if (Object.hasOwn(entry.games, gameId)) {
              errors.push('Стоимость игры «' + game + '», аккаунт «' + account + '»: после нормализации названия совпали с другой игрой.');
            } else {
              Object.defineProperty(entry.games, gameId, {
                value: Math.round(n * 100) / 100, enumerable: true, writable: true, configurable: true
              });
            }
          }
        }
      }
      if (entry.accountCost === null && !Object.keys(entry.games).length) continue;
      Object.defineProperty(value, key, { value: entry, enumerable: true, writable: true, configurable: true });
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
    if (log.value.some(e=>e.detail?.pending)) errors.push('Резервная копия содержит незавершённое изменение.');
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
    timestampKey,
    sessionKey,
    financeKey,
    parseAmount,
    accountTopupUsd,
    ownValue,
    validateAccountCosts,
    trimReportLine, parseDelimitedLine,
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
