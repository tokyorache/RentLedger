// metrica.js?v=2
var METRICA_RELEASE_ENABLED = true;
var METRICA_ORIGIN = "https://rentledger.ru";
var CONSENT_KEY = "rl-metrica-consent-policy-v1";
var ACTIVE_CONSENT = "active-yes-v2";
var SECTION_IDS = Object.freeze(["dashboard", "analytics", "accounts", "finance", "sessions", "history", "settings", "diagnostics", "backups"]);
var CHANNEL = "rl-metrica-v1";
var isSection = (page2) => typeof page2 === "string" && SECTION_IDS.includes(page2);
function createConsentController({ enabled = false, storage, connect, online = () => true }) {
  let page2 = null, last = null, transport = null, failure = false, listeners = /* @__PURE__ */ new Set();
  const read2 = () => {
    try {
      return storage.getItem(CONSENT_KEY);
    } catch {
      return null;
    }
  };
  const choice = () => {
    const value = read2();
    return value === "no" ? "no" : value === ACTIVE_CONSENT || !enabled && value === "pending-yes" ? "yes" : null;
  };
  let allowed = enabled && read2() === ACTIVE_CONSENT;
  function stop() {
    transport?.close();
    transport = null;
    last = null;
  }
  function notify() {
    for (const callback of listeners) callback();
  }
  function sync() {
    const next = enabled && read2() === ACTIVE_CONSENT && !failure;
    if (!next) {
      allowed = false;
      stop();
    } else allowed = true;
  }
  function send() {
    if (!allowed || !online() || !page2 || last === page2) return;
    try {
      if (!transport) transport = connect(() => {
        sync();
        if (!online()) stop();
        return allowed && online();
      });
      transport.send(page2);
      last = page2;
    } catch {
      stop();
    }
  }
  function visit(id) {
    if (!isSection(id)) return;
    page2 = id;
    sync();
    send();
  }
  function choose(value) {
    if (value !== true && value !== false) return false;
    if (!value) {
      allowed = false;
      stop();
    }
    try {
      const saved = value ? enabled ? ACTIVE_CONSENT : "pending-yes" : "no";
      storage.setItem(CONSENT_KEY, saved);
      if (storage.getItem(CONSENT_KEY) !== saved) throw Error("Consent was not saved");
      failure = false;
    } catch {
      failure = true;
      allowed = false;
      stop();
      if (!value) try {
        storage.removeItem(CONSENT_KEY);
      } catch {
      }
      notify();
      return false;
    }
    sync();
    send();
    notify();
    return true;
  }
  function storageChanged(event) {
    if (event?.type === "storage" && (event.key === null || event.newValue !== ACTIVE_CONSENT)) stop();
    sync();
    if (!online()) stop();
    else send();
    notify();
  }
  return {
    enabled,
    get allowed() {
      return allowed;
    },
    get choice() {
      return failure ? null : choice();
    },
    get failed() {
      return failure;
    },
    visit,
    choose,
    storageChanged,
    subscribe(callback) {
      listeners.add(callback);
      return () => listeners.delete(callback);
    }
  };
}
function mountConsentBanner(doc, controller) {
  const banner = doc.getElementById("g-consent-banner");
  const status = banner.querySelector(".g-consent-status");
  function refresh() {
    const hadFocus = banner.contains(doc.activeElement);
    banner.hidden = controller.choice !== null;
    status.textContent = controller.failed ? "Не удалось сохранить выбор. Аналитика не запущена. Попробуйте ещё раз." : controller.enabled ? "" : "Сбор отключён в этой сборке или на этом адресе. Перед запуском потребуется подтверждение согласия.";
    if (banner.hidden && hadFocus) doc.getElementById("mainContent").focus({ preventScroll: true });
  }
  banner.querySelectorAll("[data-consent-choice]").forEach((button2) => button2.addEventListener("click", () => controller.choose(button2.dataset.consentChoice === "yes")));
  controller.subscribe(refresh);
  refresh();
}
function connectSandbox(doc, permitted = () => true) {
  const frame = doc.createElement("iframe");
  frame.hidden = true;
  frame.title = "Изолированная аналитика";
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.setAttribute("aria-hidden", "true");
  frame.src = "./metrica-frame.html";
  let ready = false, closed = false, queue = [];
  const send = (page2) => {
    if (closed || !isSection(page2)) return;
    if (!ready) {
      if (queue.length < 32) queue.push(page2);
      return;
    }
    if (!permitted() || closed) return;
    frame.contentWindow.postMessage({ channel: CHANNEL, page: page2 }, "*");
  };
  frame.addEventListener("load", () => {
    if (closed || !permitted()) return;
    ready = true;
    const pending2 = queue;
    queue = [];
    for (const item of pending2) send(item);
  }, { once: true });
  doc.body.append(frame);
  return { send, close() {
    closed = true;
    queue = [];
    frame.remove();
  } };
}
function createMetrica(storage, win = window, doc = document) {
  const enabled = METRICA_RELEASE_ENABLED && win.location.origin === METRICA_ORIGIN;
  const controller = createConsentController({ enabled, storage, online: () => win.navigator?.onLine !== false, connect: (check2) => connectSandbox(doc, check2) });
  win.addEventListener("offline", controller.storageChanged);
  win.addEventListener("online", controller.storageChanged);
  win.addEventListener("storage", (event) => {
    if (event.key === CONSENT_KEY || event.key === null) controller.storageChanged(event);
  });
  return controller;
}

// interaction.js?v=1
function installInteractionPolicy(doc = document, win = window) {
  const root = doc.documentElement;
  const mode = win.matchMedia("(display-mode: standalone)");
  const standalone = () => mode.matches || win.navigator.standalone === true;
  const sync = () => root.toggleAttribute("data-installed", standalone());
  sync();
  mode.addEventListener?.("change", sync);
  const preventPageGesture = (event) => {
    if (standalone() && event.cancelable) event.preventDefault();
  };
  for (const name of ["gesturestart", "gesturechange"])
    doc.addEventListener(name, preventPageGesture, { passive: false });
  doc.addEventListener("pointerdown", () => {
    root.dataset.input = "pointer";
  }, { capture: true, passive: true });
  doc.addEventListener("keydown", (event) => {
    if (!event.metaKey && !event.ctrlKey && !event.altKey) root.dataset.input = "keyboard";
  }, true);
}

// preferences.js?v=1
var THEME_KEY = "rg-analytics-theme";
var DEFAULT_PERIOD_KEY = "rl-graphite-default-period";
var LEGACY_PERIOD_KEY = "rg-analytics-period";
var THEME_CHOICES = ["light", "dark", "system"];
var PERIOD_LABELS = { today: "Сегодня", "7d": "7 дней", "30d": "30 дней", month: "Текущий месяц", year: "12 месяцев", all: "Всё время" };
function resolveTheme(choice, systemDark = true) {
  return choice === "system" ? systemDark ? "dark" : "light" : choice === "light" ? "light" : "dark";
}
function createPreferences(storage) {
  let readFailed = false;
  const unsaved = /* @__PURE__ */ new Set();
  const read2 = (key2) => {
    try {
      return storage.getItem(key2);
    } catch {
      readFailed = true;
      return null;
    }
  };
  const write = (key2, value) => {
    try {
      storage.setItem(key2, value);
      unsaved.delete(key2);
      return true;
    } catch {
      unsaved.add(key2);
      return false;
    }
  };
  const savedTheme = read2(THEME_KEY), savedPeriod = read2(DEFAULT_PERIOD_KEY), legacy = read2(LEGACY_PERIOD_KEY);
  let theme = THEME_CHOICES.includes(savedTheme) ? savedTheme : "dark";
  let period = Object.hasOwn(PERIOD_LABELS, savedPeriod) ? savedPeriod : Object.hasOwn(PERIOD_LABELS, legacy) ? legacy : "month";
  return {
    get theme() {
      return theme;
    },
    get period() {
      return period;
    },
    get unavailable() {
      return readFailed || unsaved.size > 0;
    },
    setTheme(value) {
      if (!THEME_CHOICES.includes(value)) return false;
      theme = value;
      return write(THEME_KEY, value);
    },
    setPeriod(value) {
      if (!Object.hasOwn(PERIOD_LABELS, value)) return false;
      period = value;
      return write(DEFAULT_PERIOD_KEY, value);
    }
  };
}
function backupStatusLabel(stamp) {
  if (!stamp) return "Резервная копия ещё не создана";
  const date3 = new Date(stamp);
  return Number.isFinite(date3.getTime()) ? "Последняя копия · " + date3.toLocaleDateString("ru-RU", { day: "numeric", month: "long" }) + ", " + date3.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }) : "Дата копии неизвестна";
}

// rg-core.js?v=12
(function(root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.RGCore = factory();
})(typeof globalThis !== "undefined" ? globalThis : void 0, function() {
  "use strict";
  const TARIFF_RUB_PER_HOUR = 3.5;
  const MINUTES_PER_HOUR = 60;
  const RUB_PER_MINUTE8 = TARIFF_RUB_PER_HOUR / MINUTES_PER_HOUR;
  const MAX_SESSION_MINUTES2 = 60 * 24 * 30;
  function incomeForMinutes2(minutes) {
    return (Number(minutes) || 0) * RUB_PER_MINUTE8;
  }
  function normalizeText(value) {
    return String(value ?? "").trim().replace(/\s+/g, " ");
  }
  function normalizeAccount4(value) {
    return normalizeText(value);
  }
  function accountKey7(value) {
    return normalizeAccount4(value).toLocaleLowerCase("ru-RU");
  }
  function normalizeGame4(value) {
    return normalizeText(value);
  }
  function gameKey6(value) {
    return normalizeGame4(value).toLocaleLowerCase("ru-RU");
  }
  function textKey(value) {
    return normalizeText(value).toLocaleLowerCase("ru-RU");
  }
  const dateTimePattern = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/;
  function validReportTime(yy, mm, dd, hh, mi, ss = "00") {
    const d = new Date(Date.UTC(+yy, +mm - 1, +dd));
    return d.getUTCFullYear() === +yy && d.getUTCMonth() === +mm - 1 && d.getUTCDate() === +dd && +hh < 24 && +mi < 60 && +ss < 60;
  }
  function reportParts(value) {
    const m = String(value ?? "").trim().match(dateTimePattern);
    return m && validReportTime(...m.slice(1)) ? m : null;
  }
  function timestampKey3(value) {
    const m = reportParts(value);
    if (!m) return null;
    const [, yy, mm, dd, hh, mi, ss = "00"] = m;
    return yy + "-" + mm + "-" + dd + " " + hh.padStart(2, "0") + ":" + mi + ":" + ss;
  }
  function valueUnit(raw) {
    const text = String(raw ?? "").replace(/\s/g, "").toLowerCase();
    if (!text || text === "-") return "";
    if (text.includes("$") || text.includes("usd") || text.includes("долл")) return "USD";
    if (text.includes("₽") || text.includes("руб") || text.includes("rub")) return "RUB";
    if (text.includes("мин")) return "MIN";
    return "";
  }
  function valueKey(numeric2, raw) {
    let n2 = numeric2;
    if (n2 === null || n2 === void 0 || n2 === "") n2 = parseAmount(raw);
    if (n2 === null || n2 === void 0 || n2 === "") return "";
    const value = Number.isFinite(Number(n2)) ? String(Number(n2)) : String(n2);
    const unit = valueUnit(raw);
    return unit ? value + " " + unit : value;
  }
  function sessionKey4(item) {
    return JSON.stringify([
      timestampKey3(item.startedAt) ?? String(item.startedAt ?? ""),
      Number(item.duration) || 0,
      accountKey7(item.account),
      gameKey6(item.game)
    ]);
  }
  function financeKey4(item) {
    return JSON.stringify([
      timestampKey3(item.timestamp) ?? String(item.timestamp ?? ""),
      textKey(item.description),
      valueKey(item.balanceBefore, item.balanceBeforeRaw),
      valueKey(item.quantity, item.quantityRaw),
      valueKey(item.balanceAfter, item.balanceAfterRaw),
      valueKey(item.amount, item.amountRaw)
    ]);
  }
  function parseAmount(raw) {
    const value = String(raw ?? "").trim();
    if (!value || value === "-") return null;
    const match = value.match(/^(-?(?:\d+|\d{1,3}(?:[ \u00a0\u2009\u202f]\d{3})+)(?:[.,]\d+)?)\s*(?:мин\.?|руб\.?|rub|usd|₽|\$)?$/i);
    if (!match) return NaN;
    return Number(match[1].replace(/\s/g, "").replace(",", "."));
  }
  function accountTopupUsd2(description) {
    const text = String(description || "");
    if (!/пополнение аккаунта/i.test(text)) return null;
    const amounts = [...text.matchAll(/(?:\$\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*\$)/g)].map((m) => Number(String(m[1] || m[2]).replace(",", "."))).filter(Number.isFinite);
    if (!amounts.length) return null;
    return amounts.reduce((sum, n2) => sum + n2, 0);
  }
  function trimReportLine(line2) {
    if (!line2.trim()) return "";
    let start = 0, end = line2.length;
    while (start < end && /[^\S\t]/.test(line2[start])) start++;
    while (end > start && /[^\S\t]/.test(line2[end - 1])) end--;
    return line2.slice(start, end);
  }
  function parseDelimitedLine2(line2, delimiter) {
    if (!line2.includes('"')) return line2.split(delimiter).map((cell) => cell.trim());
    const cells = [];
    let value = "";
    let quoted = false, closed = false;
    for (let i = 0; i < line2.length; i++) {
      const ch = line2[i];
      if (quoted) {
        if (ch !== '"') value += ch;
        else if (line2[i + 1] === '"') {
          value += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else if (ch === delimiter) {
        cells.push(value.trim());
        value = "";
        closed = false;
      } else if (closed) {
        if (!/\s/.test(ch)) return [];
      } else if (ch === '"' && !value.trim()) {
        quoted = true;
        value = "";
      } else value += ch;
    }
    if (quoted) return [];
    cells.push(value.trim());
    return cells;
  }
  function spacedFinanceCells(timestamp, body) {
    const parts = [...body.matchAll(/\S+/g)];
    const number2 = /^-?\d+(?:[.,]\d+)?$/;
    const unit = /(?:мин\.?|руб\.?|rub|usd|₽|\$)$/i;
    const fields = [];
    let i = parts.length;
    while (i > 1 && fields.length < 4) {
      const end = parts[--i];
      if (unit.test(end[0])) {
        while (i && number2.test(parts[i - 1][0])) i--;
      }
      fields.unshift(body.slice(parts[i].index, end.index + end[0].length));
    }
    if (!i || fields.length !== 4) return [];
    if (fields.some((v, j) => j && /^-?\d{1,3}$/.test(fields[j - 1]) && /^\d{3}(?:[.,]\d+)?$/.test(v))) return [];
    const last = parts[i - 1][0];
    if (last === "-" || number2.test(last) || unit.test(last)) return [];
    return [timestamp, body.slice(0, parts[i].index).trim(), ...fields];
  }
  function parseFinance4(input) {
    const records = [], errors = [];
    if (String(input ?? "").includes("�")) return { records, errors: ["Текст содержит символ U+FFFD: файл, вероятно, не в UTF-8. Сохраните его в UTF-8 и повторите импорт."] };
    const lines = String(input ?? "").split(/\r?\n/).map(trimReportLine).filter(Boolean);
    if (!lines.length) return { records, errors: ["Поле пустое. Вставьте финансовую историю RG."] };
    const financeDate = String.raw`(?:\d{4}-\d{2}-\d{2}|\d{2}\.\d{2}\.\d{4})\s+\d{1,2}:\d{2}(?::\d{2})?`;
    const rowStart = new RegExp("^(" + financeDate + ")(?=\\s|[|;,])");
    const heading = [
      /^(дата( и время)?|время|date( and time)?|timestamp)$/i,
      /^(описание( операции)?|операция|operation|description)$/i,
      /^(баланс до|до|balance before)$/i,
      /^(количество|quantity)$/i,
      /^(баланс после|после|balance after)$/i,
      /^(сумма|amount)$/i
    ];
    let invalidHeader = false;
    lines.forEach((line2, index) => {
      if (/^\|?\s*:?-{2,}/.test(line2)) return;
      if (/^\|?\s*"?(?:дата|время|date|timestamp)(?=[\s"|;,]|$)/i.test(line2)) {
        if (/^дата и время\s+(описание операции|операция)\s+баланс до\s+количество\s+баланс после\s+сумма$/i.test(line2)) return;
        const sep = line2.match(/[|;,\t]/)?.[0];
        const fields = sep ? parseDelimitedLine2(line2, sep) : [];
        if (sep === "|" && fields[0] === "") fields.shift();
        if (sep === "|" && fields.at(-1) === "") fields.pop();
        if (fields.length !== 6 || !heading.every((rule, i) => rule.test(fields[i]))) invalidHeader = true;
        return;
      }
      const start = line2.match(rowStart);
      const rest = start ? line2.slice(start[0].length).replace(/^ +/, "") : line2;
      const delimiter = rest.match(/^[|;,\t]/)?.[0] || line2.match(/^"[^"]+" *([|;,\t])/)?.[1];
      const cells = delimiter ? parseDelimitedLine2(line2, delimiter) : start ? spacedFinanceCells(start[1], rest) : [];
      if (delimiter === "|" && cells[0] === "") cells.shift();
      if (delimiter === "|" && cells.at(-1) === "") cells.pop();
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
        if (!match) {
          errors.push(`Строка ${index + 1}: неверная дата и время («${timestamp}»).`);
          return;
        }
        [, dd, mm, yy, hh, mi, ss] = match;
      }
      if (ss === void 0) ss = "00";
      if (!validReportTime(yy, mm, dd, hh, mi, ss)) {
        errors.push(`Строка ${index + 1}: дата или время не существуют.`);
        return;
      }
      const checkFields = [[balanceBeforeRaw, "баланс до"], [quantityRaw, "количество"], [balanceAfterRaw, "баланс после"], [amountRaw, "сумма"]];
      let bad = false;
      for (const [raw, label] of checkFields) {
        const n2 = parseAmount(raw);
        if (n2 !== null && !Number.isFinite(n2)) {
          errors.push(`Строка ${index + 1}: не удалось распознать поле «${label}» («${raw}»).`);
          bad = true;
        }
      }
      if (!description) {
        errors.push(`Строка ${index + 1}: отсутствует описание операции.`);
        bad = true;
      }
      if (bad) return;
      records.push({
        timestamp: `${yy}-${mm}-${dd} ${hh.padStart(2, "0")}:${mi}:${ss}`,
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
    if (!records.length && !errors.length) errors.push("Не удалось найти строки финансовых операций. Проверьте, что таблица содержит шесть колонок.");
    if (invalidHeader) return { records: [], errors: ["Неверный заголовок финансового отчёта. Нужны колонки даты, операции, баланса до, количества, баланса после и суммы в указанном порядке."], invalidHeader: true };
    return { records, errors };
  }
  function parseBulk2(input, { details = false } = {}) {
    if (String(input ?? "").includes("�")) return { records: [], errors: ["Текст содержит символ U+FFFD: файл, вероятно, не в UTF-8. Сохраните его в UTF-8 и повторите импорт."] };
    const lines = String(input ?? "").split(/\r?\n/).map(trimReportLine).filter(Boolean);
    const guardedCsv = lines.some((line2) => /RentLedger CSV/i.test(line2) && /formula-guard=apostrophe/i.test(line2));
    const records = [], errors = [];
    let doubleTimeRows = 0;
    if (!lines.length) return { records, errors: ["Поле пустое. Вставьте данные из истории использований."] };
    const doubleTime2 = (value) => /^\d+(?:[.,]\d+)?\s*\(\s*\d+(?:[.,]\d+)?\s*\)\s*(?:мин\.?)?$/i.test(String(value ?? "").replace(/\u00a0/g, " ").trim());
    const delimiters = ["	", ";", "|", ","];
    const parseDuration = (value) => {
      const match = String(value ?? "").replace(/\u00a0/g, " ").trim().match(/^(\d+(?:[.,]\d+)?)\s*(?:мин\.?)?$/i);
      return match ? Number(match[1].replace(",", ".")) : NaN;
    };
    const schema = {
      date: /^(?:дата(?: и время| начала)?|начало|date(?: and time)?|start(?:ed[_ ]?at)?|timestamp)$/i,
      duration: /^(?:мин(?:уты|ут|\.)?|длительность|время|duration|minutes)(?:\s*[, (]+\s*мин(?:уты|ут|\.)?\)?)?$/i,
      account: /^(?:аккаунт|логин(?: аккаунта)?|account|login)$/i,
      game: /^(?:игра|название игры|game)$/i
    };
    let header = null, headerIndex = -1;
    for (let i = 0; i < lines.length && !header; i++) {
      if (/^"?\d{4}-\d\d-\d\d /.test(lines[i]) || !/дата|начало|date|start|timestamp|минут|duration|minutes|аккаунт|account/i.test(lines[i])) continue;
      for (const delimiter2 of delimiters) {
        const cells = parseDelimitedLine2(lines[i], delimiter2);
        if (cells.length < 2 || !cells.some((c) => schema.date.test(c)) && cells.filter((c) => Object.values(schema).some((rule) => rule.test(c))).length < 3) continue;
        const ix = {};
        let invalid = cells.length < 4 || cells.length > 5;
        for (const [j, cell] of cells.entries()) {
          const key2 = Object.keys(schema).find((k) => schema[k].test(cell));
          if (!key2) {
            if (j !== 4 || !/^(?:пользователь|user|начислено,?\s*₽)$/i.test(cell)) invalid = true;
          } else if (Object.hasOwn(ix, key2)) invalid = true;
          else ix[key2] = j;
        }
        if (invalid || Object.keys(ix).length !== 4) {
          return {
            records: [],
            errors: ["Неверный заголовок таблицы. Проверьте колонки даты, минут, аккаунта и игры."],
            blocked: true,
            invalidHeader: true,
            layout: "table"
          };
        }
        header = { delimiter: delimiter2, ix, width: cells.length };
        headerIndex = i;
        break;
      }
    }
    const timeNote = /^\*\s+время в отч[её]те UTC[+-](?:[0-9]|1[0-4])$/i;
    const first = lines.find((line2) => !timeNote.test(line2)) || "";
    const delimiter = header ? header.delimiter : delimiters.find((d) => parseDelimitedLine2(first, d).length >= 4);
    const decodeCsvText = (value) => {
      const text = String(value ?? "");
      if (!guardedCsv || !text.startsWith("'")) return text;
      if (text.startsWith("''")) return text.slice(1);
      return /^'[=+\-@\t\r]/.test(text) ? text.slice(1) : text;
    };
    const add2 = (dateText, durationRaw, account, game, row2) => {
      const m = String(dateText || "").match(/^(\d{4})-(\d{2})-(\d{2}) (\d{1,2}):(\d{2}):(\d{2})$/);
      if (!m) {
        errors.push("Строка " + row2 + ": неверный формат даты и времени. Ожидается ГГГГ-ММ-ДД ЧЧ:ММ:СС.");
        return;
      }
      const [, yy, mm, dd, hh, mi, ss] = m;
      if (!validReportTime(yy, mm, dd, hh, mi, ss)) {
        errors.push("Строка " + row2 + ": дата или время не существуют.");
        return;
      }
      if (doubleTime2(durationRaw)) {
        doubleTimeRows++;
        return;
      }
      const duration = parseDuration(durationRaw);
      if (!Number.isFinite(duration) || duration <= 0) {
        errors.push("Строка " + row2 + ": длительность должна быть положительным числом.");
        return;
      }
      if (duration > MAX_SESSION_MINUTES2) {
        errors.push("Строка " + row2 + ": длительность больше 30 суток — проверьте значение.");
        return;
      }
      const acc = normalizeAccount4(decodeCsvText(account)), gm = normalizeGame4(decodeCsvText(game));
      if (!acc) {
        errors.push("Строка " + row2 + ": не указан логин аккаунта.");
        return;
      }
      if (!gm) {
        errors.push("Строка " + row2 + ": не указана игра.");
        return;
      }
      records.push({
        startedAt: yy + "-" + mm + "-" + dd + " " + hh.padStart(2, "0") + ":" + mi + ":" + ss,
        sourceStartedAt: String(dateText),
        duration,
        account: acc,
        game: gm,
        sourceRow: row2
      });
    };
    if (delimiter) {
      const rows = lines.map((x) => parseDelimitedLine2(x, delimiter));
      const col = header ? header.ix : { date: 0, duration: 1, account: 2, game: 3 };
      const preamble = [
        /^отч[её]т использования аккаунтов$/i,
        /^подробный отч[её]т$/i,
        /^\* двойное время xx \(yy\) означает:$/i,
        /^xx [-–—] время вошедшее в отч[её]т \(играли в выбранный интервал\)$/i,
        /^yy [-–—] общее время игровой сессии$/i
      ];
      for (let i = 0; i < headerIndex; i++) {
        if (timeNote.test(lines[i]) || preamble.some((pattern) => pattern.test(lines[i]))) continue;
        if (rows[i].length === 3 && rows[i][0] === "RentLedger CSV" && rows[i][1] === "version=1" && rows[i][2] === "formula-guard=apostrophe") continue;
        errors.push("Строка " + (i + 1) + ": нераспознанные данные перед заголовком отчёта.");
      }
      for (let i = headerIndex + 1; i < lines.length; i++) {
        const row2 = rows[i];
        if (timeNote.test(lines[i])) continue;
        if (header && row2.length === 1 && /^(?:всего|итого)\s*:?\s*\d+\s*$/i.test(row2[0])) continue;
        const width2 = header?.width ?? 4;
        if (row2.length !== width2) {
          errors.push("Строка " + (i + 1) + ": ожидалось колонок: " + width2 + ", получено: " + row2.length + ". Проверьте разделитель и кавычки. Для дробных минут используйте табуляцию или «;». Для пятой колонки нужен заголовок.");
          continue;
        }
        add2(row2[col.date], row2[col.duration], row2[col.account], row2[col.game], i + 1);
      }
      if (!records.length && !errors.length && !doubleTimeRows) errors.push("В файле нет строк использований.");
      if (doubleTimeRows) errors.unshift("Строк с двойным временем: " + doubleTimeRows + ". Отчёт неполный — он разрезает сессии. Сформируйте отчёт за период, который включает сессии целиком.");
      return { records, errors, blocked: doubleTimeRows > 0, ...details ? { layout: "table", headerIndex } : {} };
    }
    if (timeNote.test(lines[0])) lines.shift();
    if (lines.length % 4 === 1 && timeNote.test(lines.at(-1))) lines.pop();
    const remainder = lines.length % 4;
    if (remainder) errors.push("После удаления пустых строк осталось " + lines.length + " строк. В конце неполный блок из " + remainder + " строк.");
    for (let i = 0; i < lines.length - remainder; i += 4) add2(lines[i], lines[i + 1], lines[i + 2], lines[i + 3], i / 4 + 1);
    if (doubleTimeRows) errors.unshift("Строк с двойным временем: " + doubleTimeRows + ". Отчёт неполный — он разрезает сессии. Сформируйте отчёт за период, который включает сессии целиком.");
    return { records, errors, blocked: doubleTimeRows > 0, ...details ? { layout: "blocks", headerIndex: -1, blockLines: lines } : {} };
  }
  function parseDateTime8(value) {
    if (value instanceof Date) return Number.isFinite(value.getTime()) ? new Date(value.getTime()) : null;
    const m = String(value ?? "").trim().match(dateTimePattern);
    if (!m) return null;
    const [, yy, mm, dd, hh, mi, ss = "00"] = m;
    const d = new Date(Number(yy), Number(mm) - 1, Number(dd), Number(hh), Number(mi), Number(ss));
    if (d.getFullYear() !== Number(yy) || d.getMonth() !== Number(mm) - 1 || d.getDate() !== Number(dd)) return null;
    if (Number(hh) > 23 || Number(mi) > 59 || Number(ss) > 59) return null;
    return d;
  }
  function formatDateTime5(value, withSeconds = false) {
    if (typeof value === "string") {
      const parts = reportParts(value);
      if (!parts) return value;
      const [, yy, mm, dd, hh, mi, ss = "00"] = parts;
      return dd + "." + mm + "." + yy + " " + hh.padStart(2, "0") + ":" + mi + (withSeconds ? ":" + ss : "");
    }
    const d = value instanceof Date ? value : parseDateTime8(value);
    if (!d || !Number.isFinite(d.getTime())) return String(value ?? "—");
    const options = {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    };
    if (withSeconds) options.second = "2-digit";
    return d.toLocaleString("ru-RU", options).replace(",", "");
  }
  function startOfDay(date3) {
    return new Date(date3.getFullYear(), date3.getMonth(), date3.getDate());
  }
  function getPeriodRange6(mode, nowInput) {
    const now = nowInput ? new Date(nowInput) : /* @__PURE__ */ new Date();
    const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
    const tomorrow = new Date(y, m, d + 1);
    if (mode === "month") {
      const prevLastDay = new Date(y, m, 0).getDate();
      return {
        mode: "month",
        start: new Date(y, m, 1),
        end: tomorrow,
        previousStart: new Date(y, m - 1, 1),
        previousEnd: new Date(y, m - 1, Math.min(d, prevLastDay) + 1),
        compare: true
      };
    }
    if (mode === "today" || mode === "7d" || mode === "30d") {
      const days = mode === "today" ? 1 : mode === "7d" ? 7 : 30;
      return {
        mode,
        start: new Date(y, m, d + 1 - days),
        end: tomorrow,
        previousStart: new Date(y, m, d + 1 - days * 2),
        previousEnd: new Date(y, m, d + 1 - days),
        compare: true
      };
    }
    if (mode === "year") {
      return {
        mode: "year",
        start: new Date(y, m - 11, 1),
        end: tomorrow,
        previousStart: new Date(y, m - 23, 1),
        previousEnd: new Date(y, m - 11, 1),
        compare: true
      };
    }
    return { mode: "all", start: null, end: null, previousStart: null, previousEnd: null, compare: false };
  }
  function isInPeriod4(value, period) {
    const d = value instanceof Date ? value : parseDateTime8(value);
    if (!d || !Number.isFinite(d.getTime())) return false;
    if (!period || period.mode === "all" || !period.start) return true;
    return d >= period.start && d < period.end;
  }
  function isInPreviousPeriod3(value, period) {
    if (!period || !period.compare || !period.previousStart) return false;
    const d = value instanceof Date ? value : parseDateTime8(value);
    if (!d || !Number.isFinite(d.getTime())) return false;
    return d >= period.previousStart && d < period.previousEnd;
  }
  function dayKey6(date3) {
    return date3.getFullYear() + "-" + String(date3.getMonth() + 1).padStart(2, "0") + "-" + String(date3.getDate()).padStart(2, "0");
  }
  function monthKey5(date3) {
    return date3.getFullYear() + "-" + String(date3.getMonth() + 1).padStart(2, "0");
  }
  function buildMonthWindow2(keys, maxMonths = 12) {
    const numbers = [...new Set(keys.filter((k) => /^\d{4}-\d{2}$/.test(k)).map((k) => {
      const [y, m] = k.split("-").map(Number);
      return y * 12 + (m - 1);
    }))].sort((a, b) => a - b);
    if (!numbers.length) return [];
    const last = numbers[numbers.length - 1];
    const start = Math.max(numbers[0], last - (maxMonths - 1));
    const out = [];
    for (let n2 = start; n2 <= last; n2++) out.push(Math.floor(n2 / 12) + "-" + String(n2 % 12 + 1).padStart(2, "0"));
    return out;
  }
  function classifyBatch(records, keyFn, existingKeys) {
    const seen = new Set(existingKeys || []);
    const duplicateFlags = [];
    let newCount = 0;
    for (const record of records) {
      const key2 = keyFn(record);
      const duplicate = seen.has(key2);
      duplicateFlags.push(duplicate);
      if (!duplicate) newCount++;
      seen.add(key2);
    }
    return { newCount, duplicateCount: records.length - newCount, duplicateFlags };
  }
  function isNonEmptyString(value) {
    return typeof value === "string" && value.trim().length > 0;
  }
  function sessionRecordError3(x) {
    if (!x || typeof x !== "object") return "запись не является объектом";
    if (!isNonEmptyString(x.id)) return "отсутствует id";
    if (!reportParts(x.startedAt)) return "некорректная дата начала";
    const duration = Number(x.duration);
    if (!Number.isFinite(duration) || duration <= 0) return "некорректная длительность";
    if (duration > MAX_SESSION_MINUTES2) return "неправдоподобная длительность (больше 30 суток)";
    if (!isNonEmptyString(x.account)) return "не указан аккаунт";
    if (!isNonEmptyString(x.game)) return "не указана игра";
    return null;
  }
  function financeRecordError3(x) {
    if (!x || typeof x !== "object") return "запись не является объектом";
    if (!isNonEmptyString(x.id)) return "отсутствует id";
    if (!reportParts(x.timestamp)) return "некорректная дата и время";
    if (!isNonEmptyString(x.description)) return "пустое описание";
    for (const field of ["balanceBeforeRaw", "quantityRaw", "balanceAfterRaw", "amountRaw"]) {
      if (typeof x[field] !== "string") return "отсутствует поле " + field;
    }
    for (const field of ["balanceBefore", "quantity", "balanceAfter", "amount"]) {
      if (x[field] !== null && x[field] !== void 0 && !Number.isFinite(Number(x[field]))) return "некорректное число в поле " + field;
    }
    return null;
  }
  function reconcileFinanceNumbers(x) {
    const record = { ...x };
    const pairs = [["balanceBefore", "balanceBeforeRaw"], ["quantity", "quantityRaw"], ["balanceAfter", "balanceAfterRaw"], ["amount", "amountRaw"]];
    for (const [field, rawField] of pairs) {
      const parsed = parseAmount(x[rawField]);
      const present = x[field] !== null && x[field] !== void 0 && x[field] !== "";
      if (parsed !== null && !Number.isFinite(parsed)) {
        return { error: "некорректное значение в поле " + rawField };
      }
      if (present) {
        if (parsed === null || Number(x[field]) !== parsed) {
          return { error: `поле ${field} противоречит текстовому ${rawField}` };
        }
      } else if (parsed !== null) {
        record[field] = parsed;
      } else if (record[field] === void 0) {
        record[field] = null;
      }
    }
    return { value: record };
  }
  function validateImportLog2(entries) {
    if (entries === void 0 || entries === null) return { ok: true, value: [], errors: [] };
    if (!Array.isArray(entries)) return { ok: false, value: [], errors: ["Журнал изменений должен быть массивом"] };
    const value = [], errors = [], richIds = /* @__PURE__ */ new Set();
    entries.forEach((x, i) => {
      if (!x || typeof x !== "object") {
        errors.push(`Журнал изменений, запись ${i + 1}: не объект`);
        return;
      }
      if (!isNonEmptyString(x.type)) {
        errors.push(`Журнал изменений, запись ${i + 1}: пустой тип`);
        return;
      }
      if (!x.importedAt || !Number.isFinite(Date.parse(x.importedAt))) {
        errors.push(`Журнал изменений, запись ${i + 1}: некорректная дата`);
        return;
      }
      const action3 = x.action === void 0 ? "import" : String(x.action);
      if (!["import", "delete", "restore", "edit"].includes(action3)) {
        errors.push(`Журнал изменений, запись ${i + 1}: неизвестное действие`);
        return;
      }
      const counts = {};
      for (const field of ["total", "added", "duplicates", "errors"]) {
        const n2 = x[field] === void 0 ? 0 : Number(x[field]);
        if (!Number.isFinite(n2) || n2 < 0) {
          errors.push(`Журнал изменений, запись ${i + 1}: некорректное поле ${field}`);
          return;
        }
        counts[field] = n2;
      }
      const entry = { id: String(x.id || ""), type: x.type, importedAt: x.importedAt, action: action3, ...counts };
      if (x.detail !== void 0) {
        const d = x.detail;
        const fields = ["sessions", "finance", "accountCosts"];
        const kinds = ["import", "edit", "delete", "restore", "undo", "rollback", "cost", "snap", "manual"];
        const object = (v) => v && typeof v === "object" && !Array.isArray(v);
        const sig2 = (v) => typeof v === "string" && /^\d+:[a-f0-9]+:[a-f0-9]+$/.test(v);
        const id = (v) => typeof v === "string" && !!v;
        const validator = d?.field === "sessions" ? sessionRecordError3 : (r) => financeRecordError3(r) || reconcileFinanceNumbers(r).error;
        const validRows = (rows) => Array.isArray(rows) && rows.every((r) => !validator(r));
        const validMarks = (rows) => Array.isArray(rows) && rows.every((r) => object(r) && id(r.id) && sig2(r.sig));
        const validChanges = (rows) => Array.isArray(rows) && rows.every((r) => object(r) && !validator(r.before) && !validator(r.after) && r.before.id === r.after.id && sig2(r.sig));
        const validShape = (d2) => {
          const a = d2.added.length, r = d2.removed.length, c = d2.changed.length, k = d2.costs.length;
          const expected = ["import", "snap", "manual"].includes(d2.kind) ? "import" : ["delete", "rollback"].includes(d2.kind) ? "delete" : d2.kind === "restore" ? "restore" : "edit";
          if (action3 !== expected || d2.kind === "cost" && d2.field !== "accountCosts" || ["snap", "manual"].includes(d2.kind) && d2.field !== "finance") return false;
          if (["import", "snap", "manual", "restore"].includes(d2.kind)) return a > 0 && !r && !c && !k;
          if (["delete", "rollback"].includes(d2.kind)) return (r > 0 || d2.expired) && !a && !c && !k;
          if (d2.kind === "cost") return k > 0 && !a && !r && !c;
          return !a && !r && (c > 0 || k > 0);
        };
        const validCosts = (rows) => Array.isArray(rows) && rows.every((r) => object(r) && id(r.account) && [r.before, r.after].every((v) => v === null || object(v) && validateAccountCosts3({ [r.account]: v }).ok));
        if (!object(d) || !id(entry.id) || richIds.has(entry.id) || !fields.includes(d.field) || !kinds.includes(d.kind) || d.financeOrder !== void 0 && (d.field !== "finance" || !["delete", "rollback"].includes(d.kind) || !Array.isArray(d.financeOrder) || !d.financeOrder.every(id) || new Set(d.financeOrder).size !== d.financeOrder.length) || !validMarks(d.added) || !validRows(d.removed) || !validChanges(d.changed) || !validCosts(d.costs) || d.field === "accountCosts" && (d.added.length || d.removed.length || d.changed.length) || d.field !== "accountCosts" && d.costs.length || d.minutes !== void 0 && (!Number.isFinite(d.minutes) || d.minutes < 0 || d.field !== "sessions") || d.ref !== void 0 && (!id(d.ref) || d.ref === entry.id) || d.expired !== void 0 && typeof d.expired !== "boolean" || d.expired && (!["delete", "rollback"].includes(d.kind) || d.removed.length || d.pending) || d.pending !== void 0 && (!object(d.pending) || !sig2(d.pending.before) || !sig2(d.pending.after) || d.pending.before === d.pending.after) || (/* @__PURE__ */ new Set([...d.added.map((r) => r.id), ...d.removed.map((r) => r.id), ...d.changed.map((r) => r.before.id)])).size !== d.added.length + d.removed.length + d.changed.length || new Set(d.costs.map((r) => r.account)).size !== d.costs.length || !validShape(d)) {
          errors.push(`Журнал изменений, запись ${i + 1}: повреждены сведения об изменении`);
        } else {
          richIds.add(entry.id);
          entry.detail = {
            field: d.field,
            kind: d.kind,
            added: d.added,
            removed: d.removed,
            changed: d.changed,
            costs: d.costs,
            ...d.financeOrder ? { financeOrder: d.financeOrder } : {},
            ...d.minutes === void 0 ? {} : { minutes: d.minutes },
            ...d.ref ? { ref: d.ref } : {},
            ...d.expired ? { expired: true } : {},
            ...d.pending ? { pending: d.pending } : {}
          };
        }
      }
      value.push(entry);
    });
    return { ok: errors.length === 0, value, errors };
  }
  function ownValue(map, key2) {
    return map && Object.hasOwn(map, key2) ? map[key2] : void 0;
  }
  function validateAccountCosts3(input) {
    const errors = [], value = {};
    if (input === void 0 || input === null) return { ok: true, errors, value };
    if (typeof input !== "object" || Array.isArray(input)) {
      errors.push("Стоимость игр: ожидался объект по аккаунтам.");
      return { ok: false, errors, value };
    }
    for (const [account, raw] of Object.entries(input)) {
      const key2 = accountKey7(account);
      if (!key2 || !raw || typeof raw !== "object" || Array.isArray(raw)) {
        errors.push("Стоимость игр: некорректная запись аккаунта «" + account + "».");
        continue;
      }
      if (Object.hasOwn(value, key2)) {
        errors.push("Стоимость игр: аккаунт «" + account + "» указан повторно.");
        continue;
      }
      const entry = { accountCost: null, games: {} };
      if (raw.accountCost !== void 0 && raw.accountCost !== null && raw.accountCost !== "") {
        const n2 = Number(raw.accountCost);
        if (!Number.isFinite(n2) || n2 < 0) errors.push("Стоимость игр, аккаунт «" + account + "»: общая стоимость должна быть числом не меньше нуля.");
        else entry.accountCost = Math.round(n2 * 100) / 100;
      }
      if (raw.games !== void 0) {
        if (!raw.games || typeof raw.games !== "object" || Array.isArray(raw.games)) {
          errors.push("Стоимость игр, аккаунт «" + account + "»: поле games должно быть объектом.");
        } else {
          for (const [game, amount2] of Object.entries(raw.games)) {
            const gameId = gameKey6(game);
            const n2 = Number(amount2);
            if (!gameId) {
              errors.push("Стоимость игр, аккаунт «" + account + "»: некорректное название игры.");
            } else if (!Number.isFinite(n2) || n2 <= 0) {
              errors.push("Стоимость игры «" + game + "», аккаунт «" + account + "»: значение должно быть положительным числом.");
            } else if (Object.hasOwn(entry.games, gameId)) {
              errors.push("Стоимость игры «" + game + "», аккаунт «" + account + "»: после нормализации названия совпали с другой игрой.");
            } else {
              Object.defineProperty(entry.games, gameId, {
                value: Math.round(n2 * 100) / 100,
                enumerable: true,
                writable: true,
                configurable: true
              });
            }
          }
        }
      }
      if (entry.accountCost === null && !Object.keys(entry.games).length) continue;
      Object.defineProperty(value, key2, { value: entry, enumerable: true, writable: true, configurable: true });
    }
    return { ok: errors.length === 0, errors, value };
  }
  function validateBackup(data) {
    const errors = [];
    if (!data || typeof data !== "object" || Array.isArray(data)) return { ok: false, errors: ["Корень файла должен быть объектом."], value: null };
    if (data.format !== "rg-analytics-backup") errors.push("Неверный формат файла (ожидается rg-analytics-backup).");
    if (data.version !== 1) errors.push("Неподдерживаемая версия резервной копии (ожидается 1).");
    if (!Array.isArray(data.sessions)) errors.push("В файле нет массива sessions.");
    if (!Array.isArray(data.finance)) errors.push("В файле нет массива finance.");
    const log = validateImportLog2(data.importLog);
    if (!log.ok) errors.push(...log.errors.slice(0, 3));
    if (log.value.some((e) => e.detail?.pending)) errors.push("Резервная копия содержит незавершённое изменение.");
    if (Array.isArray(data.sessions)) {
      const seen = /* @__PURE__ */ new Set();
      data.sessions.forEach((x, i) => {
        const err = sessionRecordError3(x);
        if (err) {
          errors.push(`Сессия ${i + 1}: ${err}.`);
          return;
        }
        if (seen.has(x.id)) errors.push(`Сессия ${i + 1}: повторяется id «${x.id}».`);
        else seen.add(x.id);
      });
    }
    let finance = [];
    if (Array.isArray(data.finance)) {
      const seen = /* @__PURE__ */ new Set();
      data.finance.forEach((x, i) => {
        const err = financeRecordError3(x);
        if (err) {
          errors.push(`Финансовая операция ${i + 1}: ${err}.`);
          return;
        }
        if (seen.has(x.id)) errors.push(`Финансовая операция ${i + 1}: повторяется id «${x.id}».`);
        else seen.add(x.id);
        const reconciled = reconcileFinanceNumbers(x);
        if (reconciled.error) {
          errors.push(`Финансовая операция ${i + 1}: ${reconciled.error}.`);
          return;
        }
        finance.push(reconciled.value);
      });
    }
    const costs = validateAccountCosts3(data.accountCosts);
    if (!costs.ok) errors.push(...costs.errors.slice(0, 3));
    if (errors.length) return { ok: false, errors, value: null };
    return {
      ok: true,
      errors: [],
      value: {
        sessions: data.sessions.map((x) => ({ ...x, duration: Number(x.duration) })),
        finance,
        importLog: log.value,
        accountCosts: costs.value,
        exportedAt: typeof data.exportedAt === "string" ? data.exportedAt : null
      }
    };
  }
  return {
    TARIFF_RUB_PER_HOUR,
    MINUTES_PER_HOUR,
    RUB_PER_MINUTE: RUB_PER_MINUTE8,
    MAX_SESSION_MINUTES: MAX_SESSION_MINUTES2,
    incomeForMinutes: incomeForMinutes2,
    normalizeText,
    normalizeAccount: normalizeAccount4,
    accountKey: accountKey7,
    normalizeGame: normalizeGame4,
    gameKey: gameKey6,
    textKey,
    timestampKey: timestampKey3,
    sessionKey: sessionKey4,
    financeKey: financeKey4,
    parseAmount,
    accountTopupUsd: accountTopupUsd2,
    ownValue,
    validateAccountCosts: validateAccountCosts3,
    trimReportLine,
    parseDelimitedLine: parseDelimitedLine2,
    parseFinance: parseFinance4,
    parseBulk: parseBulk2,
    parseDateTime: parseDateTime8,
    formatDateTime: formatDateTime5,
    startOfDay,
    getPeriodRange: getPeriodRange6,
    isInPeriod: isInPeriod4,
    isInPreviousPeriod: isInPreviousPeriod3,
    dayKey: dayKey6,
    monthKey: monthKey5,
    buildMonthWindow: buildMonthWindow2,
    classifyBatch,
    isNonEmptyString,
    sessionRecordError: sessionRecordError3,
    financeRecordError: financeRecordError3,
    validateImportLog: validateImportLog2,
    validateBackup
  };
});

// core.js?v=12
var core = globalThis.RGCore || void 0;
if (!core) throw new Error("RGCore не загрузился");
var core_default = core;

// selectors.js?v=11
var { RUB_PER_MINUTE, accountKey, gameKey, normalizeAccount, financeKey, timestampKey, accountTopupUsd } = core_default;
function groupBy(list, keyFn) {
  const map = /* @__PURE__ */ new Map();
  list.forEach((item) => {
    const key2 = keyFn(item);
    if (!map.has(key2)) map.set(key2, []);
    map.get(key2).push(item);
  });
  return map;
}
function displayMap(list, keyFn, displayFn) {
  const map = /* @__PURE__ */ new Map();
  for (const item of list) {
    const key2 = keyFn(item);
    if (key2 && !map.has(key2)) map.set(key2, displayFn(item));
  }
  return map;
}
function buildAccountStats(sessions) {
  const accounts = groupBy(sessions, (x) => accountKey(x.account));
  const accountDisplay = displayMap(sessions, (x) => accountKey(x.account), (x) => normalizeAccount(x.account));
  return [...accounts].map(([key2, rows]) => {
    const minutes = rows.reduce((s, x) => s + Number(x.duration || 0), 0);
    const games = new Set(rows.map((x) => gameKey(x.game))).size;
    return [accountDisplay.get(key2) || normalizeAccount(rows[0]?.account || key2), {
      count: rows.length,
      minutes,
      income: minutes * RUB_PER_MINUTE,
      games
    }];
  }).sort((a, b) => b[1].minutes - a[1].minutes);
}
function countFinanceDuplicates(finance) {
  const counts = groupBy(finance, financeKey);
  return [...counts.values()].reduce((n2, rows) => n2 + Math.max(0, rows.length - 1), 0);
}
function buildAccountPayback(allGames, costData = {}) {
  const games = (allGames || []).map((game) => {
    const key2 = game.key || gameKey(game.name);
    const costNumber = Number(core_default.ownValue(costData?.games, key2));
    const cost2 = Number.isFinite(costNumber) && costNumber > 0 ? costNumber : null;
    const income2 = Number(game.income) || 0;
    return {
      ...game,
      key: key2,
      cost: cost2,
      income: income2,
      percent: cost2 === null ? null : income2 / cost2 * 100,
      remaining: cost2 === null ? null : Math.max(cost2 - income2, 0)
    };
  });
  const gameCostTotal = games.reduce((sum, game) => sum + (game.cost ?? 0), 0);
  const covered = games.filter((game) => game.cost !== null).length;
  const rawAccountCost = costData?.accountCost;
  const accountCostNumber = rawAccountCost === null || rawAccountCost === void 0 || rawAccountCost === "" ? NaN : Number(rawAccountCost);
  const accountCost = Number.isFinite(accountCostNumber) && accountCostNumber >= 0 ? accountCostNumber : null;
  const costSource = accountCost !== null ? "account" : gameCostTotal > 0 ? "games" : null;
  const counted = costSource === "account" ? games : games.filter((game) => game.cost !== null);
  const earned = counted.reduce((sum, game) => sum + game.income, 0);
  const allEarned = games.reduce((sum, game) => sum + game.income, 0);
  const cost = costSource === "account" ? accountCost : costSource === "games" ? gameCostTotal : null;
  const percent2 = cost === null || cost === 0 ? null : earned / cost * 100;
  return {
    games,
    accountCost,
    gameCostTotal,
    cost,
    costSource,
    earned,
    allEarned,
    percent: percent2,
    remaining: cost === null ? null : Math.max(cost - earned, 0),
    covered,
    total: games.length,
    partial: costSource === "games" && covered < games.length,
    fully: cost !== null && earned >= cost
  };
}
function steamWithdrawalUsd(row2) {
  const description = String(row2?.description || "");
  const fromDescription = accountTopupUsd(description);
  if (fromDescription) return fromDescription;
  if (!/пополнение\s+(?:баланса\s+)?steam/i.test(description)) return null;
  const amounts = [...description.matchAll(/(?:\$\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*\$)/g)].map((match) => Number(String(match[1] || match[2]).replace(",", "."))).filter(Number.isFinite);
  if (amounts.length) return amounts.reduce((sum, amount2) => sum + amount2, 0);
  if (/\$|usd/i.test(String(row2?.amountRaw || ""))) {
    const amount2 = Number(row2?.amount);
    if (Number.isFinite(amount2) && amount2 > 0) return amount2;
  }
  return null;
}
function amountCurrency(raw) {
  const text = String(raw ?? "").replace(/\s/g, "").toLowerCase();
  if (!text || text === "-") return null;
  if (text.includes("$") || text.includes("usd") || text.includes("долл")) return "USD";
  if (text.includes("₽") || text.includes("руб") || text.includes("rub")) return "RUB";
  return "";
}
function financeIssue(row2) {
  if (!row2) return "";
  const d = String(row2.description || "").trim(), raw = String(row2.amountRaw || "");
  const q = numeric(row2.quantity), a = numeric(row2.amount), b = numeric(row2.balanceBefore), z = numeric(row2.balanceAfter);
  const delta = b === null || z === null ? null : z - b;
  const transfer = /^перенос\s+времени\.?$/i.test(d), refund = /^(возврат|возвращение)\s+комиссии\.?$/i.test(d);
  const fee = /^(удержание|списание)\s+комиссии\.?$/i.test(d), steam = /пополнение\s+(?:аккаунта|(?:баланса\s+)?steam)/i.test(d);
  const card2 = /заявка\s+обработана/i.test(d) && !steam;
  const usd = amountCurrency(raw) === "USD";
  if ((fee || refund || transfer || d === SNAPSHOT) && a !== null)
    return "Сверьте единицы. В этой операции укажите количество минут без денежной суммы.";
  if (steam && a !== null && !usd && !steamWithdrawalUsd({ ...row2, amountRaw: "" }))
    return "Укажите сумму пополнения Steam в долларах.";
  if ([row2.balanceBeforeRaw, row2.quantityRaw, row2.balanceAfterRaw].some((v) => /₽|руб|rub|\$|usd|долл/i.test(v || "")) || /мин|min/i.test(raw) || usd && (!steam || /₽|руб|rub/i.test(raw)))
    return "Проверьте единицы. В балансах и количестве нужны минуты, для выплаты на карту — рубли, для Steam — доллары.";
  if (card2 && (a === null || a <= 0) || steam && (!steamWithdrawalUsd(row2) || a !== null && a <= 0) || (transfer || refund) && (q !== null && q <= 0 || delta !== null && delta < 0) || (steam || fee || card2) && delta > 0 || isManual(row2) && q < 0 || d === SNAPSHOT && q < 0)
    return "Сверьте знак, сумму и направление операции с отчётом RG.";
  return "";
}
function classifyFinanceOperation(row2) {
  if (financeIssue(row2)) return { kind: "ambiguous", amount: null };
  const amount2 = Number(row2?.amount);
  const usd = steamWithdrawalUsd(row2);
  if (usd !== null && usd > 0) return { kind: "steam", amount: usd };
  const description = String(row2?.description || "").replace(/\s+/g, " ").trim();
  if (/^заявка\s+обработана\.?$/i.test(description) && Number.isFinite(amount2) && amount2 > 0) {
    if (amountCurrency(row2?.amountRaw) === "USD") return { kind: "ambiguous", amount: null };
    return { kind: "card", amount: toKopecks(amount2) / 100 };
  }
  if (/заявка\s+обработана/i.test(description) || /пополнение\s+(?:аккаунта|(?:баланса\s+)?steam)/i.test(description)) {
    return { kind: "ambiguous", amount: null };
  }
  return { kind: "other", amount: null };
}
function toKopecks(rub) {
  const [digits, exponent = "0"] = String(rub).split("e");
  return Math.round(Number(digits + "e" + (Number(exponent) + 2)));
}
function cardPayout(grossRub) {
  if (!Number.isFinite(grossRub) || grossRub < 0) return null;
  const grossKop = toKopecks(grossRub);
  const feeKop = Math.round(grossKop * 3 / 100);
  return { feeKop, netKop: grossKop - feeKop };
}
var MANUAL_PREFIX = "gf-manual-";
var SNAPSHOT = "Снимок минут (сверка).";
var numeric = (v) => v != null && String(v).trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null;
var minuteQty = (r) => numeric(r.quantity) === null || financeIssue(r) ? null : Math.abs(Number(r.quantity));
var isManual = (r) => String(r.id || "").startsWith(MANUAL_PREFIX);
function financeKind(row2) {
  if (row2.description === SNAPSHOT) return financeIssue(row2) ? "ambiguous" : "snapshot";
  const op = classifyFinanceOperation(row2);
  if (op.kind !== "other") return op.kind;
  const d = String(row2.description || "").trim();
  if (/^перенос\s+времени\.?$/i.test(d)) return "transfer";
  if (/^(?:возврат|возвращение)\s+комиссии\.?$/i.test(d)) return "refund";
  if (/^(?:удержание|списание)\s+комиссии\.?$/i.test(d)) return "fee";
  return "other";
}
function buildFinanceLedger(sessions, finance) {
  const events = [];
  for (const s of sessions) {
    const date3 = timestampKey(s.startedAt), value = numeric(s.duration);
    if (date3 && value > 0) events.push({ date: date3, kind: "earned", value });
  }
  for (const row2 of finance) {
    const date3 = timestampKey(row2.timestamp);
    if (date3) events.push({ date: date3, kind: financeKind(row2), row: row2 });
  }
  events.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : Number(!!a.row) - Number(!!b.row));
  let minutes = sessions.length || finance.some((r) => isManual(r) && !financeIssue(r) && financeKind(r) !== "snapshot") ? 0 : null;
  const firstOp = events.find((e) => e.row && e.kind !== "snapshot" && !financeIssue(e.row));
  let main = firstOp && !isManual(firstOp.row) ? null : minutes === null ? null : 0, actualAt = null, actualMinutes = null, snapshot = null, mainAt = null, mainCalculated = false;
  const rows = [], daily = /* @__PURE__ */ new Map(), issues = [], invalid = [];
  const note2 = (event, text, manual = false) => {
    issues.push({ id: event.row?.id, message: text });
    (event.warnings ??= []).push(text);
    if (manual) invalid.push({ id: event.row.id, message: text });
  };
  const settle = (e, value) => {
    if (minutes === null || minutes + value < -1e-7) {
      note2(e, "Недостаточно подтверждённых накопленных минут.", isManual(e.row || {}));
      return false;
    }
    minutes = Math.max(0, minutes + value);
    return true;
  };
  const unknownMain = () => {
    main = null;
    mainAt = null;
    mainCalculated = false;
  };
  let earnedDay = null;
  const flushEarned = () => {
    if (earnedDay) {
      rows.push(earnedDay);
      earnedDay = null;
    }
  };
  for (const e of events) {
    const day = e.date.slice(0, 10);
    if (e.kind === "earned") {
      if (minutes !== null) minutes += e.value;
      if (earnedDay?.day !== day) flushEarned();
      if (!earnedDay) earnedDay = { kind: "earned", date: e.date, day, quantity: 0, count: 0, minutes, main };
      earnedDay.date = e.date;
      earnedDay.quantity += e.value;
      earnedDay.count++;
      earnedDay.minutes = minutes;
      earnedDay.main = main;
      daily.set(day, { date: e.date, value: minutes });
      continue;
    }
    flushEarned();
    const r = e.row, manual = isManual(r), q = minuteQty(r), before = numeric(r.balanceBefore), after = numeric(r.balanceAfter);
    const issue = financeIssue(r);
    if (issue) {
      note2(e, "Требуется сверка. " + issue);
      rows.push({ ...e, manual, quantity: null, amount: null, beforeMinutes: minutes, beforeMain: main, minutes, main, invalid: false });
      continue;
    }
    if (e.kind === "snapshot") {
      if (q !== null) snapshot = { value: q, date: e.date, expected: minutes, id: r.id };
      continue;
    }
    const op = classifyFinanceOperation(r), entry = { ...e, manual, quantity: q, amount: op.amount, beforeMinutes: minutes, beforeMain: main };
    if (manual) {
      if (e.kind === "transfer") {
        if (minutes === null || minutes < 1e3) note2(e, "Для перевода необходимо не менее 1 000 накопленных минут.", true);
        else if (q !== null && Math.abs(q - minutes) > 1e-7) {
          note2(e, "Количество минут в проведённом переводе отличается от начислений. Сверьте перевод с RG.", true);
          minutes = null;
          unknownMain();
        } else {
          entry.quantity = minutes;
          entry.feeMinutes = minutes * 0.1;
          entry.creditMinutes = minutes * 0.9;
          main = main === null ? null : main + entry.creditMinutes;
          if (main !== null) {
            mainAt = r.timestamp;
            mainCalculated = true;
          }
          minutes = 0;
        }
      } else if (e.kind === "card") {
        const debit = op.amount * 0.9 / RUB_PER_MINUTE;
        if (main === null || Math.round(main * RUB_PER_MINUTE / 0.9 * 100) < Math.round(op.amount * 100)) note2(e, "На счёте RG недостаточно подтверждённых средств для выплаты.", true);
        else {
          main = Math.max(0, main - debit);
          mainAt = r.timestamp;
          mainCalculated = true;
        }
      } else if (e.kind === "steam" || e.kind === "fee") {
        if (q === null || q <= 0) note2(e, "Не указано количество списанных минут.", true);
        else settle(e, -q);
      } else if (e.kind === "refund") {
        if (q === null || q <= 0) note2(e, "Не указано количество возвращённых минут.", true);
        else if (minutes === null) note2(e, "Накопленный остаток не известен.", true);
        else minutes += q;
      }
    } else {
      if (e.kind === "transfer") {
        const credit = q ?? (before !== null && after !== null && after >= before ? after - before : null);
        entry.creditMinutes = credit;
        entry.quantity = credit === null ? null : credit / 0.9;
        entry.feeMinutes = credit === null ? null : credit / 0.9 - credit;
        if (minutes !== null && credit !== null && Math.abs(minutes * 0.9 - credit) > 0.02) note2(e, "Перенос не совпадает с начислениями из доступных сессий; использован отчёт RG.");
        minutes = 0;
        if (credit === null) note2(e, "Сумма переноса неизвестна. Сверьте зачисление и остаток с отчётом RG.");
        if (after === null && credit === null) unknownMain();
        if (after === null && credit !== null) {
          main = before !== null ? before + credit : main === null ? null : main + credit;
          if (main !== null) {
            mainAt = r.timestamp;
            mainCalculated = true;
          }
        }
      } else if (["steam", "fee", "refund"].includes(e.kind) && after === null) {
        note2(e, "Источник списания или возврата не подтверждён балансом RG.");
        minutes = null;
        unknownMain();
      } else if (e.kind === "ambiguous") note2(e, "Не удалось однозначно определить валюту или вид выплаты.");
      if (after !== null) {
        main = after;
        actualAt = r.timestamp;
        actualMinutes = after;
        mainAt = r.timestamp;
        mainCalculated = false;
      }
      if (e.kind === "card" && after === null) note2(e, "В заявке нет нового остатка; последний баланс RG сохранён.");
    }
    if (e.kind === "card" && op.amount !== null) {
      const p = cardPayout(op.amount);
      entry.net = p.netKop / 100;
      entry.feeRub = p.feeKop / 100;
    }
    entry.minutes = minutes;
    entry.main = main;
    entry.warnings = e.warnings || [];
    entry.invalid = manual && invalid.at(-1)?.id === r.id;
    rows.push(entry);
    daily.set(day, { date: e.date, value: minutes });
  }
  flushEarned();
  const disputed = new Set(invalid.map((x) => x.id));
  const confirmed = finance.filter((r) => !disputed.has(r.id));
  return {
    confirmed,
    minutes,
    main,
    mainRub: main === null ? null : main * RUB_PER_MINUTE,
    mainGrossRub: main === null ? null : main * RUB_PER_MINUTE / 0.9,
    actualAt,
    actualMinutes,
    mainAt,
    mainCalculated,
    snapshot,
    rows,
    daily: [...daily.values()],
    issues,
    invalid
  };
}
function latest(rows) {
  let result = null, last = "";
  for (const row2 of rows) {
    const time3 = timestampKey(row2.timestamp) ?? "";
    if (time3 >= last) {
      last = time3;
      result = row2;
    }
  }
  return result;
}
function buildPayoutSummary(rows) {
  let withdrawnSteamUsd = 0, withdrawnCardCount = 0;
  let feeKop = 0, netKop = 0, ambiguousCount = 0;
  const withdrawals = [];
  for (const row2 of rows) {
    const op = classifyFinanceOperation(row2);
    if (op.kind === "card") {
      const payout = cardPayout(op.amount);
      withdrawnCardCount++;
      feeKop += payout.feeKop;
      netKop += payout.netKop;
    } else if (op.kind === "steam") {
      withdrawnSteamUsd += op.amount;
    } else {
      if (op.kind === "ambiguous") ambiguousCount++;
      continue;
    }
    withdrawals.push(row2);
  }
  return {
    withdrawnRub: (feeKop + netKop) / 100,
    withdrawnCardCount,
    withdrawnSteamUsd,
    ambiguousCount,
    withdrawnFeeRub: feeKop / 100,
    withdrawnNetRub: netKop / 100,
    withdrawnCount: withdrawals.length,
    withdrawnSteamCount: withdrawals.length - withdrawnCardCount,
    lastWithdrawalAt: latest(withdrawals)?.timestamp || null
  };
}

// ledger-db.js?v=1
var DB_NAME = "rentledger-ledger";
var STORE = "current";
var FIELDS = ["sessions", "finance", "importLog", "accountCosts"];
var MAX_BACKUP_BYTES = 128 * 1024 * 1024;
function checkBackupSize(bytes) {
  if (bytes > MAX_BACKUP_BYTES) throw new Error("Размер копии превышает " + MAX_BACKUP_BYTES / (1024 * 1024) + " МиБ. Данные не изменены.");
}
var envelopeBytes = JSON.stringify({
  format: "rg-analytics-backup",
  version: 1,
  exportedAt: "2000-01-01T00:00:00.000Z",
  sessions: 0,
  finance: 0,
  importLog: 0,
  accountCosts: 0
}).length - FIELDS.length;
function checkEncoded(strings) {
  if (envelopeBytes + strings.reduce((n2, s) => n2 + s.length * 3, 0) <= MAX_BACKUP_BYTES) return;
  const length = envelopeBytes + strings.reduce((n2, s) => n2 + s.length, 0);
  checkBackupSize(length);
  checkBackupSize(envelopeBytes + new Blob(strings).size);
}
function checkLedgerSize(data) {
  checkEncoded(FIELDS.map((field) => JSON.stringify(data[field])));
}
var RevisionConflict = class extends Error {
  constructor() {
    super("Данные изменились в другой вкладке. Повторите действие после обновления.");
  }
};
function open(factory) {
  return new Promise((resolve, reject) => {
    if (!factory) throw new Error("В браузере недоступна IndexedDB.");
    const request = factory.open(DB_NAME, 1);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(new Error("Закройте другие окна RentLedger и повторите открытие."));
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) return db.close();
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}
async function transact(factory, mode, run) {
  const db = await open(factory);
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      let result, failure;
      const abort = (error2) => {
        failure = error2;
        tx.abort();
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure || tx.error || new Error("Запись в IndexedDB прервана."));
      try {
        run(tx.objectStore(STORE), (value) => {
          result = value;
        }, abort);
      } catch (error2) {
        abort(error2);
      }
    });
  } finally {
    db.close();
  }
}
function validHead(head2) {
  return head2 && head2.schema === 1 && typeof head2.revision === "string" && head2.revision && typeof head2.originId === "string" && head2.originId && typeof head2.legacyRevision === "string";
}
function ledgerDatabase(factory = globalThis.indexedDB) {
  return {
    read() {
      return transact(factory, "readonly", (store, done, abort) => {
        const head2 = store.get("head");
        const parts = FIELDS.map((field) => store.get(field));
        const count2 = store.count();
        count2.onsuccess = () => {
          if (!count2.result) return done(null);
          try {
            if (!validHead(head2.result) || parts.some((p) => typeof p.result !== "string")) {
              throw new Error("База IndexedDB прочитана не полностью.");
            }
            const data = Object.fromEntries(FIELDS.map((field, i) => [field, JSON.parse(parts[i].result)]));
            done({ head: head2.result, data });
          } catch (error2) {
            abort(error2);
          }
        };
      });
    },
    revision() {
      return transact(factory, "readonly", (store, done, abort) => {
        const req = store.get("head");
        req.onsuccess = () => validHead(req.result) ? done(req.result) : abort(new Error("Не найдена ревизия базы IndexedDB."));
      });
    },
    // expected === null is valid only for a completely empty database.
    write(expected, head2, changes2) {
      if (!validHead(head2)) throw new Error("Неверная ревизия.");
      const fields = FIELDS.filter((field) => Object.hasOwn(changes2, field));
      if (!fields.length || !expected && fields.length !== FIELDS.length) throw new Error("Неполная запись.");
      const encoded = fields.map((field) => [field, JSON.stringify(changes2[field])]);
      const missing = FIELDS.filter((field) => !Object.hasOwn(changes2, field));
      return transact(factory, "readwrite", (store, done, abort) => {
        const unchanged = missing.map((field) => store.get(field));
        const req = expected ? store.get("head") : store.count();
        req.onsuccess = () => {
          const old = req.result;
          if (expected ? !validHead(old) || old.revision !== expected.revision || old.originId !== expected.originId || head2.originId !== old.originId : old !== 0) {
            return abort(new RevisionConflict());
          }
          try {
            checkEncoded([...encoded.map(([, json]) => json), ...unchanged.map((r) => r.result)]);
            for (const [field, json] of encoded) store.put(json, field);
            store.put(head2, "head");
            for (const [field, json] of encoded) {
              const check2 = store.get(field);
              check2.onsuccess = () => {
                if (check2.result !== json) abort(new Error("Данные не прошли проверку после записи."));
              };
            }
            done(head2);
          } catch (error2) {
            abort(error2);
          }
        };
      });
    }
  };
}

// store.js?v=13
var { validateImportLog, validateAccountCosts, sessionRecordError, financeRecordError } = core_default;
var STORAGE_KEY = "rg-analytics-demo-sessions";
var FINANCE_STORAGE_KEY = "rg-analytics-demo-finance";
var IMPORT_LOG_KEY = "rg-analytics-import-log";
var ACCOUNT_COSTS_KEY = "rg-analytics-account-costs";
var LAST_BACKUP_KEY = "rg-analytics-last-backup";
var REVISION_KEY = "rg-analytics-revision";
var RESTORE_JOURNAL_KEY = "rg-analytics-restore-journal";
var QUARANTINE_PREFIX = "rg-analytics-quarantine-";
var QUARANTINE_KINDS = ["sessions", "finance", "import-log", "account-costs"];
var QUARANTINE_LABELS = { sessions: "Сессии", finance: "Финансовые операции", "import-log": "Журнал изменений", "account-costs": "Стоимость игр" };
var ACCOUNT_STORAGE_KEYS = [STORAGE_KEY, FINANCE_STORAGE_KEY, IMPORT_LOG_KEY, ACCOUNT_COSTS_KEY, REVISION_KEY];
var state = {
  sessions: [],
  finance: [],
  importLog: [],
  accountCosts: {},
  storageWarnings: [],
  revision: "0"
};
var savedSessionsSnapshot = "[]";
var savedFinanceSnapshot = "[]";
var reportStorageProblem = (message) => console.error(message);
var reportStorageConflict = null;
var readFailureKeys = /* @__PURE__ */ new Set();
var storageBlocked = false;
var localLockQueue = Promise.resolve();
var LOCK_KEY = "rg-analytics-storage-lock";
var pendingQuarantine = /* @__PURE__ */ new Map();
function setStorageProblemHandler(handler) {
  reportStorageProblem = handler;
}
function setStorageConflictHandler(handler) {
  reportStorageConflict = handler;
}
function pause(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
async function withLocalStorageLease(task) {
  const owner = Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
  for (; ; ) {
    let current = null;
    try {
      current = JSON.parse(localStorage.getItem(LOCK_KEY) || "null");
    } catch (error2) {
    }
    if (!current || !Number.isFinite(Number(current.expires)) || Number(current.expires) < Date.now()) {
      try {
        localStorage.setItem(LOCK_KEY, JSON.stringify({ owner, expires: Date.now() + 5e3 }));
      } catch {
        return localQueue(task);
      }
      await pause(12 + Math.random() * 15);
      let confirmed = null;
      try {
        confirmed = JSON.parse(localStorage.getItem(LOCK_KEY) || "null");
      } catch (error2) {
      }
      if (confirmed && confirmed.owner === owner) {
        try {
          return await task();
        } finally {
          try {
            const latestLease = JSON.parse(localStorage.getItem(LOCK_KEY) || "null");
            if (latestLease && latestLease.owner === owner) localStorage.removeItem(LOCK_KEY);
          } catch (error2) {
          }
        }
      }
    }
    await pause(20 + Math.random() * 25);
  }
}
function withStorageLock(task) {
  if (typeof navigator !== "undefined" && navigator.locks && typeof navigator.locks.request === "function") {
    return navigator.locks.request("rg-analytics-storage", task);
  }
  if (typeof window !== "undefined" && typeof document !== "undefined") {
    return withLocalStorageLease(task);
  }
  return localQueue(task);
}
function localQueue(task) {
  const run = localLockQueue.then(task, task);
  localLockQueue = run.catch(() => {
  });
  return run;
}
function isStorageBlocked() {
  return storageBlocked || readFailureKeys.size > 0;
}
function safeGet(key2, warnings) {
  try {
    return localStorage.getItem(key2);
  } catch (error2) {
    readFailureKeys.add(key2);
    const message = "Нет доступа к локальному хранилищу: " + (error2.message || error2);
    if (Array.isArray(warnings)) {
      if (!warnings.includes(message)) warnings.push(message);
    } else reportStorageProblem(message);
    return null;
  }
}
function readQuarantine(kind) {
  try {
    const raw = localStorage.getItem(QUARANTINE_PREFIX + kind);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error2) {
    return [];
  }
}
function quarantineRaw(kind, raw, warnings) {
  if (raw === null || raw === void 0) return true;
  try {
    const entries = readQuarantine(kind);
    entries.push({ savedAt: (/* @__PURE__ */ new Date()).toISOString(), raw: String(raw) });
    if (entries.length > 20) entries.splice(0, entries.length - 20);
    localStorage.setItem(QUARANTINE_PREFIX + kind, JSON.stringify(entries));
    pendingQuarantine.delete(kind);
    return true;
  } catch (error2) {
    pendingQuarantine.set(kind, String(raw));
    const message = QUARANTINE_LABELS[kind] + ": не удалось сохранить исходные данные в карантин. Обычное сохранение этих данных остановлено — освободите место в браузере или скачайте резервную копию.";
    if (Array.isArray(warnings)) {
      if (!warnings.includes(message)) warnings.push(message);
    } else reportStorageProblem(message);
    return false;
  }
}
function flushPendingQuarantine(kind) {
  const raw = pendingQuarantine.get(kind);
  if (raw === void 0) return true;
  return quarantineRaw(kind, raw);
}
function getQuarantineEntries() {
  const result = {};
  for (const kind of QUARANTINE_KINDS) {
    const entries = readQuarantine(kind);
    if (entries.length) result[kind] = entries;
  }
  return result;
}
function writeRaw(key2, value) {
  try {
    localStorage.setItem(key2, value);
    return true;
  } catch (error2) {
    reportStorageProblem("Не удалось сохранить данные: " + (error2.message || error2));
    return false;
  }
}
function loadStoredImportLog(warnings) {
  const raw = safeGet(IMPORT_LOG_KEY, warnings);
  if (raw === null) return [];
  try {
    const parsed = JSON.parse(raw);
    const check2 = validateImportLog(parsed);
    if (!check2.ok) {
      warnings.push("Журнал изменений: повреждённые записи исключены");
      quarantineRaw("import-log", raw, warnings);
      return check2.value || [];
    }
    return check2.value;
  } catch (error2) {
    warnings.push("Журнал изменений: повреждённый JSON");
    quarantineRaw("import-log", raw, warnings);
    return [];
  }
}
function loadStoredAccountCosts(warnings) {
  const raw = safeGet(ACCOUNT_COSTS_KEY, warnings);
  if (raw === null) return {};
  try {
    const check2 = validateAccountCosts(JSON.parse(raw));
    if (!check2.ok) {
      warnings.push("Стоимость игр: некорректные записи исключены");
      quarantineRaw("account-costs", raw, warnings);
    }
    return check2.value;
  } catch (error2) {
    warnings.push("Стоимость игр: повреждённый JSON, данные не загружены");
    quarantineRaw("account-costs", raw, warnings);
    return {};
  }
}
function loadStoredArray(key2, label, validator, warnings, kind) {
  const raw = safeGet(key2, warnings);
  if (raw === null) return [];
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error2) {
    warnings.push(label + ": повреждённый JSON, данные не загружены");
    quarantineRaw(kind, raw, warnings);
    return [];
  }
  if (!Array.isArray(parsed)) {
    warnings.push(label + ": ожидался массив, данные не загружены");
    quarantineRaw(kind, raw, warnings);
    return [];
  }
  const good = [];
  let skipped = 0;
  for (const item of parsed) {
    if (validator(item)) skipped++;
    else good.push(item);
  }
  if (skipped) {
    warnings.push(label + ": пропущено некорректных записей — " + skipped);
    quarantineRaw(kind, raw, warnings);
  }
  return good;
}
function dedupeById(records, label, warnings, raw, kind) {
  const seen = /* @__PURE__ */ new Set(), result = [];
  let dropped = 0;
  for (const record of records) {
    const id = String(record.id);
    if (seen.has(id)) {
      dropped++;
      continue;
    }
    seen.add(id);
    result.push(record);
  }
  if (dropped) {
    warnings.push(label + ": пропущено записей с повторяющимся id — " + dropped);
    quarantineRaw(kind, raw, warnings);
  }
  return result;
}
function restoreValue(key2, value) {
  try {
    value === null ? localStorage.removeItem(key2) : localStorage.setItem(key2, value);
    return true;
  } catch (error2) {
    return false;
  }
}
function restoreAll(previous) {
  const results = [
    restoreValue(STORAGE_KEY, previous.sessions),
    restoreValue(FINANCE_STORAGE_KEY, previous.finance),
    restoreValue(IMPORT_LOG_KEY, previous.log),
    restoreValue(ACCOUNT_COSTS_KEY, previous.accountCosts ?? null),
    restoreValue(LAST_BACKUP_KEY, previous.backup)
  ];
  if (Object.hasOwn(previous, "revision")) results.push(restoreValue(REVISION_KEY, previous.revision));
  return results.every(Boolean);
}
function validRestoreJournal(journal) {
  if (!journal || typeof journal !== "object" || typeof journal.committed !== "boolean") return false;
  if (journal.committed === true) return true;
  const previous = journal.previous;
  if (!previous || typeof previous !== "object") return false;
  for (const field of ["sessions", "finance", "log", "backup"]) {
    if (!(previous[field] === null || typeof previous[field] === "string")) return false;
  }
  for (const field of ["accountCosts", "revision"]) {
    if (previous[field] !== void 0 && previous[field] !== null && typeof previous[field] !== "string") return false;
  }
  return true;
}
function recoverInterruptedRestore(warnings) {
  const raw = safeGet(RESTORE_JOURNAL_KEY, warnings);
  if (!raw) return readFailureKeys.has(RESTORE_JOURNAL_KEY) ? "blocked" : "ok";
  let journal;
  try {
    journal = JSON.parse(raw);
  } catch (error2) {
    warnings.push("Найден повреждённый журнал восстановления — проверьте данные");
    return "blocked";
  }
  if (!validRestoreJournal(journal)) {
    warnings.push("Найден повреждённый журнал восстановления — проверьте данные");
    return "blocked";
  }
  if (journal.committed === true) {
    try {
      localStorage.removeItem(RESTORE_JOURNAL_KEY);
    } catch (error2) {
      warnings.push("Не удалось очистить журнал восстановления — изменение данных остановлено до перезагрузки");
      return "blocked";
    }
    warnings.push("Восстановление из копии было завершено, журнал очищен");
    return "ok";
  }
  if (restoreAll(journal.previous)) {
    try {
      localStorage.removeItem(RESTORE_JOURNAL_KEY);
    } catch (error2) {
      warnings.push("Не удалось очистить журнал отката — изменение данных остановлено до перезагрузки");
      return "blocked";
    }
    warnings.push("Обнаружено прерванное восстановление — данные возвращены к предыдущему состоянию");
    return "ok";
  } else {
    warnings.push("Не удалось автоматически откатить прерванное восстановление — проверьте данные");
    return "blocked";
  }
}
function loadLegacyState() {
  const warnings = [];
  readFailureKeys.clear();
  storageBlocked = false;
  pendingQuarantine.clear();
  const restoreStatus = recoverInterruptedRestore(warnings);
  state.importLog = loadStoredImportLog(warnings);
  state.accountCosts = loadStoredAccountCosts(warnings);
  let finance = loadStoredArray(FINANCE_STORAGE_KEY, "Финансовые операции", financeRecordError, warnings, "finance");
  let sessions = loadStoredArray(STORAGE_KEY, "Сессии", sessionRecordError, warnings, "sessions");
  if (!readFailureKeys.has(FINANCE_STORAGE_KEY)) finance = dedupeById(finance, "Финансовые операции", warnings, safeGet(FINANCE_STORAGE_KEY, warnings), "finance");
  if (!readFailureKeys.has(STORAGE_KEY)) sessions = dedupeById(sessions, "Сессии", warnings, safeGet(STORAGE_KEY, warnings), "sessions");
  state.finance = finance;
  state.sessions = sessions;
  const revision = safeGet(REVISION_KEY, warnings);
  if (revision !== null) state.revision = revision;
  const blocked = restoreStatus === "blocked" || readFailureKeys.size > 0;
  storageBlocked = blocked;
  if (!blocked) {
    state.revision = revision || "0";
    savedSessionsSnapshot = JSON.stringify(state.sessions);
    savedFinanceSnapshot = JSON.stringify(state.finance);
    recoverHistory(warnings);
  } else {
    warnings.push("Локальные данные прочитаны не полностью. Сохранение и экспорт остановлены до успешной перезагрузки.");
  }
  state.storageWarnings = warnings;
  return warnings;
}
var ledger = null;
var head = null;
var MIGRATION_KEY = "rl-ledger-origin-v1";
var SIGNAL_KEY = "rl-ledger-change-v1";
ACCOUNT_STORAGE_KEYS.push(MIGRATION_KEY, SIGNAL_KEY);
var newRevision = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
var storageMessage = (error2) => error2?.name === "QuotaExceededError" ? "Недостаточно места в хранилище браузера. Изменения не сохранены." : error2?.message || "Ошибка локального хранилища.";
function blockStorage(error2) {
  storageBlocked = true;
  const message = storageMessage(error2) + " Запись остановлена. В резервных копиях можно проверить IndexedDB и скачать её данные отдельно.";
  state.storageWarnings = [message];
  return state.storageWarnings;
}
function validateLedger(data) {
  if (!Array.isArray(data.importLog) || !data.accountCosts || Array.isArray(data.accountCosts) || typeof data.accountCosts !== "object") {
    throw new Error("Не найдены журнал или данные о затратах.");
  }
  const check2 = core_default.validateBackup({ ...data, format: "rg-analytics-backup", version: 1 });
  if (!check2.ok) throw new Error("Проверка данных не пройдена. " + check2.errors.slice(0, 2).join(" "));
  data.finance = check2.value.finance;
}
async function readRecoveryLedger() {
  if (!ledger || !isStorageBlocked()) throw new Error("Аварийный экспорт недоступен.");
  const record = await ledger.read();
  if (!record) throw new Error("Сохранённая база IndexedDB не найдена.");
  validateLedger(record.data);
  const current = await ledger.revision();
  if (current.originId !== record.head.originId || current.revision !== record.head.revision) {
    throw new RevisionConflict();
  }
  return record.data;
}
function legacyUnchanged(meta) {
  return (localStorage.getItem(REVISION_KEY) || "0") === meta.legacyRevision && localStorage.getItem(RESTORE_JOURNAL_KEY) === null;
}
async function loadLedger(factory) {
  storageBlocked = true;
  try {
    ledger = ledgerDatabase(factory);
    let record = await ledger.read();
    const marker = localStorage.getItem(MIGRATION_KEY);
    let warnings = [];
    if (!record) {
      if (marker !== null || head) throw new Error("Основная база IndexedDB не найдена. Старая копия не загружена.");
      warnings = loadLegacyState();
      if (isStorageBlocked() || pendingQuarantine.size) {
        return blockStorage(new Error(warnings.join(" ") || "Не удалось прочитать исходную базу."));
      }
      storageBlocked = true;
      const { sessions, finance, importLog, accountCosts, revision } = state;
      const data2 = { sessions, finance, importLog, accountCosts };
      validateLedger(data2);
      const initial = { schema: 1, originId: newRevision(), legacyRevision: revision, revision };
      try {
        await ledger.write(null, initial, data2);
      } catch (error2) {
        if (!(error2 instanceof RevisionConflict)) throw error2;
      }
      record = await ledger.read();
      if (!record) throw new Error("Не удалось проверить перенос в IndexedDB.");
    }
    const { head: meta, data } = record;
    if (marker !== null && marker !== meta.originId) throw new Error("Открыта другая база IndexedDB.");
    validateLedger(data);
    if (!legacyUnchanged(meta)) throw new Error("Данные изменены в старой версии RentLedger. Закройте её и проверьте копии обеих версий.");
    if (marker === null) localStorage.setItem(MIGRATION_KEY, meta.originId);
    head = meta;
    readFailureKeys.clear();
    pendingQuarantine.clear();
    Object.assign(state, data, { revision: meta.revision, storageWarnings: warnings });
    savedSessionsSnapshot = savedFinanceSnapshot = "[]";
    storageBlocked = false;
    await expireHistory();
    return state.storageWarnings;
  } catch (error2) {
    return blockStorage(error2);
  }
}
function loadState(factory) {
  return typeof window !== "undefined" || factory || ledger ? loadLedger(factory) : loadLegacyState();
}
function conflict() {
  if (reportStorageConflict) reportStorageConflict();
  else reportStorageProblem("Данные изменены в другой вкладке — обновите страницу.");
  return false;
}
async function verifyRevision() {
  if (!checkRevision()) return false;
  if (!ledger) return true;
  try {
    const current = await ledger.revision();
    return current.originId === head.originId && current.revision === state.revision || conflict();
  } catch (error2) {
    reportStorageProblem(blockStorage(error2)[0]);
    return false;
  }
}
async function commitLedger(changes2, expectedRevision = state.revision, snapshot) {
  if (isStorageBlocked() || !checkRevision()) throw new Error("Сохранение недоступно. Проверьте актуальные данные.");
  const next = { ...head, revision: newRevision() };
  if (snapshot?.token) {
    next.snapshotToken = snapshot.token;
    next.snapshotStage = snapshot.stage;
  }
  try {
    await ledger.write({ ...head, revision: expectedRevision }, next, changes2);
  } catch (error2) {
    if (error2 instanceof RevisionConflict) conflict();
    throw error2;
  }
  head = next;
  Object.assign(state, changes2, { revision: next.revision });
  try {
    localStorage.setItem(SIGNAL_KEY, next.revision);
  } catch {
  }
  return true;
}
async function saveLedgerChange(changes2, result, expectedRevision, snapshot) {
  try {
    await commitLedger(changes2, expectedRevision, snapshot);
    return result;
  } catch (error2) {
    reportStorageProblem(storageMessage(error2));
    return false;
  }
}
function currentRevision() {
  try {
    return localStorage.getItem(REVISION_KEY) || "0";
  } catch (error2) {
    reportStorageProblem("Не удалось проверить ревизию локальных данных: " + (error2.message || error2));
    return null;
  }
}
function bumpRevision() {
  const next = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  try {
    localStorage.setItem(REVISION_KEY, next);
    state.revision = next;
    return true;
  } catch (error2) {
    reportStorageProblem("Не удалось сохранить ревизию локальных данных: " + (error2.message || error2));
    return false;
  }
}
function checkRevision() {
  if (ledger) {
    if (isStorageBlocked() || !head) return false;
    try {
      if (localStorage.getItem(MIGRATION_KEY) !== head.originId || !legacyUnchanged(head)) {
        throw new Error("Изменилась исходная база. Проверьте данные в других окнах RentLedger.");
      }
      return true;
    } catch (error2) {
      reportStorageProblem(blockStorage(error2)[0]);
      return false;
    }
  }
  if (safeGet(RESTORE_JOURNAL_KEY) !== null || readFailureKeys.has(RESTORE_JOURNAL_KEY)) {
    storageBlocked = true;
    reportStorageProblem("Не завершено восстановление данных. Перезагрузите страницу перед продолжением.");
    return false;
  }
  const current = currentRevision();
  if (current !== null && state.revision === current) return true;
  if (reportStorageConflict) reportStorageConflict();
  else reportStorageProblem("Данные изменены в другой вкладке — обновите страницу.");
  return false;
}
function saveSessions() {
  if (ledger) throw new Error("Для IndexedDB требуется запись вместе с журналом.");
  const restore = () => {
    try {
      state.sessions = JSON.parse(savedSessionsSnapshot);
    } catch (error2) {
    }
  };
  if (isStorageBlocked()) {
    reportStorageProblem("Сохранение сессий остановлено: локальные данные прочитаны не полностью — перезагрузите страницу.");
    restore();
    return false;
  }
  if (!flushPendingQuarantine("sessions")) {
    restore();
    return false;
  }
  if (!checkRevision()) {
    restore();
    return false;
  }
  if (!bumpRevision()) {
    restore();
    return false;
  }
  const json = JSON.stringify(state.sessions);
  try {
    localStorage.setItem(STORAGE_KEY, json);
    savedSessionsSnapshot = json;
    return true;
  } catch (error2) {
    reportStorageProblem("Не удалось сохранить сессии: " + (error2.message || error2));
    restore();
    return false;
  }
}
function saveFinance() {
  if (ledger) throw new Error("Для IndexedDB требуется запись вместе с журналом.");
  const restore = () => {
    try {
      state.finance = JSON.parse(savedFinanceSnapshot);
    } catch (error2) {
    }
  };
  if (isStorageBlocked()) {
    reportStorageProblem("Сохранение финансов остановлено: локальные данные прочитаны не полностью — перезагрузите страницу.");
    restore();
    return false;
  }
  if (!flushPendingQuarantine("finance")) {
    restore();
    return false;
  }
  if (!checkRevision()) {
    restore();
    return false;
  }
  if (!bumpRevision()) {
    restore();
    return false;
  }
  const json = JSON.stringify(state.finance);
  try {
    localStorage.setItem(FINANCE_STORAGE_KEY, json);
    savedFinanceSnapshot = json;
    return true;
  } catch (error2) {
    reportStorageProblem("Не удалось сохранить финансовые операции: " + (error2.message || error2));
    restore();
    return false;
  }
}
function saveAccountCosts(next) {
  if (ledger) throw new Error("Для IndexedDB требуется запись вместе с журналом.");
  if (isStorageBlocked()) {
    reportStorageProblem("Сохранение стоимости остановлено: локальные данные прочитаны не полностью — перезагрузите страницу.");
    return false;
  }
  if (!flushPendingQuarantine("account-costs")) return false;
  if (!checkRevision()) return false;
  const json = JSON.stringify(next);
  if (!bumpRevision()) return false;
  if (!writeRaw(ACCOUNT_COSTS_KEY, json)) return false;
  state.accountCosts = next;
  return true;
}
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort().filter((k) => value[k] !== void 0).map((k) => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  return JSON.stringify(value);
}
function historySignature(value) {
  const raw = canonical(value);
  let a = 2166136261, b = 5381;
  for (let i = 0; i < raw.length; i++) {
    a = Math.imul(a ^ raw.charCodeAt(i), 16777619);
    b = Math.imul(b, 33) ^ raw.charCodeAt(i);
  }
  return raw.length + ":" + (a >>> 0).toString(16) + ":" + (b >>> 0).toString(16);
}
var TRASH_TTL = 30 * 24 * 60 * 60 * 1e3;
var retainHistory = (log) => {
  let legacy = 0;
  return log.filter((e) => e.detail || ++legacy <= 100);
};
var isTrash = (e) => ["delete", "rollback"].includes(e.detail?.kind);
function pruneHistory(log, now) {
  return log.map((e) => isTrash(e) && !e.detail.pending && !e.detail.expired && now >= Date.parse(e.importedAt) + TRASH_TTL ? { ...e, detail: { ...e.detail, removed: [], financeOrder: void 0, expired: true } } : e);
}
function historyForBackup(log = state.importLog, now = Date.now()) {
  return pruneHistory(log, now);
}
function persistHistory(log) {
  if (!flushPendingQuarantine("import-log") || !writeRaw(IMPORT_LOG_KEY, JSON.stringify(log))) return false;
  state.importLog = log;
  return true;
}
function expireHistory(now = Date.now()) {
  if (isStorageBlocked() || !checkRevision()) return false;
  const next = pruneHistory(state.importLog, now);
  if (next.every((e, i) => e === state.importLog[i])) return true;
  if (ledger) return saveLedgerChange({ importLog: next }, true);
  return bumpRevision() && persistHistory(next);
}
function recoverHistory(warnings) {
  if (pendingQuarantine.has("import-log")) return;
  const pending2 = state.importLog.filter((e) => e.detail?.pending);
  if (pending2.length > 1 || pending2.length && warnings.length) {
    storageBlocked = true;
    warnings.push("Не удалось проверить прерванное изменение. Сохранение остановлено.");
    return;
  }
  let next = state.importLog;
  if (pending2.length) {
    const e = pending2[0], d = e.detail, actual = historySignature(state[d.field]);
    if (actual === d.pending.after) {
      const { pending: _, ...detail } = d;
      next = next.map((x) => x === e ? { ...e, detail } : x);
    } else if (actual === d.pending.before) next = next.filter((x) => x !== e);
    else {
      storageBlocked = true;
      warnings.push("Прерванное изменение не совпадает с текущими данными. Сохранение остановлено.");
      return;
    }
    warnings.push("Журнал прерванного изменения восстановлен.");
  }
  next = pruneHistory(next, Date.now());
  if (next.length !== state.importLog.length || !next.every((e, i) => e === state.importLog[i])) {
    if (!bumpRevision() || !persistHistory(next)) {
      storageBlocked = true;
      warnings.push("Не удалось завершить восстановление журнала. Перезагрузите страницу.");
    }
  }
}
function saveHistoryChange(field, next, options = {}) {
  if (!["sessions", "finance", "accountCosts"].includes(field) || isStorageBlocked() || !checkRevision()) return false;
  if (options.expectedRevision !== void 0 && options.expectedRevision !== state.revision) return conflict();
  const before = state[field], kind = options.kind;
  if (options.ref && (state.importLog.some((e) => e.detail?.ref === options.ref) || !state.importLog.some((e) => e.id === options.ref && !e.detail?.pending && !e.detail?.expired && (!isTrash(e) || Date.now() < Date.parse(e.importedAt) + TRASH_TTL)))) return false;
  const beforeSig = historySignature(before), afterSig = historySignature(next);
  if (beforeSig === afterSig) return field === "accountCosts" ? { noop: true } : false;
  const added = [], removed = [], changed = [], costs = [];
  if (field === "accountCosts") {
    if (!validateAccountCosts(next).ok) return false;
    for (const account of /* @__PURE__ */ new Set([...Object.keys(before), ...Object.keys(next)])) {
      const a = core_default.ownValue(before, account) ?? null, b = core_default.ownValue(next, account) ?? null;
      if (historySignature(a) !== historySignature(b)) costs.push({ account, before: a, after: b });
    }
  } else {
    const old = new Map(before.map((r) => [r.id, r])), newer = new Map(next.map((r) => [r.id, r]));
    if (newer.size !== next.length) return false;
    for (const r of next) {
      if (!old.has(r.id)) {
        if ((field === "sessions" ? sessionRecordError : financeRecordError)(r)) return false;
        added.push({ id: r.id, sig: historySignature(r) });
      } else if (historySignature(old.get(r.id)) !== historySignature(r)) changed.push({ before: old.get(r.id), after: r, sig: historySignature(r) });
    }
    for (const r of before) if (!newer.has(r.id)) removed.push(r);
  }
  const action3 = ["import", "snap", "manual"].includes(kind) ? "import" : ["delete", "rollback"].includes(kind) ? "delete" : kind === "restore" ? "restore" : "edit";
  const count2 = added.length + removed.length + changed.length + costs.length;
  const beforeIds = new Set(field === "sessions" ? before.map((r) => r.id) : []);
  const minutes = field === "sessions" && ["import", "delete", "rollback"].includes(kind) ? (kind === "import" ? next.filter((r) => !beforeIds.has(r.id)) : removed).reduce((n2, r) => n2 + Number(r.duration), 0) : null;
  const order = {};
  if (field === "finance" && removed.length) {
    const affected = new Set(removed.map((r) => core_default.timestampKey(r.timestamp)));
    const groups = /* @__PURE__ */ new Map();
    for (const row2 of before) {
      const time3 = core_default.timestampKey(row2.timestamp);
      if (!affected.has(time3)) continue;
      if (!groups.has(time3)) groups.set(time3, []);
      groups.get(time3).push(row2.id);
    }
    const ties = [...groups.values()].filter((ids) => ids.length > 1).flat();
    if (ties.length) order.financeOrder = ties;
  }
  const entry = {
    id: globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2),
    type: options.type || (field === "sessions" ? "Сессия" : field === "finance" ? "Финансы" : "Стоимость игр"),
    importedAt: (/* @__PURE__ */ new Date()).toISOString(),
    action: action3,
    total: options.total ?? count2,
    added: added.length,
    duplicates: options.duplicates ?? 0,
    errors: options.errors ?? 0,
    detail: { field, kind, added, removed, changed, costs, ...order, ...minutes === null ? {} : { minutes }, ...options.ref ? { ref: options.ref } : {}, pending: { before: beforeSig, after: afterSig } }
  };
  if (!validateImportLog([entry]).ok) return false;
  const previous = pruneHistory(state.importLog, Date.now());
  if (ledger) {
    const { pending: _2, ...detail2 } = entry.detail;
    const committed2 = { ...entry, detail: detail2 };
    return saveLedgerChange({ [field]: next, importLog: retainHistory([committed2, ...previous]) }, committed2, options.expectedRevision, options.snapshot);
  }
  if (!bumpRevision() || !persistHistory(retainHistory([entry, ...previous]))) return false;
  let saved;
  if (field === "accountCosts") saved = saveAccountCosts(next);
  else {
    state[field] = next;
    saved = field === "sessions" ? saveSessions() : saveFinance();
  }
  if (!saved) {
    if (state.importLog[0]?.id === entry.id && checkRevision() && !persistHistory(previous)) storageBlocked = true;
    return false;
  }
  const { pending: _, ...detail } = entry.detail, committed = { ...entry, detail };
  if (!persistHistory([committed, ...state.importLog.slice(1)])) {
    storageBlocked = true;
    reportStorageProblem("Данные сохранены. Для завершения журнала перезагрузите страницу.");
  }
  return committed;
}
function replaceFromBackup(next, exportedAt, { preserveBackup = false, snapshot, expectedRevision } = {}) {
  const nextLog = pruneHistory(next.importLog, Date.now());
  if (isStorageBlocked()) throw new Error("Локальные данные прочитаны не полностью — восстановление отменено. Перезагрузите страницу.");
  if (ledger) {
    const data = { sessions: next.sessions, finance: next.finance, importLog: nextLog, accountCosts: next.accountCosts || {} };
    validateLedger(data);
    return commitLedger(data, expectedRevision, snapshot).then(() => {
      if (!preserveBackup && !markBackupExported(exportedAt || (/* @__PURE__ */ new Date()).toISOString())) {
        reportStorageProblem("Копия восстановлена, но не удалось обновить отметку времени.");
      }
    });
  }
  for (const kind of QUARANTINE_KINDS) {
    if (!flushPendingQuarantine(kind)) throw new Error("Не удалось сохранить карантин исходных данных — восстановление отменено.");
  }
  let previous;
  try {
    previous = {
      sessions: localStorage.getItem(STORAGE_KEY),
      finance: localStorage.getItem(FINANCE_STORAGE_KEY),
      log: localStorage.getItem(IMPORT_LOG_KEY),
      accountCosts: localStorage.getItem(ACCOUNT_COSTS_KEY),
      backup: localStorage.getItem(LAST_BACKUP_KEY),
      revision: localStorage.getItem(REVISION_KEY)
    };
  } catch (error2) {
    throw new Error("Нет доступа к локальному хранилищу: " + (error2.message || error2));
  }
  if (!checkRevision()) throw new Error("Данные изменены в другой вкладке — восстановление отменено.");
  try {
    localStorage.setItem(RESTORE_JOURNAL_KEY, JSON.stringify({ previous, committed: false }));
  } catch (error2) {
    throw new Error("Не удалось начать восстановление: " + (error2.message || error2));
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next.sessions));
    localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(next.finance));
    localStorage.setItem(IMPORT_LOG_KEY, JSON.stringify(nextLog));
    localStorage.setItem(ACCOUNT_COSTS_KEY, JSON.stringify(next.accountCosts || {}));
    if (!preserveBackup) localStorage.setItem(LAST_BACKUP_KEY, exportedAt || (/* @__PURE__ */ new Date()).toISOString());
    for (const [key2, value] of [[STORAGE_KEY, next.sessions], [FINANCE_STORAGE_KEY, next.finance], [IMPORT_LOG_KEY, nextLog], [ACCOUNT_COSTS_KEY, next.accountCosts || {}]]) {
      if (localStorage.getItem(key2) !== JSON.stringify(value)) throw new Error("Проверка сохранённых данных не пройдена.");
    }
    if (!bumpRevision()) throw new Error("Не удалось сохранить ревизию восстановленных данных.");
    localStorage.setItem(RESTORE_JOURNAL_KEY, JSON.stringify({ previous, committed: true }));
    try {
      localStorage.removeItem(RESTORE_JOURNAL_KEY);
    } catch (error2) {
    }
  } catch (error2) {
    if (restoreAll(previous)) {
      state.revision = previous.revision || "0";
      try {
        localStorage.removeItem(RESTORE_JOURNAL_KEY);
      } catch {
        storageBlocked = true;
        throw new Error("Данные возвращены, но журнал отката остался. Перезагрузите страницу перед продолжением.");
      }
      throw new Error("Не удалось сохранить восстановленные данные: " + (error2.message || error2));
    }
    storageBlocked = true;
    throw new Error("Восстановление не удалось, и автоматический откат тоже. Сохранение остановлено до перезагрузки.");
  }
  state.sessions = next.sessions;
  state.finance = next.finance;
  state.importLog = nextLog;
  state.accountCosts = next.accountCosts || {};
  savedSessionsSnapshot = JSON.stringify(state.sessions);
  savedFinanceSnapshot = JSON.stringify(state.finance);
}
function getLastBackupStamp() {
  try {
    return localStorage.getItem(LAST_BACKUP_KEY);
  } catch (error2) {
    return null;
  }
}
function markBackupExported(stamp = (/* @__PURE__ */ new Date()).toISOString()) {
  try {
    localStorage.setItem(LAST_BACKUP_KEY, stamp);
    return true;
  } catch (e) {
    return false;
  }
}

// views/finance-model.js?v=4
var { timestampKey: timestampKey2, dayKey, getPeriodRange, parseFinance } = core_default;
var orderIssue = "Неясен порядок операций с одинаковым временем. Сверьте строки с отчётом RG или выберите проверенную полную копию.";
function orderFinanceRows(rows, currentIds, sourceIds) {
  const index = /* @__PURE__ */ new Map(), groups = /* @__PURE__ */ new Map();
  for (const [i, row2] of rows.entries()) {
    const time3 = timestampKey2(row2.timestamp);
    if (!groups.has(time3)) groups.set(time3, { slots: [], left: [], right: [] });
    const group2 = groups.get(time3);
    group2.slots.push(i);
    index.set(row2.id, { group: group2, row: row2 });
  }
  for (const id of currentIds) index.get(id)?.group.left.push(id);
  for (const id of sourceIds) index.get(id)?.group.right.push(id);
  const merged = rows.slice();
  for (const { slots, left: left2, right: right2 } of groups.values()) {
    if (slots.length < 2) continue;
    const a = new Set(left2), b = new Set(right2);
    let i = 0, j = 0;
    for (const slot of slots) {
      const x = left2[i], y = right2[j];
      let id;
      if (x !== void 0 && x === y) {
        id = x;
        i++;
        j++;
      } else if (x !== void 0 && !b.has(x) && (y === void 0 || a.has(y))) {
        id = x;
        i++;
      } else if (y !== void 0 && !a.has(y) && (x === void 0 || b.has(x))) {
        id = y;
        j++;
      } else return null;
      merged[slot] = index.get(id).row;
    }
  }
  return merged;
}
var descriptions = { transfer: "Перенос времени.", card: "Заявка обработана.", steam: "Пополнение Steam", fee: "Удержание комиссии.", refund: "Возврат комиссии.", snapshot: SNAPSHOT };
var operationLabels = { earned: "Начисления", transfer: "Перевод на счёт RG", card: "Вывод на карту", steam: "Пополнение Steam", fee: "Удержание комиссии", refund: "Возврат комиссии", ambiguous: "Требует проверки", other: "Операция RG", snapshot: "Сверка минут" };
function manualOverlap(a, b) {
  if (!isManual(a) && !isManual(b)) return false;
  const time3 = timestampKey2(a.timestamp);
  if (!time3 || time3 !== timestampKey2(b.timestamp)) return false;
  const kind = financeKind(a);
  if (kind !== financeKind(b) || ["other", "ambiguous", "snapshot"].includes(kind)) return false;
  if (kind === "transfer") return true;
  if (kind === "card" || kind === "steam") return classifyFinanceOperation(a).amount === classifyFinanceOperation(b).amount;
  return minuteQty(a) !== null && minuteQty(a) === minuteQty(b);
}
function manualOverlapCheck(existing) {
  const manual = /* @__PURE__ */ new Map();
  for (const row2 of existing) if (isManual(row2)) {
    const time3 = timestampKey2(row2.timestamp);
    if (!manual.has(time3)) manual.set(time3, []);
    manual.get(time3).push(row2);
  }
  return (row2) => manual.size > 0 && !!manual.get(timestampKey2(row2.timestamp))?.some((saved) => manualOverlap(saved, row2));
}
function createManualFinance({ kind, timestamp, amount: amount2 = "", quantity = "", id }, now = /* @__PURE__ */ new Date()) {
  const date3 = timestampKey2(timestamp), current = dayKey(now) + " " + now.toTimeString().slice(0, 8);
  if (!Object.hasOwn(descriptions, kind) || !date3 || date3 > current) return { error: "Укажите существующую дату и время, не позднее текущего момента." };
  const parse = (v, decimals, max) => {
    const s = String(v).trim().replace(/\s/g, "").replace(",", ".");
    const pattern = decimals ? /^\d{1,9}(?:\.\d{1,2})?$/ : /^\d{1,9}$/;
    return pattern.test(s) && Number(s) <= max ? Number(s) : null;
  };
  const cash3 = parse(amount2, true, 999999999), mins4 = parse(quantity, true, 999999999);
  if (["card", "steam"].includes(kind) && !(cash3 > 0)) return { error: "Укажите положительную сумму с точностью до двух знаков." };
  if (["steam", "fee", "refund"].includes(kind) && !(mins4 > 0)) return { error: "Укажите положительное количество минут." };
  if (kind === "snapshot" && mins4 === null) return { error: "Укажите остаток минут: ноль или положительное число." };
  const q = ["steam", "fee", "refund", "snapshot"].includes(kind) ? mins4 + " мин." : "-";
  const sum = kind === "card" ? cash3 + " руб." : kind === "steam" ? cash3 + " $" : "-";
  const result = parseFinance([String(timestamp).replace("T", " "), descriptions[kind], "-", q, "-", sum].join(" | "));
  if (result.errors.length || result.records.length !== 1) return { error: "Не удалось распознать операцию." };
  return { row: { ...result.records[0], id: id || MANUAL_PREFIX + crypto.randomUUID() } };
}
function transferChangeIssue(before, after, editingId) {
  const amounts = new Map(before.rows.filter((e) => e.manual && e.kind === "transfer" && !e.invalid && e.row.id !== editingId).map((e) => [e.row.id, e.creditMinutes]));
  const changed = after.rows.find((e) => e.kind === "transfer" && amounts.has(e.row.id) && (e.invalid || Math.abs(amounts.get(e.row.id) - e.creditMinutes) > 1e-7));
  return changed ? "Изменится сумма проведённого перевода от " + core_default.formatDateTime(changed.row.timestamp, true) + ". Сверьте перевод с RG перед изменением истории." : null;
}
function financialChangeIssue(before, after, { compareTransfers = true } = {}) {
  const key2 = (x) => JSON.stringify([x.id, x.message]);
  const existing = new Set(before.invalid.map(key2));
  const introduced = after.invalid.find((x) => !existing.has(key2(x)));
  return introduced ? introduced.message + " Проверьте связанные операции в финансах." : compareTransfers ? transferChangeIssue(before, after) : null;
}
function sessionMutationIssue(before, after, finance) {
  if (!finance.some(isManual)) return null;
  return financialChangeIssue(buildFinanceLedger(before, finance), buildFinanceLedger(after, finance));
}
function graphiteBalance(sessions, finance, book = buildFinanceLedger(sessions, finance)) {
  if (book.mainAt === null || book.main === null) return { balanceMinutes: null, balanceRub: null, balanceAt: null, balanceFeeRub: null, balanceNetRub: null };
  const rub = book.mainGrossRub, payout = cardPayout(rub);
  return {
    balanceMinutes: book.main,
    balanceRub: rub,
    balanceAt: book.mainAt,
    balanceFeeRub: payout ? payout.feeKop / 100 : null,
    balanceNetRub: payout ? payout.netKop / 100 : null,
    calculated: book.mainCalculated
  };
}
function inFinancePeriod(timestamp, range) {
  const day = timestampKey2(timestamp)?.slice(0, 10);
  return !!day && (!range.start || day >= dayKey(range.start) && day < dayKey(range.end));
}
function financePeriod(ledger2, finance, mode, now = /* @__PURE__ */ new Date()) {
  const range = getPeriodRange(mode, now);
  const rows = ledger2.rows.filter((r) => inFinancePeriod(r.date, range));
  const payouts = buildPayoutSummary(ledger2.confirmed.filter((r) => inFinancePeriod(r.timestamp, range)));
  const points = ledger2.daily.filter((p) => inFinancePeriod(p.date, range));
  const day = (p) => Date.parse(p.date.slice(0, 10));
  const span = points.length ? day(points.at(-1)) - day(points[0]) : 0;
  const unit = span > 3653 * 864e5 ? "year" : span > 90 * 864e5 ? "month" : "day";
  const buckets = /* @__PURE__ */ new Map(), length = unit === "year" ? 4 : unit === "month" ? 7 : 10;
  for (const p of points) buckets.set(p.date.slice(0, length), p);
  return { rows, payouts, points: [...buckets.values()], unit };
}
function ledgerPage(rows, tab, filter, page2, size = 7) {
  let list = rows.slice().reverse();
  if (tab === "overview") {
    const operations = list.filter((r) => r.kind !== "earned");
    list = (operations.length ? operations : list).slice(0, 3);
  } else if (tab === "payouts") list = list.filter((r) => ["card", "steam"].includes(r.kind));
  else if (filter !== "all") list = list.filter((r) => filter === "fees" ? ["fee", "refund", "card", "transfer"].includes(r.kind) : filter === "ambiguous" ? r.kind === "ambiguous" || !!r.warnings?.length : r.kind === filter);
  const last = Math.max(0, Math.ceil(list.length / size) - 1), index = Math.max(0, Math.min(last, page2));
  return { visible: list.slice(index * size, (index + 1) * size), total: list.length, page: index, last, size };
}

// views/backup-storage.js?v=3
var DB = "rentledger-import-snapshots";
var STORE2 = "timeline";
var MANUAL = "manual";
var SNAPSHOT_LIMIT = 5;
var SNAPSHOT_NAMES = { "before-import": "Перед импортом", "before-undo": "Перед отменой импорта", "before-restore": "Перед возвратом записей", "before-recovery": "Перед восстановлением", "before-delete": "Перед удалением сессии", "before-finance-edit": "Перед правкой операции" };
function backupPayload(source2 = state, now = /* @__PURE__ */ new Date()) {
  return { format: "rg-analytics-backup", version: 1, exportedAt: now.toISOString(), sessions: source2.sessions, finance: source2.finance, importLog: historyForBackup(source2.importLog, now.getTime()), accountCosts: source2.accountCosts };
}
function snapshotPayload(stage, source2 = state, now = /* @__PURE__ */ new Date()) {
  if (!Object.hasOwn(SNAPSHOT_NAMES, stage)) throw new Error("Неизвестный вид снимка.");
  return { stage, createdAt: now.toISOString(), backup: backupPayload(source2, now) };
}
async function database(factory = globalThis.indexedDB) {
  if (!factory) throw new Error("В браузере недоступно локальное хранилище снимков.");
  return new Promise((resolve, reject) => {
    const req = factory.open(DB, 2);
    let interrupted = false;
    req.onupgradeneeded = () => {
      const db = req.result, tx = req.transaction;
      const dest = db.createObjectStore(STORE2, { keyPath: "id", autoIncrement: true });
      db.createObjectStore(MANUAL);
      if (db.objectStoreNames.contains("snapshots")) {
        const old = tx.objectStore("snapshots").getAll();
        old.onsuccess = () => {
          for (const entry of old.result.sort((a, b) => a.createdAt.localeCompare(b.createdAt))) dest.add(entry);
          db.deleteObjectStore("snapshots");
        };
      }
    };
    req.onsuccess = () => {
      if (interrupted) req.result.close();
      else {
        req.result.onversionchange = () => req.result.close();
        resolve(req.result);
      }
    };
    req.onerror = () => reject(req.error || new Error("Не удалось открыть хранилище снимков."));
    req.onblocked = () => {
      interrupted = true;
      reject(new Error("Хранилище снимков занято другой вкладкой."));
    };
  });
}
async function transaction(store, mode, operation, factory) {
  const db = await database(factory);
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(store === STORE2 ? [STORE2, MANUAL] : store, mode);
      let value;
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(tx.error || new Error("Транзакция снимка прервана."));
      tx.onerror = () => reject(tx.error || new Error("Не удалось прочитать или сохранить снимок."));
      try {
        operation(tx.objectStore(store), (v) => {
          value = v;
        }, tx.objectStore(MANUAL));
      } catch (error2) {
        tx.abort();
        reject(error2);
      }
    });
  } finally {
    db.close();
  }
}
var pending = (factory) => transaction(MANUAL, "readonly", (store, done) => {
  const req = store.get("pending");
  req.onsuccess = () => done(req.result);
}, factory);
function append(store, entry, done) {
  const req = store.add(entry);
  req.onsuccess = () => {
    const keys = store.getAllKeys();
    keys.onsuccess = () => {
      for (const key2 of keys.result.slice(0, -SNAPSHOT_LIMIT)) store.delete(key2);
      done(req.result);
    };
  };
}
async function settleSnapshot(factory = globalThis.indexedDB) {
  const meta = await pending(factory);
  if (!meta) return;
  const head2 = await ledgerDatabase(factory).revision();
  if (head2.originId !== meta.originId || head2.snapshotToken !== meta.token) return meta;
  await transaction(STORE2, "readwrite", (store, done, manual) => {
    const marker = manual.get("pending");
    marker.onsuccess = () => {
      if (marker.result?.token !== meta.token) return;
      const body = manual.get("pending-body");
      body.onsuccess = () => {
        if (!body.result) {
          store.transaction.abort();
          return;
        }
        append(store, { ...body.result, stage: head2.snapshotStage || meta.stage }, done);
        manual.delete("pending");
        manual.delete("pending-body");
      };
    };
  }, factory);
}
async function prepareSnapshot(stage, factory = globalThis.indexedDB) {
  if (isStorageBlocked()) throw new Error("Локальные данные прочитаны не полностью.");
  const previous = await settleSnapshot(factory);
  const { originId, revision } = await ledgerDatabase(factory).revision();
  if (revision !== state.revision) throw new Error("Данные изменились. Повторите проверку.");
  const reuse = previous?.originId === originId && previous.revision === revision;
  if (reuse) return { ...previous, stage };
  const entry = snapshotPayload(stage);
  if (!core_default.validateBackup(entry.backup).ok) throw new Error("Исходные данные не прошли проверку снимка.");
  const meta = { originId, revision, stage, token: crypto.randomUUID() };
  return transaction(MANUAL, "readwrite", (store, done) => {
    const marker = store.get("pending");
    marker.onsuccess = () => {
      if (marker.result?.token !== previous?.token) {
        store.transaction.abort();
        return;
      }
      store.put(entry, "pending-body");
      store.put(meta, "pending");
      done(meta);
    };
  }, factory);
}
async function snapshotSummaries(factory = globalThis.indexedDB) {
  await settleSnapshot(factory).catch(() => {
  });
  return transaction(STORE2, "readonly", (store, done) => {
    const items = [], req = store.openCursor(null, "prev");
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return done(items);
      const { id, stage, createdAt, backup } = cursor.value;
      items.push({ id, stage, createdAt, sessions: backup?.sessions?.length || 0, finance: backup?.finance?.length || 0 });
      cursor.continue();
    };
  }, factory);
}
async function readSnapshot(id, factory = globalThis.indexedDB) {
  await settleSnapshot(factory).catch(() => {
  });
  return transaction(STORE2, "readonly", (store, done) => {
    const req = store.get(Number(id));
    req.onsuccess = () => done(req.result || null);
  }, factory);
}
function readManualBackup(factory = globalThis.indexedDB) {
  return transaction(MANUAL, "readonly", (store, done) => {
    const req = store.get("latest");
    req.onsuccess = () => done(req.result || null);
  }, factory);
}
function saveManualBackup(backup, factory = globalThis.indexedDB) {
  return transaction(MANUAL, "readwrite", (store) => store.put(backup, "latest"), factory);
}

// views/backup-model.js?v=3
var same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b) || historySignature(a) === historySignature(b);
var key = (r) => r.id;
var countCosts = (c) => Object.values(c || {}).reduce((n2, r) => n2 + (r.accountCost != null ? 1 : 0) + Object.keys(r.games || {}).length, 0);
function planBackup(current, source2, mode = "merge", { checkLedger = true } = {}) {
  const incoming = core_default.validateBackup(source2), base = core_default.validateBackup(current);
  if (!incoming.ok || !base.ok) return { error: "Проверка копии не пройдена: " + (incoming.ok ? base.errors : incoming.errors).slice(0, 3).join(" ") };
  if (!["merge", "replace"].includes(mode)) return { error: "Неизвестный способ восстановления." };
  const a = base.value, b = incoming.value;
  let overlap = 0;
  if (mode === "merge") for (const [x, y, semanticKey] of [[a.sessions, b.sessions, core_default.sessionKey], [a.finance, b.finance, core_default.financeKey]]) {
    const currentIds = new Set(x.map(key)), incomingIds = new Set(y.map(key));
    const unmatched = new Set(x.filter((r) => !incomingIds.has(r.id)).map(semanticKey));
    const byTime = /* @__PURE__ */ new Map();
    const checkManual = x === a.finance && (x.some(isManual) || y.some(isManual));
    const remember = (r) => {
      const time3 = core_default.timestampKey(r.timestamp);
      const group2 = byTime.get(time3) || [];
      group2.push(r);
      byTime.set(time3, group2);
    };
    if (checkManual) x.forEach(remember);
    for (const r of y) if (!currentIds.has(r.id)) {
      if (unmatched.has(semanticKey(r)) || checkManual && byTime.get(core_default.timestampKey(r.timestamp))?.some((other) => manualOverlap(other, r))) overlap++;
      if (checkManual) remember(r);
    }
  }
  const stats = { added: 0, removed: 0, changed: 0, kept: 0 }, lines = [], details = [];
  const pick = (old, next2, label) => {
    const detail = (kind) => {
      if (details.length < 50) details.push({ label, kind });
    };
    if (old === void 0) {
      if (next2 !== void 0) {
        stats.added++;
        detail("Добавится");
      }
      return next2;
    }
    if (next2 === void 0) {
      if (mode === "replace") {
        stats.removed++;
        detail("Удалится");
        return void 0;
      }
      return old;
    }
    if (same(old, next2)) return old;
    if (mode === "merge") {
      stats.kept++;
      detail("Останется текущая версия");
      return old;
    }
    stats.changed++;
    detail("Заменится");
    return next2;
  };
  function rows(label, x, y, ordered = false) {
    const before = new Map(x.map((r) => [key(r), r])), after = new Map(y.map((r) => [key(r), r]));
    const result = [];
    for (const id of /* @__PURE__ */ new Set([...before.keys(), ...after.keys()])) {
      const record = before.get(id) || after.get(id);
      const desc = label === "Сессии" ? record.account + " · " + record.game + " · " + record.startedAt : record.description + " · " + record.timestamp;
      const r = pick(before.get(id), after.get(id), desc);
      if (r !== void 0) result.push(r);
    }
    lines.push([label, x.length, y.length, result.length]);
    if (mode === "replace") {
      const commonBefore = ordered ? x.filter((r) => after.has(r.id)) : [];
      const commonAfter = ordered ? y.filter((r) => before.has(r.id)) : [];
      if (commonBefore.some((r, i) => r.id !== commonAfter[i].id)) {
        stats.changed++;
        if (details.length < 50) details.push({ label: "Порядок финансовых операций", kind: "Как в копии" });
      }
      return y;
    }
    return result;
  }
  const sessions = rows("Сессии", a.sessions, b.sessions);
  const combined = rows("Операции", a.finance, b.finance, true);
  const retainedTimes = new Map(combined.map((r) => [r.id, core_default.timestampKey(r.timestamp)]));
  const incomingOrder = b.finance.filter((r) => retainedTimes.get(r.id) === core_default.timestampKey(r.timestamp)).map(key);
  const finance = mode === "replace" ? combined : orderFinanceRows(combined, a.finance.map(key), incomingOrder);
  if (!finance && !overlap) return { error: orderIssue };
  if (!finance) return { error: "Найдены совпадающие записи с разными ID. " + orderIssue };
  const accountCosts = /* @__PURE__ */ Object.create(null);
  for (const account of /* @__PURE__ */ new Set([...Object.keys(a.accountCosts), ...Object.keys(b.accountCosts)])) {
    const x = core_default.ownValue(a.accountCosts, account) || {}, y = core_default.ownValue(b.accountCosts, account) || {}, games = /* @__PURE__ */ Object.create(null);
    const accountCost = pick(x.accountCost ?? void 0, y.accountCost ?? void 0, account + " · Стоимость аккаунта") ?? null;
    for (const g of /* @__PURE__ */ new Set([...Object.keys(x.games || {}), ...Object.keys(y.games || {})])) {
      const v = pick(core_default.ownValue(x.games, g), core_default.ownValue(y.games, g), account + " · " + g);
      if (v !== void 0) games[g] = v;
    }
    if (accountCost !== null || Object.keys(games).length) accountCosts[account] = { accountCost, games };
  }
  lines.push(["Вложения", countCosts(a.accountCosts), countCosts(b.accountCosts), countCosts(accountCosts)]);
  lines.push(["Снимки минут", a.finance.filter((r) => financeKind(r) === "snapshot").length, b.finance.filter((r) => financeKind(r) === "snapshot").length, finance.filter((r) => financeKind(r) === "snapshot").length]);
  const importLog = a.importLog.slice(), seen = new Set(importLog.map((e) => e.id || historySignature(e)));
  for (const e of b.importLog) {
    const id = e.id || historySignature(e);
    if (!seen.has(id)) {
      seen.add(id);
      importLog.push(e);
    }
  }
  importLog.sort((x, y) => Date.parse(y.importedAt) - Date.parse(x.importedAt));
  const next = { ...current, sessions, finance, accountCosts, importLog };
  const verified = core_default.validateBackup(next);
  if (!verified.ok) return { error: "Результат не прошёл проверку: " + verified.errors.slice(0, 3).join(" ") };
  const historyAdded = importLog.length - a.importLog.length;
  lines.push(["Журнал действий", a.importLog.length, b.importLog.length, importLog.length]);
  let error2 = overlap ? "Найдены совпадающие записи с разными ID (" + overlap + "). Объединение может задвоить доход или операции. Используйте проверенную полную замену либо согласуйте записи отдельно." : "";
  let warning = "";
  if (checkLedger && !error2 && (a.finance.some(isManual) || finance.some(isManual))) {
    const trial = buildFinanceLedger(sessions, finance);
    const baseBook = buildFinanceLedger(a.sessions, a.finance);
    const issue = financialChangeIssue(baseBook, trial, { compareTransfers: mode === "merge" });
    if (mode === "replace" && trial.invalid.length && trial.rows.every((e) => !e.invalid || ["card", "steam"].includes(e.kind))) {
      warning = "Спорные ручные выплаты (" + trial.invalid.length + ") сохранятся для сверки и не войдут в подтверждённые итоги.";
    } else if (issue) error2 = "После восстановления нарушится порядок финансовых операций. " + issue;
    if (!error2 && mode === "merge" && b.finance.some(isManual)) {
      error2 = transferChangeIssue(buildFinanceLedger(b.sessions, b.finance), trial) || "";
    }
  }
  const disputed = finance.filter(financeIssue).length;
  if (disputed) warning += (warning ? " " : "") + "Операций для сверки: " + disputed + ". Исходные записи сохранятся без участия в расчётах.";
  return { next: verified.value, stats, lines, details, total: stats.added + stats.removed + stats.changed, historyAdded, warning, error: error2 };
}
function backupChangeCount(current, baseline) {
  const plan = planBackup(baseline, current, "replace", { checkLedger: false });
  return plan.next ? plan.total || plan.historyAdded : null;
}
function reminderStatus({ base, current, stamp, days = 7, changes: changes2 = 50, now = Date.now() }) {
  const hasData = current.sessions.length || current.finance.length || Object.keys(current.accountCosts || {}).length || current.importLog.length;
  if (!base) return { count: null, warning: !!hasData };
  const count2 = backupChangeCount(current, base);
  const time3 = Date.parse(stamp || base.exportedAt);
  return { count: count2, warning: count2 === null ? !!hasData : count2 > 0 && (!Number.isFinite(time3) || now - time3 >= days * 864e5 || count2 >= changes2) };
}
async function restoreGraphiteBackup({ source: source2, mode, expectedRevision }, snapshot = prepareSnapshot) {
  return withStorageLock(async () => {
    if (isStorageBlocked() || state.revision !== expectedRevision || !await verifyRevision()) return { error: "Данные изменились. Проверьте копию повторно.", stale: true };
    const plan = planBackup(backupPayload(), source2, mode);
    if (plan.error || !(plan.total || plan.historyAdded)) return { error: plan.error || "Данные совпадают." };
    try {
      checkLedgerSize(backupPayload(plan.next));
    } catch (error2) {
      return { error: error2.message };
    }
    let staged;
    try {
      staged = await snapshot("before-recovery");
    } catch (error2) {
      return { error: "Не удалось создать снимок. Восстановление остановлено. " + error2.message };
    }
    if (state.revision !== expectedRevision || !await verifyRevision()) return { error: "Данные изменились. Восстановление остановлено.", stale: true };
    try {
      await replaceFromBackup(plan.next, null, { preserveBackup: true, snapshot: staged, expectedRevision });
      if (staged?.token) await settleSnapshot().catch(() => {
      });
      return { ok: true, plan };
    } catch (error2) {
      return { error: error2.message };
    }
  });
}

// views/history-model.js?v=4
var deletion = (e) => ["delete", "rollback"].includes(e.detail?.kind);
var historyKind = (e) => e.detail?.kind || e.action;
var historyResolved = (e, log) => log.some((x) => !x.detail?.pending && x.detail?.ref === e.id);
var trashDeadline = (e) => Date.parse(e.importedAt) + TRASH_TTL;
function isTrashed(e, log, now = Date.now()) {
  return deletion(e) && !e.detail.pending && !e.detail.expired && e.detail.removed.length > 0 && now < trashDeadline(e) && !historyResolved(e, log);
}
function historyList(log, tab = "all", now = Date.now()) {
  const resolved = new Set(log.filter((e) => !e.detail?.pending && e.detail?.ref).map((e) => e.detail.ref));
  return log.filter((e) => !e.detail?.pending && (tab === "bin" ? deletion(e) && !e.detail.expired && e.detail.removed.length > 0 && now < trashDeadline(e) && !resolved.has(e.id) : tab === "imports" ? ["import", "rollback"].includes(historyKind(e)) : true)).sort((a, b) => Date.parse(b.importedAt) - Date.parse(a.importedAt));
}
function historyGroups(entries) {
  const groups = /* @__PURE__ */ new Map();
  for (const e of entries) {
    const at = new Date(e.importedAt), month = at.getFullYear() + "-" + String(at.getMonth() + 1).padStart(2, "0"), day = month + "-" + String(at.getDate()).padStart(2, "0");
    if (!groups.has(month)) groups.set(month, { key: month, at, count: 0, days: /* @__PURE__ */ new Map() });
    const group2 = groups.get(month);
    group2.count++;
    if (!group2.days.has(day)) group2.days.set(day, { key: day, at, entries: [] });
    group2.days.get(day).entries.push(e);
  }
  return [...groups.values()].map((g) => ({ ...g, days: [...g.days.values()] }));
}
var error = (message) => ({ error: message });
var later = () => error("После этой операции данные изменились. Сначала проверьте более поздние изменения.");
var sig = historySignature;
function financeHistoryIssue(sessions, before, after, nextSessions = sessions) {
  if (!before.some(isManual) && !after.some(isManual)) return null;
  return financialChangeIssue(buildFinanceLedger(sessions, before), buildFinanceLedger(nextSessions, after));
}
function planHistoryAction(entry, source2 = state, now = Date.now()) {
  const { importLog: log, sessions, finance } = source2, d = entry?.detail;
  if (!d) return error("В старом журнале сохранено только количество записей. Отмена недоступна.");
  if (d.pending) return error("Изменение не завершено. Перезагрузите страницу.");
  if (historyResolved(entry, log)) return error("Действие уже выполнено.");
  if (!["import", "edit", "cost", "snap", "manual", "delete", "rollback"].includes(d.kind)) return error("Для этого события повторная отмена недоступна.");
  if (deletion(entry) && !isTrashed(entry, log, now)) return error("Срок восстановления истёк.");
  const current = source2[d.field];
  let next;
  if (d.field === "accountCosts") {
    if (!d.costs.length || d.costs.some((c) => sig(core_default.ownValue(current, c.account) ?? null) !== sig(c.after))) return later();
    next = { ...current };
    for (const c of d.costs) c.before === null ? delete next[c.account] : Object.defineProperty(next, c.account, { value: c.before, enumerable: true, writable: true, configurable: true });
  } else {
    const byId3 = new Map(current.map((r) => [r.id, r]));
    if (d.added.some((r) => !byId3.has(r.id) || sig(byId3.get(r.id)) !== r.sig) || d.changed.some((r) => !byId3.has(r.before.id) || sig(byId3.get(r.before.id)) !== r.sig) || d.removed.some((r) => byId3.has(r.id))) return later();
    const added = new Set(d.added.map((r) => r.id)), changed = new Map(d.changed.map((r) => [r.before.id, r.before]));
    next = current.filter((r) => !added.has(r.id)).map((r) => changed.get(r.id) || r).concat(d.removed);
    const key2 = d.field === "sessions" ? core_default.sessionKey : core_default.financeKey;
    const unaffected = current.filter((r) => !added.has(r.id) && !changed.has(r.id));
    const keys = new Set(unaffected.map(key2));
    const returning = [...d.removed, ...d.changed.map((r) => r.before)];
    if (returning.some((r) => keys.has(key2(r)) || d.field === "finance" && unaffected.some((x) => manualOverlap(x, r)))) return error("В журнале уже есть похожая запись. Проверьте дубликаты перед восстановлением.");
    if (d.field === "finance" && d.removed.length) {
      const ids = d.financeOrder || [];
      const known = new Set(ids);
      const order = ids.concat(d.removed.filter((r) => !known.has(r.id)).map((r) => r.id));
      next = orderFinanceRows(next, current.map((r) => r.id), order);
      if (!next) return error(orderIssue);
    }
    const issue = financeHistoryIssue(sessions, finance, d.field === "finance" ? next : finance, d.field === "sessions" ? next : sessions);
    if (issue) return error(issue);
  }
  const kind = deletion(entry) ? "restore" : d.kind === "import" ? "rollback" : ["snap", "manual"].includes(d.kind) ? "delete" : "undo";
  return { field: d.field, next, kind, ref: entry.id };
}
async function applyHistoryAction(id, snapshot = prepareSnapshot) {
  return withStorageLock(async () => {
    if (isStorageBlocked() || !await verifyRevision()) return error("Данные недоступны или изменились в другой вкладке. Перезагрузите страницу.");
    if (!await expireHistory()) return error("Не удалось проверить срок хранения записей.");
    const entry = state.importLog.find((e) => e.id === id);
    if (!entry) return error("Запись больше недоступна.");
    const plan = planHistoryAction(entry);
    if (plan.error) return plan;
    const revision = state.revision;
    let staged;
    if (plan.kind === "rollback" || plan.kind === "restore" && entry.detail.kind === "rollback") {
      try {
        staged = await snapshot(plan.kind === "rollback" ? "before-undo" : "before-restore");
      } catch (e) {
        return error("Не удалось создать снимок. Отмена остановлена. " + (e.message || ""));
      }
      if (revision !== state.revision || !await verifyRevision()) return later();
    }
    const event = await saveHistoryChange(plan.field, plan.next, { kind: plan.kind, ref: plan.ref, snapshot: staged, expectedRevision: revision });
    if (event && staged?.token) await settleSnapshot().catch(() => {
    });
    return event ? { event } : error("Не удалось сохранить изменение и журнал.");
  });
}

// ui.js?v=2
var money = (value) => new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB" }).format(value);
var usdMoney = (value) => new Intl.NumberFormat("ru-RU", { style: "currency", currency: "USD" }).format(value);
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
function pluralRu(n2, forms) {
  const n10 = n2 % 10, n100 = n2 % 100;
  if (n10 === 1 && n100 !== 11) return forms[0];
  if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return forms[1];
  return forms[2];
}
var feedbackPaths = {
  info: "M12 11v6m0-10h.01",
  success: "m7 12 3 3 7-7",
  warning: "M12 7v6m0 4h.01",
  error: "m8 8 8 8m0-8-8 8"
};
function feedbackIcon(kind = "info") {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="' + (feedbackPaths[kind] || feedbackPaths.info) + '"/></svg>';
}
function confirmAction({ title: title2, description = "", confirmLabel = "Подтвердить", destructive = false }) {
  const opener = document.activeElement;
  const dialog = document.createElement("dialog");
  dialog.className = "g-dialog g-confirm";
  dialog.setAttribute("aria-label", title2);
  dialog.innerHTML = '<form method="dialog"><h2></h2><p></p><div class="g-confirm-actions"><button value="cancel" autofocus>Отмена</button><button value="confirm"></button></div></form>';
  dialog.querySelector("h2").textContent = title2;
  const copy = dialog.querySelector("p");
  copy.textContent = description;
  copy.hidden = !description;
  if (description) {
    copy.id = "g-confirm-description";
    dialog.setAttribute("aria-describedby", copy.id);
  }
  const yes = dialog.querySelector("[value=confirm]");
  yes.textContent = confirmLabel;
  yes.classList.toggle("destructive-confirm", destructive);
  document.body.append(dialog);
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => {
      const approved = dialog.returnValue === "confirm";
      dialog.remove();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
      resolve(approved);
    }, { once: true });
    dialog.showModal();
  });
}
var TOAST_MS = 1e4;
var toastTimer = null;
var toastDeadline = 0;
var toastRemaining = 0;
var toastActive = false;
var getToast = () => document.getElementById("toast");
function hideToast() {
  const toast = getToast();
  if (!toast) return;
  clearTimeout(toastTimer);
  toastTimer = null;
  toastActive = false;
  toastRemaining = 0;
  toast.classList.remove("show");
  toast.inert = true;
}
function toastPaused(toast) {
  return toast.matches(":hover") || toast.contains(document.activeElement);
}
function pauseToast() {
  if (!toastActive || !toastTimer) return;
  clearTimeout(toastTimer);
  toastTimer = null;
  toastRemaining = Math.max(0, toastDeadline - Date.now());
}
function resumeToast() {
  const toast = getToast();
  if (!toast || !toastActive || toastTimer || toastRemaining <= 0 || toastPaused(toast)) return;
  toastDeadline = Date.now() + toastRemaining;
  toastTimer = setTimeout(hideToast, toastRemaining);
}
function startToastTimer(ms) {
  clearTimeout(toastTimer);
  toastRemaining = ms;
  toastDeadline = Date.now() + ms;
  toastTimer = setTimeout(hideToast, ms);
}
function showToast(message, actionLabel, action3, kind = "info") {
  const toast = document.getElementById("toast");
  const level = ["info", "success", "warning", "error"].includes(kind) ? kind : "info";
  toast.dataset.kind = level;
  toast.setAttribute("role", level === "error" ? "alert" : "status");
  toast.setAttribute("aria-live", level === "error" ? "assertive" : "polite");
  const icon8 = document.createElement("span");
  icon8.className = "toast-icon";
  icon8.innerHTML = feedbackIcon(level);
  const copy = document.createElement("span");
  copy.className = "toast-message";
  copy.textContent = message;
  toast.inert = false;
  toast.replaceChildren(icon8, copy);
  if (actionLabel && action3) {
    const btn4 = document.createElement("button");
    btn4.type = "button";
    btn4.textContent = actionLabel;
    btn4.addEventListener("click", () => {
      hideToast();
      action3();
    }, { once: true });
    toast.appendChild(btn4);
  }
  toast.classList.add("show");
  toastActive = true;
  startToastTimer(actionLabel && action3 ? TOAST_MS : level === "error" ? 9e3 : 6e3);
  if (toastPaused(toast)) pauseToast();
}
var toastElement = typeof document === "undefined" ? null : getToast();
if (toastElement) {
  toastElement.addEventListener("mouseenter", pauseToast);
  toastElement.addEventListener("mouseleave", resumeToast);
  toastElement.addEventListener("focusin", pauseToast);
  toastElement.addEventListener("focusout", (event) => {
    if (!toastElement.contains(event.relatedTarget)) queueMicrotask(resumeToast);
  });
}

// events.js
var DATA_CHANGED = "rg:data-changed";
function emitDataChanged() {
  document.dispatchEvent(new Event(DATA_CHANGED));
}

// views/dashboard-model.js?v=4
var {
  RUB_PER_MINUTE: RUB_PER_MINUTE2,
  normalizeAccount: normalizeAccount2,
  accountKey: accountKey2,
  normalizeGame,
  gameKey: gameKey2,
  parseDateTime,
  getPeriodRange: getPeriodRange2,
  isInPeriod,
  isInPreviousPeriod,
  dayKey: dayKey2,
  monthKey
} = core_default;
var sumMinutes = (rows) => rows.reduce((sum, row2) => sum + Number(row2.duration || 0), 0);
var midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
var calendarDays = (start, end) => Math.round((Date.UTC(end.getFullYear(), end.getMonth(), end.getDate()) - Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())) / 864e5);
function availableRange(sessions, finance) {
  let first = null, last = null;
  function collect(value) {
    const d = parseDateTime(value);
    if (!d) return;
    if (!first || d < first) first = d;
    if (!last || d > last) last = d;
  }
  sessions.forEach((row2) => collect(row2.startedAt));
  finance.forEach((row2) => collect(row2.timestamp));
  return first ? { start: midnight(first), end: new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1) } : null;
}
function ranked(rows, all, key2, normalize2, multiplier) {
  const nameMap = displayMap(all, key2, normalize2);
  return [...groupBy(rows, key2)].map(([name, group2]) => ({ name: nameMap.get(name) || name, value: sumMinutes(group2) * multiplier })).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, "ru")).slice(0, 5);
}
function buildDashboardModel(sessionsData, financeData, mode, today = /* @__PURE__ */ new Date()) {
  const book = buildFinanceLedger(sessionsData, financeData);
  const period = getPeriodRange2(mode, today);
  const sessions = sessionsData.filter((x) => isInPeriod(x.startedAt, period));
  const previous = period.compare ? sessionsData.filter((x) => isInPreviousPeriod(x.startedAt, period)) : [];
  const mins4 = sumMinutes(sessions), prevMins = sumMinutes(previous);
  const income2 = mins4 * RUB_PER_MINUTE2, prevIncome = prevMins * RUB_PER_MINUTE2;
  const range = period.start ? { start: period.start, end: period.end } : availableRange(sessionsData, financeData);
  const days = range ? calendarDays(range.start, range.end) : 0;
  return {
    period,
    range,
    days,
    sessions,
    previous,
    mins: mins4,
    prevMins,
    income: income2,
    prevIncome,
    average: days > 0 ? income2 / days : null,
    change: period.compare && prevIncome > 0 ? (income2 - prevIncome) / prevIncome * 100 : null,
    hasData: sessionsData.length > 0 || financeData.length > 0,
    hasFinance: financeData.length > 0,
    balance: graphiteBalance(sessionsData, financeData, book),
    payouts: buildPayoutSummary(book.confirmed.filter((x) => inFinancePeriod(x.timestamp, period))),
    topAccounts: ranked(sessions, sessionsData, (x) => accountKey2(x.account), (x) => normalizeAccount2(x.account), RUB_PER_MINUTE2),
    topGames: ranked(sessions, sessionsData, (x) => gameKey2(x.game), (x) => normalizeGame(x.game), 1)
  };
}
function buildHomeTrend(model) {
  const { period, range, days, sessions } = model;
  const unit = period.mode === "year" ? "month" : period.mode === "all" ? days <= 90 ? "day" : days > 3653 ? "year" : "month" : "day";
  if (!range || !sessions.length) return { unit, points: [] };
  const key2 = (d) => unit === "day" ? dayKey2(d) : unit === "month" ? monthKey(d) : String(d.getFullYear());
  const totals = /* @__PURE__ */ new Map();
  for (const row2 of sessions) {
    const d = parseDateTime(row2.startedAt);
    if (!d) continue;
    const k = key2(d);
    totals.set(k, (totals.get(k) || 0) + Number(row2.duration || 0));
  }
  const start = range.start;
  const cursor = unit === "day" ? new Date(start) : unit === "month" ? new Date(start.getFullYear(), start.getMonth(), 1) : new Date(start.getFullYear(), 0, 1);
  const points = [];
  while (cursor < range.end) {
    const id = key2(cursor);
    const label = cursor.toLocaleDateString("ru-RU", unit === "day" ? { day: "numeric", month: "short" } : unit === "month" ? { month: "short", year: "2-digit" } : { year: "numeric" });
    const detail = cursor.toLocaleDateString("ru-RU", unit === "day" ? { day: "numeric", month: "long", year: "numeric" } : unit === "month" ? { month: "long", year: "numeric" } : { year: "numeric" });
    points.push({ id, label, detail, value: (totals.get(id) || 0) * RUB_PER_MINUTE2 });
    if (unit === "day") cursor.setDate(cursor.getDate() + 1);
    else if (unit === "month") cursor.setMonth(cursor.getMonth() + 1);
    else cursor.setFullYear(cursor.getFullYear() + 1);
  }
  return { unit, points };
}
function accountShare(value, total) {
  return total > 0 ? Math.max(0, Math.min(100, value / total * 100)) : 0;
}

// views/balance.js?v=5
function renderBalance(prefix, summary) {
  const { balanceRub, balanceAt, balanceMinutes, balanceFeeRub, balanceNetRub } = summary;
  const amount2 = document.getElementById(prefix + "BalanceNow");
  const hint = document.getElementById(prefix + "BalanceHint");
  const estimate = document.getElementById(prefix + "BalanceEstimate");
  if (amount2) amount2.textContent = balanceRub === null ? "Нет данных" : money(balanceRub);
  if (hint) {
    hint.textContent = balanceMinutes === null ? "В отчёте нет остатка минут" : balanceMinutes.toLocaleString("ru-RU", { maximumFractionDigits: 2 }) + " мин · по данным на " + core_default.formatDateTime(balanceAt);
  }
  if (estimate) estimate.textContent = balanceNetRub === null ? "" : "На карту ≈ " + money(balanceNetRub) + " · комиссия 3% " + money(balanceFeeRub);
}

// views/home-chart.js?v=3
var width = 600;
var height = 280;
var left = 62;
var right = 12;
var top = 12;
var bottom = 32;
var plotWidth = width - left - right;
var plotHeight = height - top - bottom;
var coords = (p) => p.x + " " + p.y;
var compact = (n2) => n2 >= 1e3 ? (n2 / 1e3).toLocaleString("ru-RU", { maximumFractionDigits: 1 }) + " тыс." : n2.toLocaleString("ru-RU", { maximumFractionDigits: 3 });
function homeAxis(values) {
  const max = values.reduce((m, v) => Math.max(m, v), 0);
  if (max <= 0) return { step: 1, max: 4 };
  const target = max / 4;
  const scale = 10 ** Math.floor(Math.log10(target));
  const step = ([1, 2, 2.5, 5, 10].find((x) => x * scale >= target) || 10) * scale;
  return { step, max: step * 4 };
}
function homeChartGeometry(items) {
  const axis = homeAxis(items.map((p) => p.value));
  const points = items.map((p, i) => ({
    ...p,
    x: items.length === 1 ? left + plotWidth / 2 : left + plotWidth * i / (items.length - 1),
    y: top + plotHeight - p.value / axis.max * plotHeight
  }));
  return { points, axis };
}
function homeMonotoneSegments(points) {
  const slopes = points.slice(1).map((p, i) => (p.y - points[i].y) / (p.x - points[i].x));
  const tangents = points.map((_, i) => {
    if (i === 0) return slopes[0] ?? 0;
    if (i === points.length - 1) return slopes.at(-1) ?? 0;
    const a = slopes[i - 1], b = slopes[i];
    return a * b > 0 ? Math.sign(a) * Math.min(Math.abs(a), Math.abs(b)) : 0;
  });
  return points.slice(1).map((end, i) => {
    const start = points[i], dx = (end.x - start.x) / 3;
    return {
      start,
      c1: { x: start.x + dx, y: start.y + tangents[i] * dx },
      c2: { x: end.x - dx, y: end.y - tangents[i + 1] * dx },
      end
    };
  });
}
function homeChartSvg(geometry, label) {
  const { points, axis } = geometry;
  if (!points.length) return "";
  const line2 = "M " + coords(points[0]) + homeMonotoneSegments(points).map(({ c1, c2, end }) => " C " + coords(c1) + " " + coords(c2) + " " + coords(end)).join("");
  const last = points.at(-1), base = top + plotHeight;
  const ticks = Array.from({ length: 5 }, (_, i) => {
    const y = base - i * plotHeight / 4;
    return '<line class="gh-gridline" x1="' + left + '" x2="' + (width - right) + '" y1="' + y + '" y2="' + y + '"/><text x="0" y="' + (y + 4) + '" text-anchor="start">' + compact(i * axis.step) + " ₽</text>";
  }).join("");
  const n2 = Math.min(5, points.length);
  const indices = Array.from({ length: n2 }, (_, i) => Math.round(i * (points.length - 1) / Math.max(1, n2 - 1)));
  const middle = Math.round((points.length - 1) / 2);
  const dates = indices.map((i, j) => '<text class="gh-chart-date' + (i !== 0 && i !== middle && i !== points.length - 1 ? " gh-extra-date" : "") + '" x="' + points[i].x + '" y="' + (height - 5) + '" text-anchor="' + (n2 === 1 ? "middle" : j === 0 ? "start" : j === n2 - 1 ? "end" : "middle") + '">' + escapeHtml(points[i].label) + "</text>").join("");
  return '<svg class="gh-svg" viewBox="0 0 ' + width + " " + height + '" role="img" aria-label="' + escapeHtml(label) + '"><defs><linearGradient id="gh-area-fill" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="' + top + '" y2="' + base + '"><stop offset="0" class="gh-area-start"/><stop offset="1" class="gh-area-end"/></linearGradient></defs>' + ticks + (points.length > 1 ? '<path class="gh-area" d="' + line2 + " L " + last.x + " " + base + " L " + points[0].x + " " + base + ' Z"/>' : "") + '<line class="gh-cross" x1="' + last.x + '" x2="' + last.x + '" y1="' + top + '" y2="' + base + '" visibility="hidden"/>' + (points.length > 1 ? '<path class="gh-line" d="' + line2 + '"/>' : "") + '<circle class="gh-dot" cx="' + last.x + '" cy="' + last.y + '" r="5"/>' + dates + "</svg>";
}
function mountHomeTrend(holder, trend) {
  holder.replaceChildren();
  if (!trend.points.length) {
    holder.textContent = "Нет сессий за выбранный период";
    holder.classList.add("gh-chart-empty");
    return;
  }
  holder.classList.remove("gh-chart-empty");
  const g = homeChartGeometry(trend.points);
  const grouping = trend.unit === "day" ? "по дням" : trend.unit === "month" ? "по месяцам" : "по годам";
  holder.innerHTML = homeChartSvg(g, "Динамика начислений " + grouping) + '<input class="gh-scrub" type="range" min="0" max="' + Math.max(0, g.points.length - 1) + '" step="1" value="' + (g.points.length - 1) + '" aria-label="Начисления по точкам графика"><div class="gh-hit-area" aria-hidden="true"></div><div class="gh-tooltip" hidden><span></span><strong></strong></div>';
  const svg = holder.querySelector("svg"), control = holder.querySelector("input"), tip = holder.querySelector(".gh-tooltip");
  const cross = svg.querySelector(".gh-cross"), dot = svg.querySelector(".gh-dot"), hit = holder.querySelector(".gh-hit-area");
  let touchId = null;
  function select(index, show) {
    const p = g.points[Math.max(0, Math.min(g.points.length - 1, index))];
    if (!p) return;
    const value = money(p.value);
    control.setAttribute("aria-valuetext", p.detail + " · " + value);
    dot.setAttribute("cx", p.x);
    dot.setAttribute("cy", p.y);
    cross.setAttribute("x1", p.x);
    cross.setAttribute("x2", p.x);
    cross.setAttribute("visibility", show ? "visible" : "hidden");
    tip.querySelector("span").textContent = p.detail;
    tip.querySelector("strong").textContent = value;
    tip.style.setProperty("--tip-x", p.x / width * 100 + "%");
    dot.setAttribute("data-focused", String(show));
    tip.hidden = !show;
    if (show) {
      const size = tip.offsetWidth || 0;
      tip.style.setProperty("--tip-width", size + "px");
      tip.style.setProperty("--tip-half", size / 2 + "px");
    }
  }
  const reveal = () => select(Number(control.value), true);
  const reset = () => {
    control.value = String(g.points.length - 1);
    select(Number(control.value), false);
  };
  const pick = (event) => {
    const r = hit.getBoundingClientRect();
    const relative = Math.max(0, Math.min(1, (event.clientX - r.left) / r.width));
    control.value = String(Math.round(relative * (g.points.length - 1)));
    reveal();
  };
  select(g.points.length - 1, false);
  control.addEventListener("input", reveal);
  control.addEventListener("focus", reveal);
  control.addEventListener("blur", reset);
  control.addEventListener("keydown", (event) => {
    if (event.key === "Escape") reset();
  });
  hit.addEventListener("pointerenter", (event) => {
    if (event.pointerType === "mouse") pick(event);
  });
  hit.addEventListener("pointermove", (event) => {
    if (event.pointerType === "mouse" || event.pointerId === touchId) pick(event);
  });
  hit.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse") {
      if (touchId !== null) return;
      touchId = event.pointerId;
      hit.setPointerCapture(event.pointerId);
    }
    pick(event);
  });
  const finish2 = (event) => {
    if (event.pointerId !== touchId) return;
    touchId = null;
    reset();
  };
  hit.addEventListener("pointerup", finish2);
  hit.addEventListener("pointercancel", finish2);
  hit.addEventListener("lostpointercapture", finish2);
  hit.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "mouse") reset();
  });
}

// views/home.js?v=7
var byId = (id) => document.getElementById(id);
var fmt = (n2) => n2.toLocaleString("ru-RU", { maximumFractionDigits: 1 });
var chevron = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
function mountGraphiteHome(periodBar) {
  const home = byId("dashboard");
  home.classList.add("gh-home");
  home.setAttribute("aria-label", "Главная");
  home.innerHTML = `
    <div class="gh-overview">
      <div class="gh-period-slot"></div>
    </div>
    <section class="card gh-onboarding" id="gHomeEmpty" hidden>
      <h2>Пока нет данных</h2>
      <p class="sub">Импортируйте сессии и финансовые операции из RentalGames, чтобы увидеть статистику и баланс.</p>
      <div class="dashboard-onboarding-actions">
        <button class="button button-primary" type="button" data-open-page="sessions" data-focus-import="true">Импортировать сессии</button>
        <button class="button" type="button" data-open-page="finance" data-focus-import="true">Импортировать финансы</button>
      </div>
    </section>
    <section class="card gh-card gh-chart-card" id="gHomeChartCard" hidden aria-labelledby="gHomeChartTitle">
      <div class="gh-income-head">
        <h2 id="gHomeChartTitle">Начислено</h2>
        <span id="gHomeDates"></span>
      </div>
      <strong id="gHomeEarned" class="gh-earned">—</strong>
      <div class="gh-delta"><strong id="gHomeChange" class="gh-change" hidden></strong><span id="gHomeCompare"></span></div>
      <div id="gHomeTrend" class="gh-chart"></div>
      <section class="gh-metrics" id="gHomeMetrics" hidden aria-label="Показатели за период">
        <div class="gh-tile"><span>В среднем за день</span><strong id="gHomeAverage">—</strong></div>
        <div class="gh-tile"><span>Выведено на карту</span><strong id="gHomePayout">—</strong></div>
        <div class="gh-tile"><span>Сессии</span><strong id="gHomeSessions">—</strong></div>
        <div class="gh-tile"><span>Минуты</span><strong id="gHomeTotalMinutes">—</strong></div>
      </section>
    </section>
    <section id="gHomeBalance" class="card gh-balance" aria-label="Текущий баланс" hidden>
      <h2>Текущий баланс</h2>
      <div><strong class="gh-balance-value" id="gHomeBalanceNow">—</strong><small id="gHomeMinutes"></small></div>
    </section>
    <section class="card gh-ranking" id="gHomeRankCard" hidden aria-labelledby="gHomeRankTitle">
      <div class="gh-line-head"><h2 id="gHomeRankTitle">Доход по аккаунтам</h2>
        <button class="gh-all" type="button" data-open-page="accounts">Аккаунты ${chevron}</button>
      </div>
      <div class="gh-ranks" id="gHomeRanks"></div>
    </section>`;
  home.querySelector(".gh-period-slot").append(periodBar);
}
function homeRankingHtml(model) {
  if (!model.topAccounts.length) return '<p class="gh-rank-empty">Нет сессий за выбранный период</p>';
  return model.topAccounts.map((x) => {
    const share = accountShare(x.value, model.income);
    const name = escapeHtml(x.name);
    return `<div class="gh-rank"><div class="gh-rank-main">
      <div><span title="${name}">${name}</span><div class="gh-track" aria-hidden="true"><i style="width:${share}%"></i></div></div>
      <strong>${money(x.value)}</strong></div><small>${fmt(share)} %</small></div>`;
  }).join("");
}
var homeDates = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" });
function dateLabel(range) {
  if (!range) return "";
  const last = new Date(range.end.getTime() - 1);
  return homeDates.formatRange(range.start, last);
}
function renderGraphiteHome(model) {
  const show = model.hasData;
  for (const id of ["gHomeBalance", "gHomeChartCard", "gHomeMetrics", "gHomeRankCard"]) byId(id).hidden = !show;
  byId("gHomeEmpty").hidden = show;
  byId("dashboard").classList.toggle("gh-no-data", !show);
  renderBalance("gHome", model.balance);
  byId("gHomeMinutes").textContent = model.balance.balanceMinutes === null ? "Нет данных о минутах" : fmt(model.balance.balanceMinutes) + " мин";
  byId("gHomeMinutes").title = !model.balance.balanceAt ? "" : (model.balance.calculated ? "Расчёт на " : "По данным на ") + core_default.formatDateTime(model.balance.balanceAt);
  byId("gHomeEarned").textContent = money(model.income);
  byId("gHomeAverage").textContent = model.average === null ? "Нет данных" : money(model.average);
  byId("gHomePayout").textContent = model.hasFinance ? money(model.payouts.withdrawnNetRub) : "Нет данных";
  byId("gHomePayout").title = !model.hasFinance ? "" : "После комиссии 3%";
  byId("gHomeDates").textContent = dateLabel(model.range);
  byId("gHomeSessions").textContent = fmt(model.sessions.length);
  byId("gHomeTotalMinutes").textContent = fmt(model.mins);
  const change = byId("gHomeChange");
  change.hidden = model.change === null;
  change.textContent = change.hidden ? "" : (model.change > 0 ? "↗ " : model.change < 0 ? "↘ " : "") + fmt(Math.abs(model.change)) + " %";
  change.className = "gh-change " + (model.change < 0 ? "negative" : model.change > 0 ? "positive" : "");
  byId("gHomeCompare").textContent = model.period.compare ? model.change === null ? "Нет данных для сравнения" : "Предыдущий период · " + money(model.prevIncome) : "";
  byId("gHomeCompare").hidden = !model.period.compare;
  const chart = byId("gHomeTrend");
  mountHomeTrend(chart, buildHomeTrend(model));
  byId("gHomeRanks").innerHTML = homeRankingHtml(model);
}

// views/dashboard.js?v=21
function renderDashboard() {
  const mode = document.getElementById("globalPeriod")?.value || "30d";
  const model = buildDashboardModel(state.sessions, state.finance, mode);
  renderGraphiteHome(model);
}

// views/sessions.js?v=20
var { RUB_PER_MINUTE: RUB_PER_MINUTE3, accountKey: accountKey3, parseDateTime: parseDateTime2, monthKey: monthKey2 } = core_default;
var MONTH_NAMES = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
function sessionMonthLabel(key2) {
  if (key2 === "no-date") return "Без даты";
  const [year, month] = String(key2).split("-").map(Number);
  if (!year || !month || month < 1 || month > 12) return "Без даты";
  const name = MONTH_NAMES[month - 1];
  return name.charAt(0).toUpperCase() + name.slice(1) + " " + year;
}
function groupSessionsByMonth(rows) {
  const byMonth = /* @__PURE__ */ new Map();
  for (const row2 of rows) {
    const date3 = parseDateTime2(row2.startedAt);
    const key2 = date3 ? monthKey2(date3) : "no-date";
    let group2 = byMonth.get(key2);
    if (!group2) {
      group2 = { key: key2, label: sessionMonthLabel(key2), sessions: [], minutes: 0 };
      byMonth.set(key2, group2);
    }
    group2.sessions.push(row2);
    group2.minutes += Number(row2.duration || 0);
  }
  return [...byMonth.values()].sort((a, b) => {
    if (a.key === "no-date") return b.key === "no-date" ? 0 : 1;
    if (b.key === "no-date") return -1;
    return b.key.localeCompare(a.key);
  });
}
function sessionsForExactAccount(rows, account) {
  const key2 = accountKey3(account);
  return (rows || []).filter((row2) => accountKey3(row2.account) === key2);
}
var accountScope = null;
var accountScopeName = "";
var graphiteSessionView = null;
function registerGraphiteSessionView(view) {
  graphiteSessionView = view;
}
function scopeSessionsToAccount(account) {
  accountScope = accountKey3(account);
  accountScopeName = String(account || accountScope);
  graphiteSessionView?.resetQuery();
}
function clearAccountScope() {
  accountScope = null;
  accountScopeName = "";
}
function renderSessions() {
  document.getElementById("clearSessions").disabled = state.sessions.length === 0;
  document.getElementById("clearSessionsCount").textContent = state.sessions.length.toLocaleString("ru-RU");
  graphiteSessionView.render(accountScope, accountScopeName);
}
function csvCell(value) {
  let text = String(value ?? "");
  if (/^\s*'/.test(text)) text = "'" + text;
  if (/^\s*[=+\-@]/.test(text) || /^[\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}
function buildSessionsCsv(rows) {
  const q = csvCell;
  const table = [["RentLedger CSV", "version=1", "formula-guard=apostrophe"], ["Дата и время", "Аккаунт", "Игра", "Минуты", "Начислено, ₽"], ...rows.map((x) => [x.startedAt, x.account, x.game, x.duration, (Number(x.duration) * RUB_PER_MINUTE3).toFixed(2).replace(".", ",")])];
  return "\uFEFF" + table.map((row2) => row2.map(q).join(";")).join("\r\n");
}
function exportSessionsCsv(rows) {
  if (isStorageBlocked()) {
    showToast("CSV не создан: данные из хранилища прочитаны не полностью. Перезагрузите страницу.", void 0, void 0, "error");
    return;
  }
  const visible = Array.isArray(rows) ? rows : state.sessions;
  if (!visible.length) {
    showToast("Нет сессий для экспорта", void 0, void 0, "warning");
    return;
  }
  const blob = new Blob([buildSessionsCsv(visible)], { type: "text/csv;charset=utf-8" }), url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url;
  a.download = "rg-rentals.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1e3);
  showToast("CSV-файл подготовлен", void 0, void 0, "success");
}

// views/graphite-accounts.js?v=9
var { accountKey: accountKey4, gameKey: gameKey3, getPeriodRange: getPeriodRange3, formatDateTime, validateAccountCosts: validateAccountCosts2 } = core_default;
var fmt2 = (n2) => n2.toLocaleString("ru-RU", { maximumFractionDigits: 1 });
var cash = (n2) => new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB" }).format(n2);
var labels = { name: "Аккаунт", income: "Начислено", cost: "Вложено", rate: "Окупаемость" };
var sortLabels = { income: "По доходу", name: "По логину", cost: "По вложениям", rate: "По окупаемости" };
var option = (key2, name) => '<option value="' + escapeHtml(key2) + '">' + escapeHtml(name) + "</option>";
var btn = (action3, text) => '<button type="button" class="gac-action" data-gac-action="' + action3 + '">' + text + "</button>";
var pair = (label, value) => '<div class="gac-pair"><span>' + label + "</span><b>" + value + "</b></div>";
var arrow = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
function sortAccountRows(rows, sort2 = "income", direction3 = -1) {
  const key2 = sort2;
  const dir = key2 !== sort2 ? 1 : direction3;
  const value = (r) => key2 === "rate" ? r.payback.percent : key2 === "cost" ? r.payback.cost : key2 === "income" ? r.payback.allEarned : r[key2];
  return [...rows].sort((a, b) => {
    const x = value(a), y = value(b);
    if (x === null || y === null) return Number(x === null) - Number(y === null) || a.name.localeCompare(b.name, "ru");
    return dir * (key2 === "name" ? x.localeCompare(y, "ru") : x - y) || a.name.localeCompare(b.name, "ru");
  });
}
function accountGamePage(games, query2 = "", page2 = 0, size = 10) {
  const matched = games.filter((g) => gameKey3(g.name).includes(gameKey3(query2))).sort((a, b) => b.income - a.income || a.name.localeCompare(b.name, "ru"));
  const last = Math.max(0, Math.ceil(matched.length / size) - 1), index = Math.max(0, Math.min(last, page2));
  return { visible: matched.slice(index * size, (index + 1) * size), total: matched.length, page: index, last, size };
}
function editOneAccountCost(costs, account, target, raw) {
  const key2 = accountKey4(account), text = String(raw).trim().replace(/\s/g, "").replace(",", ".");
  if (!key2) return { ok: false, error: "Недопустимый ключ записи." };
  if (text && !/^\d{1,12}(?:\.\d{1,2})?$/.test(text)) return { ok: false, error: "Введите сумму с точностью до двух знаков после запятой." };
  const value = text ? Number(text) : null;
  if (target !== null && value === 0) return { ok: false, error: "Стоимость игры должна быть больше нуля. Пустое поле удаляет стоимость." };
  const previous = Object.hasOwn(costs, key2) ? costs[key2] : {}, entry = { accountCost: previous.accountCost ?? null, games: Object.assign(/* @__PURE__ */ Object.create(null), previous.games) };
  if (target === null) entry.accountCost = value;
  else if (value === null) delete entry.games[target];
  else entry.games[target] = value;
  const next = Object.assign(/* @__PURE__ */ Object.create(null), costs);
  if (entry.accountCost === null && !Object.keys(entry.games).length) delete next[key2];
  else next[key2] = entry;
  const checked = validateAccountCosts2(next);
  return checked.ok ? { ok: true, value: checked.value } : { ok: false, error: checked.errors[0] };
}
function accountTotals(rows) {
  const result = { invested: 0, remaining: 0, positive: 0, paid: 0, unknown: 0, partial: 0 };
  for (const { payback: p } of rows) {
    if (p.cost === null) {
      result.unknown++;
      continue;
    }
    if (p.cost === 0) continue;
    result.positive++;
    result.invested += p.cost;
    result.remaining += p.remaining;
    if (p.fully) result.paid++;
    if (p.partial) result.partial++;
  }
  return result;
}
var gamesLabel = (n2) => fmt2(n2) + " " + (n2 % 100 >= 11 && n2 % 100 <= 14 ? "игр" : n2 % 10 === 1 ? "игра" : n2 % 10 >= 2 && n2 % 10 <= 4 ? "игры" : "игр");
var coverage = (p) => p.partial ? "Частично · " + p.covered + " из " + gamesLabel(p.total) : "";
var amount = (v) => v === null ? "—" : money(v);
function bar(percent2, label) {
  const width2 = Math.max(0, Math.min(100, percent2));
  return `<i role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${width2.toFixed(1)}" aria-valuetext="${fmt2(percent2)}%"><em style="width:${width2}%"></em></i>`;
}
function paybackMarkup(p, game = false) {
  if (p.cost === null) return '<span class="gac-soft">' + (game ? "Указать стоимость" : "Не указана стоимость") + "</span>";
  if (p.cost === 0) return '<span class="gac-soft">Без вложений</span>';
  const done = p.remaining === 0;
  const status = done ? game ? "Окупилась" : "Окупился" : "Осталось " + cash(p.remaining);
  return `<span class="gac-progress${done ? " gac-done" : ""}"><span>${status}</span><b>${fmt2(p.percent)}%</b>
    ${bar(p.percent, "Окупаемость")}${p.partial ? "<small>" + coverage(p) + "</small>" : ""}</span>`;
}
function summaryHtml(rows) {
  const t = accountTotals(rows), known = t.unknown < rows.length;
  return `<section class="card gac-summary">
    <div><span>Осталось окупить</span><strong class="gac-big">${amount(known ? t.remaining : null)}</strong>
    <small>${t.partial ? "По известным вложениям · неполный учёт" : "По аккаунтам с указанной стоимостью"}</small></div>
    <div><span>Окупились</span><strong>${t.positive ? t.paid + " из " + t.positive : "—"}</strong>
    ${t.positive ? bar(t.paid / t.positive * 100, "Доля окупившихся аккаунтов") : ""}</div>
    <div><span>Вложено</span><strong>${amount(known ? t.invested : null)}</strong><small>${t.unknown + " без стоимости"}</small></div>
  </section>`;
}
var search = (kind, value) => `<label class="gac-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
  <input type="search" aria-label="Найти ${kind}" placeholder="Найти ${kind}" autocomplete="off" value="${escapeHtml(value)}"></label>`;
function accountTableHtml(rows, mode, now, sort2, direction3) {
  const display = sortAccountRows(rows, sort2, direction3);
  if (!display.length) return '<p class="gac-soft">Аккаунты не найдены</p>';
  const header = Object.keys(labels).map((key2) => `<th scope="col" aria-sort="${key2 === sort2 ? direction3 === 1 ? "ascending" : "descending" : "none"}">
    <button type="button" data-gac-sort="${key2}" ${""}>${labels[key2]}${key2 === sort2 ? direction3 === 1 ? " ↑" : " ↓" : ""}</button></th>`).join("");
  return `<table aria-label="Показатели аккаунтов"><thead><tr>${header}</tr></thead><tbody>` + display.map(({ name, payback: p }) => `<tr data-account-card="${escapeHtml(name)}">
      <td><button class="gac-open" type="button" data-gac-open="${escapeHtml(name)}" aria-label="Открыть ${escapeHtml(name)}">
      <span class="gac-id"><strong>${escapeHtml(name)}</strong> <small>${gamesLabel(p.total)}</small></span>${arrow}</button></td>
      <td><span class="gac-cap">Начислено</span><b>${amount(p.allEarned)}</b></td>
      <td><span class="gac-cap">Вложено</span><b>${amount(p.cost)}</b></td>
      <td><div class="gac-rate">${paybackMarkup(p)}${arrow}</div></td></tr>`).join("") + "</tbody></table>";
}
function overview(item) {
  const p = item.payback, positive = p.cost > 0, paid = positive && p.fully;
  const note2 = p.partial ? coverage(p) + ". В расчёте только начисления игр с указанной ценой." : p.costSource === "account" ? "Общая стоимость аккаунта имеет приоритет. Цены игр повторно не прибавляются." : "";
  return `<div class="gac-split"><section class="card gac-panel">
    <div class="gac-head"><h3>Окупаемость</h3>${paid ? '<b class="gac-done">✓ Окупился</b>' : ""}</div>
    ${positive ? `<strong class="gac-big ${paid ? "gac-done" : ""}">${fmt2(p.percent)}%</strong>
    <div class="gac-soft">${p.partial ? coverage(p) : "Начисления относительно вложений"}</div>
    <div class="gac-progress ${paid ? "gac-done" : ""}">${bar(p.percent, "Окупаемость")}</div>` : paybackMarkup(p)}
    <div class="gac-pair-values"><div>Вложено<strong>${amount(p.cost)}</strong></div>
      <div>${p.partial ? "По играм с ценой" : "Начислено"}<strong>${amount(p.cost === null ? p.allEarned : p.earned)}</strong></div></div>
    ${positive ? `<div class="gac-result">${paid ? "Сверх стоимости" : "Осталось окупить"}<b class="${paid ? "gac-done" : ""}">${money(paid ? p.earned - p.cost : p.remaining)}</b></div>` : ""}
    </section><section class="card gac-panel"><h3>Об аккаунте</h3>
    ${pair("Игры в отчётах", fmt2(item.allGames.length))}
    ${pair("Последняя сессия", item.lastAt ? '<button type="button" class="gac-last" data-account-sessions="' + escapeHtml(item.name) + '" aria-label="Сессии аккаунта, последняя ' + escapeHtml(formatDateTime(item.lastAt)) + '">' + escapeHtml(formatDateTime(item.lastAt)) + arrow + "</button>" : "—")}
    ${pair("Расчёт", "За всё время")}${btn("costs", "Управлять вложениями" + arrow)}</section></div>
    <p class="gac-note">Начисления до комиссий. ${note2}</p>`;
}
var accountQuery = "";
var focus = "";
var section = "summary";
var sort = "income";
var direction = -1;
var query = "";
var page = 0;
var costKey = null;
var lastMode = "";
var currentRows = [];
var currentMode;
var currentNow;
var redraw;
function resetGraphiteAccount() {
  focus = "";
  section = "summary";
  query = "";
  page = 0;
  costKey = null;
}
function selectGraphiteAccount(name, target = "summary") {
  resetGraphiteAccount();
  focus = name;
  if (target === "costs") section = target;
}
function safeFocus(holder, selector) {
  holder.querySelector(selector)?.focus({ preventScroll: true });
}
function renderGraphiteAccounts(holder, rows, mode, now, refresh) {
  if (mode !== lastMode) {
    page = 0;
    lastMode = mode;
  }
  currentRows = rows;
  currentMode = mode;
  currentNow = now;
  redraw = () => renderGraphiteAccounts(holder, currentRows, currentMode, currentNow, refresh);
  const item = rows.find((r) => accountKey4(r.name) === accountKey4(focus));
  if (!item && focus) resetGraphiteAccount();
  holder.classList.add("gac");
  if (!rows.length) {
    holder.innerHTML = '<div class="card gac-empty"><h2>Пока нет аккаунтов</h2><p class="sub">Импортируйте сессии, чтобы аккаунты появились автоматически.</p></div>';
    return;
  }
  if (!item) {
    const effective = sort, dir = direction;
    holder.innerHTML = summaryHtml(rows) + `<div class="gac-order"><h2>Все аккаунты · ${rows.length}</h2>
      ${search("аккаунт", accountQuery)}<select aria-label="Порядок аккаунтов">${Object.entries(sortLabels).map(([k, v]) => option(k, v)).join("")}</select>
      </div><div class="gac-board"></div><p class="gac-note">Начисления за всё время до комиссий. Аккаунты без указанной стоимости не входят в расчёт окупаемости.</p>`;
    const board = holder.querySelector(".gac-board"), order = holder.querySelector("select");
    order.value = effective;
    order.onchange = () => {
      sort = order.value;
      direction = sort === "name" ? 1 : -1;
      redraw();
      safeFocus(holder, "select");
    };
    const update = () => {
      board.innerHTML = accountTableHtml(rows.filter((r) => accountKey4(r.name).includes(accountKey4(accountQuery))), mode, now, effective, dir);
    };
    holder.querySelector("input").oninput = (e) => {
      accountQuery = e.target.value;
      update();
    };
    board.onclick = (e) => {
      const key2 = e.target.closest("[data-gac-sort]")?.dataset.gacSort;
      if (key2) {
        direction = sort === key2 ? -direction : key2 === "name" ? 1 : -1;
        sort = key2;
        redraw();
        safeFocus(holder, '[data-gac-sort="' + key2 + '"]');
        return;
      }
      const row2 = e.target.closest("[data-account-card]");
      if (row2) {
        selectGraphiteAccount(row2.dataset.accountCard);
        redraw();
        safeFocus(holder, ".gac-title");
        window.scrollTo(0, 0);
      }
    };
    update();
    return;
  }
  const p = item.payback;
  holder.innerHTML = '<div class="gac-detail" data-section="' + section + '" data-account-card="' + escapeHtml(item.name) + '"><button class="gac-back" type="button" data-gac-action="back">← Все аккаунты</button><div class="gac-detail-head"><h2 class="gac-title" tabindex="-1">' + escapeHtml(item.name) + "</h2><span>" + (gamesLabel(p.total) + " · за всё время") + '</span></div><div class="gac-tabs" role="group" aria-label="Данные аккаунта">' + [["summary", "Обзор"], ["games", "Игры"], ["costs", "Вложения"]].map(([key2, title2]) => '<button type="button" data-gac-section="' + key2 + '" aria-pressed="' + (section === key2) + '">' + title2 + "</button>").join("") + '</div><div class="gac-content"></div></div>';
  const content = holder.querySelector(".gac-content");
  holder.querySelector("[data-gac-action=back]").onclick = () => {
    const previous = item.name;
    resetGraphiteAccount();
    redraw();
    [...holder.querySelectorAll("[data-gac-open]")].find((b) => b.dataset.gacOpen === previous)?.focus({ preventScroll: true });
  };
  function switchSection(key2, target = null) {
    section = key2;
    query = "";
    page = 0;
    costKey = target;
    redraw();
    safeFocus(holder, '[data-gac-section="' + key2 + '"]');
  }
  holder.querySelectorAll("[data-gac-section]").forEach((button2) => button2.onclick = () => switchSection(button2.dataset.gacSection));
  if (section === "summary") {
    content.innerHTML = overview(item);
    content.querySelector("[data-gac-action=costs]").onclick = () => switchSection("costs");
    return;
  }
  if (section === "games") {
    content.innerHTML = search("игру", query) + '<div class="card gac-feed"></div><div class="gac-pager"><button type="button" class="gac-action" data-gac-prev aria-label="Предыдущая страница">' + arrow + '</button><span aria-live="polite"></span><button type="button" class="gac-action" data-gac-next aria-label="Следующая страница">' + arrow + "</button></div>";
    const update = () => {
      const data = accountGamePage(p.games, query, page, 10);
      page = data.page;
      content.querySelector(".gac-feed").innerHTML = data.visible.map((g) => `<button class="gac-entry" type="button" data-game-cost="${escapeHtml(g.key)}">
        <span class="gac-head"><strong>${escapeHtml(g.name)}${g.storedOnly ? " · без сессий" : ""}</strong>${arrow}</span>
        <span><span class="gac-cap">Начислено</span><b>${amount(g.income)}</b></span>
        <span><span class="gac-cap">Стоимость</span><b>${amount(g.cost)}</b></span>
        ${paybackMarkup(g, true)}</button>`).join("") || '<p class="gac-soft">Игры не найдены</p>';
      content.querySelector(".gac-pager").hidden = data.total <= data.size;
      content.querySelector(".gac-pager span").textContent = page * data.size + 1 + "–" + (page * data.size + data.visible.length) + " из " + data.total;
      content.querySelector("[data-gac-prev]").disabled = page === 0;
      content.querySelector("[data-gac-next]").disabled = page === data.last;
    };
    content.querySelector(".gac-feed").onclick = (e) => {
      const button2 = e.target.closest("[data-game-cost]");
      if (!button2) return;
      switchSection("costs", button2.dataset.gameCost);
      window.scrollTo(0, 0);
    };
    content.querySelector("input").oninput = (e) => {
      query = e.target.value;
      page = 0;
      update();
    };
    content.querySelector("[data-gac-prev]").onclick = () => {
      page--;
      update();
    };
    content.querySelector("[data-gac-next]").onclick = () => {
      page++;
      update();
    };
    update();
    return;
  }
  const stored = core_default.ownValue(state.accountCosts, accountKey4(item.name)) || {}, costGames = new Map(item.allGames.map((g) => [g.key, g.name]));
  Object.keys(stored.games || {}).forEach((key2) => {
    if (!costGames.has(key2)) costGames.set(key2, key2 + " · сохранённая стоимость");
  });
  const targets = [null, ...costGames.keys()];
  if (!targets.includes(costKey)) costKey = null;
  const summary = p.cost === null ? "Нет данных" : cash(p.cost);
  const values = (target) => target === null ? stored.accountCost : core_default.ownValue(stored.games, target);
  content.innerHTML = '<div class="gac-split gac-invest"><section class="card gac-panel"><h3>Вложения за всё время</h3><strong class="gac-big">' + summary + "</strong>" + paybackMarkup(p) + pair("Начислено за всё время", cash(p.allEarned)) + (p.partial ? pair("Начисления по учтённым играм", cash(p.earned)) : "") + (p.cost !== null && p.cost > 0 ? pair(p.fully ? "Сверх стоимости" : "Осталось окупить", cash(p.fully ? p.earned - p.cost : p.remaining)) : "") + pair("Общая стоимость аккаунта", stored.accountCost == null ? "Не указана" : cash(stored.accountCost)) + Object.entries(stored.games || {}).map(([key2, value]) => pair(escapeHtml(costGames.get(key2) || key2), cash(value))).join("") + '<p class="gac-soft">' + (p.costSource === "account" ? "Общая стоимость аккаунта имеет приоритет. Цены игр не прибавляются." : p.partial ? "Учтены начисления только тех игр, у которых указана стоимость." : p.costSource === "games" ? "Расчёт по стоимости игр." : "Укажите стоимость, чтобы рассчитать окупаемость.") + " Начисления до комиссий." + (Object.keys(stored.games || {}).some((key2) => !item.allGames.some((g) => g.key === key2)) ? " У игр без сессий начисления равны нулю." : "") + '</p></section><form class="card gac-panel gac-form"><h3>Стоимость покупки</h3><label>Что купили<select aria-label="Что купили">' + option("0", "Аккаунт") + targets.slice(1).map((key2, i) => option(String(i + 1), costGames.get(key2))).join("") + '</select></label><label>Стоимость, ₽<input type="text" inputmode="decimal" autocomplete="off" aria-label="Стоимость, ₽" placeholder="Не указана"></label><p class="gac-soft gac-cost-hint"></p><p role="alert" class="gac-error"></p><button class="gac-action gac-primary" type="submit">Сохранить стоимость</button></form></div>';
  const form = content.querySelector("form"), select = form.querySelector("select"), input = form.querySelector("input"), error2 = form.querySelector("[role=alert]");
  select.value = String(targets.indexOf(costKey));
  function load() {
    costKey = targets[Number(select.value)];
    input.value = values(costKey) == null ? "" : String(values(costKey)).replace(".", ",");
    error2.textContent = "";
    form.querySelector(".gac-cost-hint").textContent = costKey === null ? "Пустое поле удаляет стоимость. 0 — аккаунт без вложений." : "Пустое поле удаляет стоимость игры. Введите сумму больше нуля.";
  }
  select.onchange = load;
  load();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const button2 = form.querySelector("[type=submit]");
    button2.disabled = true;
    const target = costKey, raw = input.value, account = item.name;
    let message = "";
    try {
      const saved = await withStorageLock(() => {
        if (!Object.hasOwn(state.accountCosts, accountKey4(account)) && !state.sessions.some((r) => accountKey4(r.account) === accountKey4(account))) {
          message = "Аккаунт больше недоступен.";
          return false;
        }
        const next = editOneAccountCost(state.accountCosts, account, target, raw);
        if (!next.ok) {
          message = next.error;
          return false;
        }
        return saveHistoryChange("accountCosts", next.value, { kind: "cost" });
      });
      if (!saved) {
        error2.textContent = message || "Не удалось сохранить стоимость. Проверьте данные.";
        return;
      }
      showToast("Стоимость сохранена", void 0, void 0, "success");
      emitDataChanged();
    } catch {
      error2.textContent = "Не удалось сохранить стоимость.";
    } finally {
      button2.disabled = false;
    }
  };
}

// views/accounts.js?v=21
var { RUB_PER_MINUTE: RUB_PER_MINUTE4, accountKey: accountKey5, normalizeGame: normalizeGame2, gameKey: gameKey4, parseDateTime: parseDateTime3, getPeriodRange: getPeriodRange4, isInPeriod: isInPeriod2, monthKey: monthKey3, buildMonthWindow } = core_default;
function buildAccountRows(sessions, periodMode = "30d", now = /* @__PURE__ */ new Date(), accountCosts = {}) {
  const period = getPeriodRange4(periodMode, now);
  const periodRows = sessions.filter((row2) => isInPeriod2(row2.startedAt, period));
  const periodTotals = periodRows.reduce((sum, row2) => sum + Number(row2.duration || 0) * RUB_PER_MINUTE4, 0);
  const periodStats = new Map(buildAccountStats(periodRows).map(([name, stats]) => [accountKey5(name), stats]));
  const allByAccount = groupBy(sessions, (row2) => accountKey5(row2.account));
  const periodByAccount = groupBy(periodRows, (row2) => accountKey5(row2.account));
  const gameDisplay = /* @__PURE__ */ new Map();
  for (const session of sessions) {
    const key2 = gameKey4(session.game);
    if (key2 && !gameDisplay.has(key2)) gameDisplay.set(key2, normalizeGame2(session.game));
  }
  const names3 = new Map(buildAccountStats(sessions).map(([name]) => [accountKey5(name), name]));
  for (const key2 of Object.keys(accountCosts || {})) if (!names3.has(key2)) names3.set(key2, key2);
  return [...names3.values()].map((name) => {
    const key2 = accountKey5(name);
    const stats = periodStats.get(key2) || { count: 0, minutes: 0, income: 0 };
    const rows = (periodByAccount.get(key2) || []).slice().sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    const allRows = allByAccount.get(key2) || [];
    const last = allRows.slice().sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
    const gameMap = /* @__PURE__ */ new Map();
    rows.forEach((row2) => {
      const gameMapKey = gameKey4(row2.game);
      const current = gameMap.get(gameMapKey) || {
        name: gameDisplay.get(gameMapKey) || normalizeGame2(row2.game) || "Без названия",
        count: 0,
        minutes: 0,
        income: 0
      };
      current.count++;
      current.minutes += Number(row2.duration || 0);
      current.income += Number(row2.duration || 0) * RUB_PER_MINUTE4;
      gameMap.set(gameMapKey, current);
    });
    const games = [...gameMap.values()].sort((a, b) => b.income - a.income);
    const allGameMap = /* @__PURE__ */ new Map();
    allRows.forEach((row2) => {
      const gameMapKey = gameKey4(row2.game);
      const current = allGameMap.get(gameMapKey) || {
        key: gameMapKey,
        name: gameDisplay.get(gameMapKey) || normalizeGame2(row2.game) || "Без названия",
        count: 0,
        minutes: 0,
        income: 0
      };
      current.count++;
      current.minutes += Number(row2.duration || 0);
      current.income += Number(row2.duration || 0) * RUB_PER_MINUTE4;
      allGameMap.set(gameMapKey, current);
    });
    const allGames = [...allGameMap.values()].sort((a, b) => b.income - a.income || a.name.localeCompare(b.name, "ru"));
    const costs = core_default.ownValue(accountCosts, key2);
    const payback = buildAccountPayback(mergeStoredGameCosts(allGames, costs?.games), costs);
    const activeDays = new Set(rows.map((row2) => String(row2.startedAt || "").slice(0, 10)).filter(Boolean)).size;
    const count2 = Number(stats.count) || 0, minutes = Number(stats.minutes) || 0, income2 = Number(stats.income) || 0;
    return {
      name,
      count: count2,
      minutes,
      income: income2,
      games,
      allGames,
      payback,
      rows,
      activeDays,
      lastAt: last?.startedAt || "",
      average: count2 ? minutes / count2 : 0,
      averageIncome: count2 ? income2 / count2 : 0,
      share: periodTotals ? income2 / periodTotals * 100 : 0
    };
  }).sort((a, b) => b.income - a.income || b.minutes - a.minutes || a.name.localeCompare(b.name, "ru"));
}
function mergeStoredGameCosts(sessionGames, savedGames = {}) {
  const games = (sessionGames || []).slice();
  const known = new Set(games.map((game) => game.key));
  Object.keys(savedGames || {}).forEach((gameId) => {
    if (!known.has(gameId)) games.push({ key: gameId, name: gameId, income: 0, storedOnly: true });
  });
  return games;
}
function renderAccounts(now = /* @__PURE__ */ new Date()) {
  const periodMode = "all";
  const accountRows = buildAccountRows(state.sessions, periodMode, now, state.accountCosts);
  renderGraphiteAccounts(document.getElementById("accountsContent"), accountRows, periodMode, now, renderAccounts);
}
function clearExpandedAccounts() {
  resetGraphiteAccount();
}
function expandAccount(name, section2 = "summary") {
  const match = buildAccountStats(state.sessions).find(([account]) => accountKey5(account) === accountKey5(name));
  const key2 = accountKey5(name);
  const target = match?.[0] ?? (Object.hasOwn(state.accountCosts, key2) ? key2 : null);
  if (!target) return null;
  selectGraphiteAccount(target, section2);
  return target;
}

// views/graphite-legal.js?v=4
var privacyMarkup = '<article class="legal-copy" lang="ru">\n<p class="legal-date">Дата редакции: 1 января 2027 г. Настоящая редакция действует с даты её первой публичной публикации в RentLedger.</p>\n<p>RentLedger — бесплатный сервис аналитики доходности, управления аккаунтами и оценки окупаемости для владельцев аккаунтов RentalGames. Для работы с учётными данными регистрация не требуется. Версия 1.1.0 не получает рыночные каталоги, цены или рыночные снимки из внешних источников. Эта политика описывает обработку данных при работе сайта и добровольно выбранных функций.</p>\n<h3>Данные в вашем браузере</h3>\n<p>Сессии, логины аккаунтов, названия игр, начисленные минуты, финансовые операции, вложения, настройки, история изменений и снимки данных хранятся на вашем устройстве. RentLedger использует их для расчётов, импорта, аналитики доходности и восстановления. Данные не отправляются владельцу для облачного хранения, не синхронизируются между устройствами и не передаются в счётчик посещаемости.</p>\n<p>Приложение использует IndexedDB, локальное хранилище браузера и кэш файлов PWA для запуска, настроек, сохранения вашего выбора об аналитике и офлайн-доступа. Мы не запрашиваем пароли Steam или RentalGames, коды доступа и реквизиты банковских карт. Не включайте их в импортируемые отчёты.</p>\n<h3>Сетевые запросы</h3>\n<p>При открытии или обновлении приложения браузер обращается к хостингу GitHub Pages (GitHub, Inc., США). Хостинг доставляет файлы сайта и регистрирует IP-адрес посетителя для обеспечения безопасности; при запросах также могут обрабатываться технические сведения о браузере и время обращения. Обработка и сроки хранения у хостинга определяются его <a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">политикой конфиденциальности</a> и <a href="https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">документацией</a>. Согласно политике GitHub, обработка может происходить в США и других странах, а срок хранения зависит от целей и законных обязанностей провайдера; точный срок хранения журналов IP для Pages не указан. RentLedger не размещает пользовательскую учётную базу на GitHub Pages.</p>\n<h3>Необязательная аналитика посещаемости</h3>\n<p>На сайте https://rentledger.ru/ используется необязательная Яндекс Метрика (счётчик № 115950484). Счётчик загружается только после отдельного добровольного согласия в этом браузере. Цель — понять, какие разделы востребованы, и улучшать приложение. Основание обработки — ваше отдельное добровольное согласие. Отказ не ограничивает ни одной функции RentLedger.</p>\n<p>В Метрику могут передаваться названия посещаемых разделов из заранее заданного списка, время посещения, технические сведения о соединении (включая IP-адрес), браузере, операционной системе и устройстве, а также доступные аналитику псевдонимные идентификаторы браузера. Для подсчёта посещений Метрика может использовать cookie и другие хранилища браузера; виды и сроки действия указаны в <a href="https://www.yandex.ru/support/metrica/ru/general/cookie-usage.html" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">справке Метрики</a>. RentLedger не передаёт логины RG/Steam, названия конкретных аккаунтов и игр из ваших отчётов, историю сессий, финансовые показатели, данные из полей ввода, импортируемые отчёты или резервные копии. Вебвизор, запись действий на экране, запись форм, карты кликов, скроллинга и рекламные функции не используются.</p>\n<p>При первом посещении вы можете принять или отклонить аналитику в баннере. До согласия, после отказа и после отзыва счётчик не загружается. Изменить выбор можно в настройках RentLedger. Отзыв прекращает дальнейший сбор в данном браузере, но не удаляет автоматически уже переданные сведения; по вопросам их удаления можно обратиться к оператору. Очистка данных сайта может сбросить сохранённый выбор. Предварительный выбор, сделанный до запуска счётчика, не запускает сбор. Для начала аналитики требуется новое согласие; ранее сохранённый отказ сохраняется.</p>\n<p>Данные обрабатывает ООО «Яндекс» по поручению оператора согласно <a href="https://yandex.ru/legal/metrica_termsofuse/ru/" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">условиям Метрики</a> и <a href="https://yandex.ru/legal/confidential/ru/" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">политике Яндекса</a>. Доступ к отчётам ограничен владельцем проекта. Для счётчика включены маскирование IP-адресов (полные адреса не сохраняются) и ограниченный режим. Статистика хранится в Российской Федерации в течение 3 лет (по информации службы поддержки Метрики). Для рассмотрения запросов об удалении ранее собранных сведений оператор обращается в поддержку Метрики.</p>\n<h3>Обработка и передача данных</h3>\n<p>Оператор и владелец сайта — физическое лицо, осуществляющее работу сервиса RentLedger. Электронная почта для обращений и заявлений по ст. 15.7 Федерального закона № 149-ФЗ: rentledger@mail.ru. Данные, обработку которых организует оператор, используются для выполнения соглашения с пользователем, обеспечения безопасности при соблюдении его прав, выполнения требований закона либо на основании отдельного согласия (ст. 6 и 9 № 152-ФЗ). Посетительские технические данные обрабатываются автоматически; обращения — автоматизированным и при необходимости неавтоматизированным способом. Согласие не объединяется с принятием Условий использования.</p>\n<p>Мы не продаём и не публикуем учётные данные. GitHub Pages используется для доставки статических файлов сайта; его технические журналы могут обрабатываться за пределами РФ согласно политике GitHub. Данные ваших учётных записей RentLedger не размещаются на этом хостинге. Статистика Метрики по согласию хранится в РФ. Обращения доставляются через Почту Mail. При передаче сведений другим лицам оператор руководствуется применимым законодательством. Внешние сайты используют собственные политики конфиденциальности.</p>\n<h3>Добровольная поддержка проекта</h3>\n<p>Кнопка «Поддержать автора» открывает внешнюю страницу сбора в ЮMoney. Перевод доброволен и не открывает дополнительных функций. RentLedger не встраивает платёжную форму, не получает реквизиты карты, пароли или коды подтверждения и не создаёт базу доноров внутри приложения. Сам перевод выполняет ООО НКО «ЮМани» по <a href="https://yoomoney.ru/document/politika-konfidencialnosti-ooo-nko-yoomoney-530304" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">политике сервиса</a> и <a href="https://yoomoney.ru/document/oferta-170926" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">условиям переводов</a>. ЮMoney самостоятельно определяет сроки обработки и хранения сведений об операциях согласно своей политике, условиям соответствующего сервиса и требованиям законодательства. Владелец может видеть доступные получателю сведения о поступлениях для учёта и разрешения вопросов о переводах; необходимые для этих целей данные сохраняются до достижения цели либо на обязательный срок, установленный законом.</p>\n<h3>Обращения</h3>\n<p>Если вы пишете на rentledger@mail.ru, оператор обрабатывает сообщённые контактные сведения, содержание обращения и переданные материалы, чтобы ответить вам, устранить ошибку или исполнить требования закона. Для получения и хранения сообщений используется Почта Mail (<a href="https://help.mail.ru/legal/terms/mail/privacy/" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">политика сервиса</a>). После достижения цели обработки обращения персональные данные уничтожаются не позднее 30 дней, если для дальнейшего хранения нет предусмотренного законом или договором основания. Данные уничтожаются или обработка прекращается по правилам ст. 21 № 152-ФЗ. Не отправляйте ненужные персональные данные и резервные копии.</p>\n<h3>Резервные копии и удаление</h3>\n<p>Ваши записи хранятся локально до удаления. Корзина хранит удалённые записи до 30 дней; история и снимки могут содержать прежние сведения. Для полной очистки удалите данные сайта в браузере и ненужные внешние копии. Экспортированные файлы находятся под вашим контролем. Очистка хранилища, смена браузера или устройства могут привести к потере данных. Регулярно сохраняйте резервные копии.</p>\n<h3>Безопасность</h3>\n<p>Оператор принимает необходимые организационные и технические меры в отношении обрабатываемых им данных согласно ст. 18.1 и 19 № 152-ФЗ. При предусмотренном законом инциденте уведомляет Роскомнадзор. Режим конфиденциальности в интерфейсе скрывает денежные показатели, но не шифрует базу и не блокирует доступ к устройству. Экспорт может содержать исходные значения.</p>\n<h3>Ваши права</h3>\n<p>Вы можете просматривать, исправлять, экспортировать и удалять локальные записи самостоятельно. В отношении данных, которыми располагает оператор, вы вправе запросить сведения об обработке и доступ, потребовать уточнения, блокирования, уничтожения или прекращения обработки при наличии законных оснований, отозвать согласие и обратиться в Роскомнадзор или суд.</p>\n<p>Запросы направляются на rentledger@mail.ru в порядке ст. 14 № 152-ФЗ. Информация предоставляется не позднее 10 рабочих дней; при мотивированном уведомлении срок может быть продлён до 5 рабочих дней. Для остальных требований действуют специальные сроки закона. Оператор не располагает облачной копией ваших локальных записей. Расчёты статистики не предназначены для принятия решений о людях с юридическими последствиями.</p>\n<h3>Изменения политики</h3>\n<p>При изменении способов обработки данных мы обновим эту политику. Существенные изменения будут обозначены отдельно, а необходимое согласие запрошено до начала соответствующей обработки. Связаться с владельцем по вопросам конфиденциальности можно по адресу rentledger@mail.ru.</p>\n</article>';
var consentMarkup = '<article class="legal-copy" lang="ru"><p class="legal-date">Редакция от 1 января 2027 г.</p><p>Я добровольно разрешаю оператору сервиса RentLedger (физическому лицу, контакт: rentledger@mail.ru) и ООО «Яндекс», действующему по его поручению, обработку данных о посещении разделов, времени визита, технических сведений о браузере, устройстве и соединении, IP-адреса и аналитических идентификаторов, в том числе с использованием cookie, для оценки востребованности разделов и улучшения сервиса. Обработка автоматизированная и включает сбор, запись, хранение, использование, предоставление доступа Яндексу, обезличивание, блокирование и удаление. Статистика хранится у Метрики в РФ 3 года. Согласие предоставляется добровольным нажатием «Принять» и действует до отзыва. Я могу отказаться без ограничения функций RentLedger или отозвать согласие в настройках. Отзыв прекращает дальнейший сбор в этом браузере; запросы об удалении уже полученных данных направляются оператору по указанной почте. Подробности — в Политике конфиденциальности. Предварительный выбор, сделанный до запуска счётчика, не является согласием на активный сбор.</p><p><button class="legal-link" type="button" data-g-action="privacy">Политика конфиденциальности</button></p></article>';
var termsMarkup = '<article class="legal-copy" lang="ru">\n<p class="legal-date">Редакция от 1 января 2027 г. Настоящая редакция действует с даты её первой публичной публикации в RentLedger.</p>\n<h3>1. О сервисе</h3>\n<p>RentLedger — бесплатное приложение для учёта сессий, начисленных минут, финансовых операций и затрат на игры и аккаунты. Владелец сервиса и сайта — физическое лицо. Электронная почта для связи: rentledger@mail.ru. Для работы с записями регистрация в RentLedger не нужна.</p>\n<p>Вы можете пользоваться приложением в браузере или установить его на устройство, вести собственный учёт, анализировать записи и экспортировать свои данные. Перед началом работы ознакомьтесь с этими условиями. Если они вам не подходят, вы можете сохранить свои записи и прекратить использование приложения.</p>\n<p>RentLedger работает независимо от RentalGames, Valve и Steam. Приложение не предоставляет доступ к чужим аккаунтам, не заключает сделки от вашего имени, не хранит деньги и не выполняет переводы, вывод средств или пополнение Steam. Запись об операции в приложении сама по себе не меняет баланс ни на одной платформе.</p>\n<h3>2. Какие данные можно использовать</h3>\n<p>Вводите и импортируйте только сведения, которые вы вправе получить и использовать для своего учёта. Соблюдайте правила источника данных и права других людей. Не добавляйте пароли, коды доступа, платёжные реквизиты или лишние персональные данные. Если для учёта достаточно условного обозначения аккаунта, используйте его.</p>\n<p>Наличие в RentLedger раздела или расчёта не даёт разрешения на аренду, передачу аккаунтов или автоматический сбор сведений на других сайтах. В частности, соглашение Steam запрещает брать плату за пользование аккаунтом и передавать его другим лицам, за исключением случаев, прямо разрешённых применимыми условиями Steam или Valve. Предварительно проверьте правила, относящиеся к вашей ситуации.</p>\n<h3>3. Как читать расчёты</h3>\n<p>Показатели зависят от полноты записей, дат, тарифов, комиссий и округления. Проверяйте период отчёта, пропуски и повторяющиеся строки, особенно при последовательном импорте нескольких месяцев. До подтверждения импорта проверьте предварительный результат. Автоматическая проверка может не распознать записи, если источник изменил их формат.</p>\n<p>Начисления, рублёвый эквивалент минут, доступный остаток и фактическая выплата могут различаться. Сверяйте их с отчётами соответствующего сервиса и выписками. Оценка окупаемости аккаунтов и игр рассчитывается по вашим локальным записям о вложениях и начислениях. Отдельный калькулятор окупаемости, рыночный каталог, автоматическое получение цен и рыночных снимков не входят в версию 1.1.0. Прошлые показатели не гарантируют будущего дохода.</p>\n<p>Используйте расчёты как справочную информацию. Они не заменяют первичные документы, бухгалтерский или налоговый учёт и индивидуальную финансовую консультацию.</p>\n<h3>4. Хранение записей и восстановление</h3>\n<p>Записи сохраняются в хранилище браузера или установленного приложения на вашем устройстве. RentLedger не синхронизирует их между устройствами и не передаёт владельцу для облачного хранения. Другой браузер, профиль, установка или адрес сайта могут открыть отдельное хранилище. Владелец не сможет восстановить ваши записи со своего сервера.</p>\n<p>Регулярно сохраняйте файл JSON вне приложения, особенно перед очисткой данных сайта, сменой адреса или устройства, переустановкой и восстановлением. Если пользуетесь несколькими хранилищами, сделайте экспорт из каждого. Локальные снимки могут исчезнуть вместе с данными сайта.</p>\n<p>В переносимую копию входят сессии, финансовые записи, журнал импорта и затраты на аккаунты и игры. Настройки, выбор по аналитике, автоматические снимки и отдельная локальная ручная копия не переносятся. Записи с истёкшим сроком хранения в корзине в экспорт не включаются.</p>\n<p>Перед восстановлением сохраните текущие данные отдельно. Проверьте источник файла, предварительный результат и режим восстановления. «Заменить всё» заменяет текущие данные учёта данными из файла. При объединении проверьте совпадения. После восстановления сверьте итоговые суммы и количество записей.</p>\n<p>Режим конфиденциальности скрывает суммы на экране. База и экспорт этим режимом не шифруются. Ограничьте доступ к устройству и файлам. Для полной очистки локальных данных удалите данные сайта в каждом используемом хранилище и ненужные внешние копии. В корзине записи могут оставаться до 30 дней, в истории и снимках могут сохраняться прежние значения.</p>\n<h3>5. Конфиденциальность и выбор по аналитике</h3>\n<p>Порядок обработки данных, ваши права и способы обращения описывает <button class="legal-link" type="button" data-g-action="privacy">Политика конфиденциальности</button>. При загрузке и обновлении сайта хостинг получает технические сведения о соединении. GitHub Pages регистрирует IP-адрес для безопасности независимо от выбора по аналитике.</p>\n<p>Использование приложения и принятие этих условий не означают согласия на аналитику посещаемости. Яндекс Метрика загружается только после отдельного добровольного согласия в данном браузере. Предварительное согласие, данное до активации, не запускает сбор. Вы можете отказаться без потери функций и изменить решение в настройках.</p>\n<p>Отзыв прекращает дальнейший сбор в этом браузере. Если вы дали согласие в нескольких браузерах или установках с отдельным хранилищем, проверьте выбор в каждом из них. Для рассмотрения вопроса об удалении уже переданных данных обратитесь к оператору. Сам отзыв не удаляет их автоматически.</p>\n<h3>6. Внешние сервисы и поддержка автора</h3>\n<p>Внешние сайты работают по собственным правилам. «Поддержать автора» открывает страницу ЮMoney. Перевод доброволен, не требуется для использования RentLedger и не открывает дополнительных функций. До подтверждения проверьте получателя, сумму, комиссию и условия перевода на странице платёжного сервиса.</p>\n<p>RentLedger не запрашивает реквизиты карты. Получателю могут быть доступны сведения о поступлении в объёме, который показывает ЮMoney. По вопросам исполнения перевода обратитесь в ЮMoney, по вопросам полученного платежа можно также написать владельцу RentLedger.</p>\n<h3>7. Права на материалы</h3>\n<p>Владелец разрешает бесплатно пользоваться приложением по его назначению, включая установку и сохранение файлов, необходимых для работы без сети. Права на внесённые вами материалы остаются у их правообладателей. Вы сохраняете возможность использовать собственные записи и полученные на их основе расчёты.</p>\n<p>Права на программу, оформление, шрифты, значки, товарные знаки и сторонние материалы принадлежат соответствующим правообладателям. Для компонентов со своими лицензиями действуют условия этих лицензий. Уведомления о лицензиях SVG доступны в файле <a class="legal-link" href="./THIRD-PARTY-NOTICES.txt" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">THIRD-PARTY-NOTICES.txt</a>. Доступ к приложению сам по себе не даёт права распространять чужой каталог, копировать охраняемые материалы или выступать от имени сторонних сервисов. Предусмотренные законом права сохраняются.</p>\n<h3>8. Доступность, изменения и ответственность</h3>\n<p>Для первой загрузки, обновления файлов и перехода на внешние сайты требуется сеть. Работа без сети зависит от того, сохранил ли браузер нужные файлы. Доступность приложения и актуальность сведений из внешних источников могут меняться.</p>\n<p>При изменении условий владелец разместит новую редакцию с датой вступления в силу. Изменения действуют на будущее. Если закон требует отдельного согласия, публикация новой редакции его не заменяет.</p>\n<p>К отношениям по использованию RentLedger применяется законодательство Российской Федерации с сохранением обязательных гарантий, применимых к пользователю. Каждая сторона отвечает за свои действия в пределах, установленных законом. Эти условия не ограничивают право на возмещение вреда и другие права, которые нельзя ограничить соглашением.</p>\n<h3>9. Обращения и защита прав</h3>\n<p>По вопросам работы приложения, обработки данных и прав на материалы напишите на <a class="legal-link" href="mailto:rentledger@mail.ru" rel="noopener noreferrer" referrerpolicy="no-referrer">rentledger@mail.ru</a>. «Обратная связь» открывает почтовый клиент. Вы сами выбираете содержание и отправляете письмо. Не прикладывайте резервные копии, пароли и банковские реквизиты. Для сообщения об ошибке обычно достаточно описать действия и привести обезличенный пример.</p>\n<p>Если вы считаете, что материал нарушает ваши права, укажите, где он расположен и каких прав касается обращение. Вы можете использовать предусмотренный законом порядок подачи заявления, обратиться в уполномоченный орган или суд. Обращение по электронной почте не ограничивает доступные вам способы защиты.</p>\n</article>\n';

// views/onboarding.js?v=2
var ONBOARDING_KEY = "rl-graphite-onboarding-v1";
function createOnboarding(storage, existing = false) {
  let status;
  try {
    status = storage?.getItem(ONBOARDING_KEY);
  } catch {
    status = "done";
  }
  if (status !== "active" && status !== "done") {
    status = existing ? "done" : "active";
    try {
      storage?.setItem(ONBOARDING_KEY, status);
    } catch {
    }
  }
  function finish2() {
    status = "done";
    try {
      storage?.setItem(ONBOARDING_KEY, status);
    } catch {
    }
  }
  return {
    finish: finish2,
    progress(sessions, finance) {
      try {
        if (storage?.getItem(ONBOARDING_KEY) === "done") status = "done";
      } catch {
      }
      const session = sessions.length > 0, financial = finance.length > 0;
      if (session && financial && status === "active") finish2();
      return { visible: status === "active", session, financial };
    }
  };
}
var check = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>';
var steps = [
  { page: "sessions", key: "session", title: "Импортируйте сессии", description: "Импортируйте отчёт RG за один месяц. Для нескольких месяцев повторите импорт.", label: "Импорт сессий" },
  { page: "finance", key: "financial", title: "Импортируйте финансы", description: "Добавьте отчёт финансовых операций для расчёта остатков и выплат.", label: "Импорт финансов" }
];
function onboardingMarkup(progress) {
  const count2 = Number(progress.session) + Number(progress.financial);
  return `<div class="go-head"><div><h2 id="go-title">${count2 ? "Завершите настройку" : "Добро пожаловать в RentLedger"}</h2><p>${count2 ? "Продолжите настройку или начните пользоваться статистикой." : "Импортируйте отчёты RentalGames, чтобы увидеть начисления, аккаунты и баланс."}</p></div><button class="go-skip" type="button" data-go-dismiss>Пропустить</button></div>
 <div class="go-progress"><span>Начало работы</span><span>${count2} из 2</span><div class="go-track" role="progressbar" aria-label="Шаги настройки" aria-valuemin="0" aria-valuemax="2" aria-valuenow="${count2}"><i style="width:${count2 * 50}%"></i></div></div>
 <ol class="go-steps">${steps.map((step, i) => `<li><span class="go-step-symbol${progress[step.key] ? " go-complete" : ""}">${progress[step.key] ? check : i + 1}</span><div><h3>${step.title}</h3>${progress[step.key] ? "" : `<p>${step.description}</p>`}</div>${progress[step.key] ? '<span class="go-status">Готово</span>' : `<button class="button ${!progress.session && i === 0 || progress.session && i === 1 ? "button-primary" : ""}" type="button" data-open-page="${step.page}" data-focus-import="true">${step.label}</button>`}</li>`).join("")}</ol>
 <div class="go-bottom"><div><strong>Уже есть резервная копия?</strong><p>Восстановите данные из JSON-файла.</p></div><button class="button" type="button" data-open-page="backups">Восстановить копию</button></div>
 <button type="button" class="button go-help" data-g-action="guide">Инструкции и помощь</button><p class="go-local">Данные хранятся в этом браузере. Для переноса используйте резервную копию.</p>`;
}
function mountOnboarding(home, controller, getRecords) {
  const section2 = document.createElement("section");
  section2.className = "card go-card";
  section2.hidden = true;
  section2.setAttribute("aria-labelledby", "go-title");
  home.prepend(section2);
  let previous = "";
  function refresh() {
    const { sessions, finance } = getRecords(), progress = controller.progress(sessions, finance);
    const visible = progress.visible;
    section2.hidden = !visible;
    home.classList.toggle("gh-setup-active", visible);
    const key2 = String(progress.session) + String(progress.financial);
    if (visible && key2 !== previous) {
      section2.innerHTML = onboardingMarkup(progress);
      previous = key2;
    }
  }
  section2.addEventListener("click", (event) => {
    if (!event.target.closest("[data-go-dismiss]")) return;
    controller.finish();
    refresh();
    const target = home.querySelector("#gHomeEmpty:not([hidden]) h2, #gHomeChartCard:not([hidden]) h2");
    if (target) {
      target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
    }
  });
  return { refresh };
}

// views/graphite-help.js?v=2
var topics = [
  ["sessions", "Как импортировать сессии?", "В RentalGames откройте историю использования аккаунтов, выберите месяц и скопируйте отчёт целиком. В RentLedger нажмите «Импорт», выберите сессии, вставьте текст или откройте файл CSV, TSV, TXT. Проверьте предпросмотр, исправьте ошибки и подтвердите добавление.", "отчет прокаты статистика"],
  ["months", "Как импортировать историю за несколько месяцев?", "RentalGames позволяет копировать историю использования только за один месяц. Начните с самого раннего нужного месяца: скопируйте его отчёт, импортируйте и проверьте результат. Повторите для каждого следующего месяца отдельно, включая текущий. Не нужно объединять отчёты вручную. Если импортируете текущий месяц повторно, точные дубли будут пропущены. Для просмотра всей истории выберите период «Всё».", "месяц год месяцы январь периоды повтор"],
  ["duplicates", "Что происходит с дублями?", "Точные дубли отображаются в предпросмотре и не добавляются повторно. Возможные совпадения финансовых строк с ручными операциями проверяйте отдельно: если строка RG заменяет ручную операцию, сначала удалите ручную запись. Учитывайте совпадение отдельно только тогда, когда это действительно другая операция.", "повтор дублирование совпадения"],
  ["finance", "Как импортировать финансы?", "Скопируйте отчёт финансовых операций RentalGames или выберите файл CSV, TSV, TXT. В «Импорте» выберите финансы, проверьте даты, операции и суммы, затем подтвердите добавление. Импорт записывает историю для учёта, но не переводит деньги и не выполняет операции в RentalGames.", "баланс минуты рубли выплаты"],
  ["income", "Чем начисления отличаются от выплат?", "Начисления рассчитываются по сессиям и относятся к выбранному периоду. Выплаты отражают операции финансового отчёта и ручные записи. Начисления не означают, что деньги уже поступили на карту.", "доход прибыль карта"],
  ["edit", "Как изменить или удалить сессию?", "Откройте «Сессии», найдите нужную запись и откройте её детали. Используйте доступные действия редактирования или удаления. Перед массовым удалением создайте резервную копию.", "исправить ошибка"],
  ["undo", "Как отменить импорт?", "После добавления используйте «Отменить импорт», если действие доступно в результате импорта. В «Истории» можно проверить события импорта. Перед массовыми исправлениями сохраните копию данных.", "отмена история"],
  ["backup", "Как создать резервную копию?", "Откройте «Резервные копии» через «Настройки» или меню «Ещё». Создайте и скачайте JSON-файл. Храните его отдельно от браузера: очистка данных сайта или удаление PWA могут привести к потере локальных записей. Копия содержит полные данные.", "экспорт скачать сохранение перенос"],
  ["restore", "Как восстановить данные?", "В «Резервных копиях» выберите JSON-файл и проверьте сравнение. «Объединить» добавляет отсутствующие идентификаторы и сохраняет текущую версию при расхождениях. «Заменить всё» заменяет текущие записи данными из копии; требуется отдельное подтверждение. Перед изменением создаётся снимок текущих данных. До подтверждения записи не меняются.", "восстановление бэкап перенос импорт json"],
  ["offline", "Работает ли RentLedger без интернета?", "После первого успешного запуска и сохранения ресурсов приложения можно пользоваться локальными записями, импортировать скопированные отчёты и открывать помощь без сети. Для получения новых отчётов на RentalGames и отправки электронной почты нужна связь.", "офлайн pwa интернет сеть"],
  ["onboarding", "Как вернуться к инструкциям после пропуска настройки?", "Откройте «Настройки» → «Информация и поддержка» → «Помощь». Вы можете использовать инструкции в любое время, даже если настройка завершена или пропущена.", "начало работы онбординг настройка"]
];
var normalize = (value) => String(value).toLocaleLowerCase("ru").replaceAll("ё", "е").trim();
function filterHelp(query2 = "") {
  const words = normalize(query2).split(/\s+/).filter(Boolean);
  return topics.filter((topic) => words.every((word) => normalize(topic.join(" ")).includes(word)));
}
function helpMarkup() {
  return `<div class="hp-home"><section class="hp-faq" aria-labelledby="hp-faq-title">
 <h3 id="hp-faq-title">Частые вопросы</h3>
 <div class="hp-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg><input type="search" id="hp-query" aria-label="Поиск по частым вопросам" placeholder="Найти ответ" maxlength="200"><button type="button" data-hp-clear hidden aria-label="Очистить поиск">×</button></div>
 <p class="hp-count" role="status" aria-live="polite"></p>
 <div class="hp-questions">${topics.map(([id, title2, answer]) => `<details data-hp-id="${id}"><summary>${title2}</summary><p>${answer}</p></details>`).join("")}</div>
 <div class="hp-empty" hidden><p>Ничего не найдено. Попробуйте другой запрос.</p><button type="button" data-hp-clear>Сбросить поиск</button></div>
 </section><aside class="hp-side" aria-label="Начало работы и обратная связь"><section class="hp-card"><h3>Начало работы</h3>
 <p>Следуйте инструкциям или сразу перейдите к нужному действию.</p>
 <ol class="hp-steps"><li><button type="button" data-hp-topic="sessions">Импорт сессий</button></li><li><button type="button" data-hp-topic="months">История за несколько месяцев</button></li><li><button type="button" data-hp-topic="finance">Импорт финансов</button></li><li><button type="button" data-hp-topic="backup">Резервная копия</button></li><li><button type="button" data-hp-topic="restore">Восстановление данных</button></li></ol>
 <div class="hp-actions"><button type="button" data-import-to="sessions">Импортировать сессии</button><button type="button" data-import-to="finance">Импортировать финансы</button><button type="button" data-page="backups">Резервные копии</button><button type="button" data-page="diagnostics">Диагностика</button></div>
 </section><section class="hp-card"><h3>Обратная связь</h3><p>Откроется ваш почтовый клиент. RentLedger не прикрепляет данные и не отправляет письмо автоматически.</p><a class="g-link hp-email" href="mailto:rentledger@mail.ru">rentledger@mail.ru</a></section></aside></div>`;
}
function bindHelp(root) {
  const input = root.querySelector("#hp-query"), rows = [...root.querySelectorAll("[data-hp-id]")];
  const count2 = root.querySelector(".hp-count"), empty3 = root.querySelector(".hp-empty"), clear = root.querySelector(".hp-search [data-hp-clear]");
  function update() {
    const ids = new Set(filterHelp(input.value).map((topic) => topic[0]));
    for (const row2 of rows) {
      row2.hidden = !ids.has(row2.dataset.hpId);
      if (row2.hidden) row2.open = false;
    }
    count2.textContent = "Найдено ответов: " + ids.size;
    empty3.hidden = ids.size !== 0;
    clear.hidden = !input.value;
  }
  input.addEventListener("input", update);
  root.addEventListener("click", (event) => {
    const button2 = event.target.closest("button");
    if (!button2) return;
    if (button2.hasAttribute("data-hp-clear")) {
      input.value = "";
      update();
      input.focus();
    } else if (button2.dataset.hpTopic) {
      input.value = "";
      update();
      const row2 = rows.find((row3) => row3.dataset.hpId === button2.dataset.hpTopic);
      if (row2) {
        row2.open = true;
        row2.querySelector("summary").focus({ preventScroll: true });
        row2.scrollIntoView({ block: "nearest" });
      }
    }
  });
  update();
}

// views/graphite-backups.js?v=3
var fmt3 = (n2) => Number(n2).toLocaleString("ru-RU");
var date = (v, seconds = false) => Number.isFinite(Date.parse(v)) ? new Date(v).toLocaleString("ru-RU", { dateStyle: "medium", timeStyle: seconds ? "medium" : "short" }) : "Дата неизвестна";
var DAYS = [1, 3, 7, 14, 30];
var CHANGES = [10, 25, 50, 100];
var DAY_KEY = "rl-backup-reminder-days";
var CHANGE_KEY = "rl-backup-reminder-changes";
function readReminderConfig(storage) {
  const get = (key2, values, fallback) => {
    try {
      const n2 = Number(storage.getItem(key2));
      return values.includes(n2) ? n2 : fallback;
    } catch {
      return fallback;
    }
  };
  return { days: get(DAY_KEY, DAYS, 7), changes: get(CHANGE_KEY, CHANGES, 50) };
}
var icon = (k) => '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + { shield: "M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Zm-3-11 2 2 4-4", warn: "M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Zm0-15v5m0 4h.01", download: "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4", restore: "M3 11a9 9 0 1 1 3 7M3 5v6h6", archive: "M3 4h18v5H3zM5 9v11h14V9M10 13h4", clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm0-15v5l3 2", list: "M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1", disk: "M4 4h16l2 12H2L4 4Zm-2 12v4h20v-4M6 18h.01", next: "m9 6 6 6-6 6", file: "M5 3h9l5 5v13H5zM14 3v6h5M8 14h8m-8 4h8", x: "M6 6l12 12M6 18 18 6" }[k] + '"/></svg>';
var btn2 = (action3, title2, cls = "", off = false, extra = "") => '<button type="button" class="bk-btn ' + cls + '" data-bk="' + action3 + '"' + (off ? " disabled" : "") + extra + ">" + title2 + "</button>";
function download(data) {
  const name = "RentLedger-" + (/* @__PURE__ */ new Date()).toISOString().slice(0, 10) + ".json";
  const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
  checkBackupSize(blob.size);
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1e3);
}
function mountGraphiteBackups(section2, { onRestored, chooseFile, onStatus }) {
  const wrap = document.createElement("div");
  wrap.className = "prefs pref-backups";
  const select = (key2, values, text) => '<span class="pref-select"><select aria-label="' + (key2 === "days" ? "По времени" : "По числу изменений") + '" data-bk-pref="' + key2 + '">' + values.map((v) => '<option value="' + v + '">' + text(v) + "</option>").join("") + "</select></span>";
  wrap.innerHTML = '<div class="bk-status" role="status" hidden></div><div class="bk-main"></div><div class="bk-columns"><section class="bk-local"><div class="bk-heading"><h3>Автоматические снимки</h3><span class="bk-number"></span></div><div class="pref-panel pref-snaps" aria-live="polite"><p class="g-loading" role="status">Проверяем снимки…</p></div><p class="pref-note">Перед опасными изменениями сохраняется текущее состояние. Новый снимок заменяет самый старый.</p></section><section class="bk-side"><h3>Напоминания</h3><div class="pref-panel"><label class="pref-row"><span class="pref-icon">' + icon("clock") + '</span><span class="pref-copy"><strong>По времени</strong></span>' + select("days", DAYS, (v) => "Через " + v + " " + (v === 1 ? "день" : v === 3 ? "дня" : "дней")) + '</label><label class="pref-row"><span class="pref-icon">' + icon("list") + '</span><span class="pref-copy"><strong>По числу изменений</strong></span>' + select("changes", CHANGES, (v) => "После " + v) + '</label></div><p class="pref-note">На Главной появится напоминание, когда сработает одно из условий.</p><h3>Хранение данных</h3><div class="pref-panel bk-storage"><div>' + icon("disk") + "<strong>В этом браузере</strong></div><p>При очистке данных сайта снимки исчезнут. Для переноса на другое устройство сохраните JSON-файл вне браузера.</p></div></section></div>";
  section2.append(wrap);
  const $ = (s) => wrap.querySelector(s), main = $(".bk-main"), columns = $(".bk-columns");
  const reminder = document.createElement("button");
  reminder.type = "button";
  reminder.className = "bk-reminder";
  reminder.dataset.openPage = "backups";
  reminder.hidden = true;
  reminder.innerHTML = icon("warn") + "<span><strong>Обновите резервную копию</strong><small>Сохраните файл вне браузера</small></span>" + icon("next");
  document.querySelector("#dashboard .gh-home")?.prepend(reminder);
  if (!reminder.isConnected) document.querySelector("#dashboard")?.prepend(reminder);
  let storage;
  try {
    storage = localStorage;
  } catch {
  }
  let config = readReminderConfig(storage), baseline = null, snapshots = [], loaded = false, loadError = false, generation = 0, busy = false, step = "home", source2 = null, mode = "merge", expectedRevision = null, message = "", failed = false, agreed = false;
  const setMessage = (value, error2 = false) => {
    message = value;
    failed = error2;
  };
  const toolbar = (title2) => '<div class="bk-toolbar"><h3>' + title2 + "</h3>" + btn2("home", icon("x"), "bk-close", busy, ' aria-label="Закрыть"') + "</div>";
  const counts = () => fmt3(state.sessions.length) + " сессий · " + fmt3(state.finance.length) + " операций";
  let warning = false, changeCount = null;
  function previewPlan() {
    if (!source2.cached || source2.mode !== mode || source2.revision !== state.revision) {
      const { next, ...summary } = planBackup(backupPayload(), source2.backup, mode);
      source2.cached = summary;
      source2.mode = mode;
      source2.revision = state.revision;
    }
    return source2.cached;
  }
  function paint() {
    const blocked = isStorageBlocked();
    const status = $(".bk-status");
    status.hidden = !message && !busy;
    status.classList.toggle("bk-risk", failed);
    status.replaceChildren();
    status.setAttribute("role", failed ? "alert" : "status");
    if (busy && !message) {
      const loading = document.createElement("span");
      loading.className = "g-loading";
      loading.textContent = step === "confirm" ? "Восстанавливаем данные…" : step === "create" ? "Подготавливаем копию…" : "Проверяем данные…";
      status.append(loading);
    }
    if (message) {
      const glyph2 = document.createElement("span");
      glyph2.className = "bk-status-icon";
      glyph2.innerHTML = feedbackIcon(failed ? "warning" : "success");
      status.append(glyph2);
      const copy = document.createElement("span");
      copy.textContent = failed ? "Не удалось завершить действие." : message;
      status.append(copy);
    }
    if (failed && message) {
      const info2 = document.createElement("details"), label = document.createElement("summary");
      label.textContent = "Подробности ошибки";
      info2.append(label);
      status.lastElementChild.append(info2);
      const detail = document.createElement("p"), reason = message;
      info2.addEventListener("toggle", () => {
        detail.textContent = info2.open ? reason : "";
      });
      info2.append(detail);
    }
    const stamp = baseline?.exportedAt || getLastBackupStamp();
    onStatus?.({ warning, changeCount, stamp, unavailable: blocked || loadError });
    reminder.hidden = !warning;
    reminder.querySelector("small").textContent = changeCount === null ? "Сохраните файл вне браузера" : fmt3(changeCount) + " изменений после копии";
    columns.hidden = ["create", "preview", "confirm"].includes(step);
    main.classList.toggle("bk-panel", step !== "home");
    main.setAttribute("aria-busy", String(busy));
    if (blocked) {
      columns.hidden = true;
      main.innerHTML = '<p class="bk-risk">Запись заблокирована. Можно скачать проверенную базу IndexedDB отдельно для сверки. Старая локальная копия останется без изменений. JSON содержит открытые данные.</p>' + btn2("recovery", busy ? "Проверка…" : "Скачать JSON из IndexedDB", "bk-primary", busy);
      return;
    }
    if (step === "home") {
      const label = baseline ? changeCount === null ? "Не удалось сравнить данные" : changeCount === 0 ? "Все изменения учтены" : fmt3(changeCount) + " изменений с момента создания" : stamp ? "Предыдущая отметка без данных сравнения" : "Файл ещё не подготовлен";
      main.innerHTML = '<div class="bk-top"><div class="bk-title"><span class="' + (warning ? "warn" : "") + '">' + icon(warning ? "warn" : "shield") + "</span><span><small>Последняя копия</small><b>" + escapeHtml(stamp ? date(stamp) : "Не создана") + "</b><small>" + escapeHtml(label) + '</small></span></div><div class="bk-buttons">' + btn2("create", icon("download") + "Создать копию", "bk-primary", busy) + btn2("files", icon("restore") + "Восстановить", "", busy) + "</div></div>" + (warning ? '<p class="bk-risk">Пора обновить копию.</p>' : "");
    } else if (step === "create") {
      main.innerHTML = toolbar("Создать резервную копию") + '<div class="bk-flag">' + icon("file") + " RentLedger-" + (/* @__PURE__ */ new Date()).toISOString().slice(0, 10) + '.json</div><p class="bk-desc">' + counts() + ' · Вложения, снимки минут и журнал действий</p><p class="bk-desc">JSON содержит ваши данные. Храните файл в защищённом месте. Браузер подготовит скачивание; проверьте, что файл сохранился.</p><div class="bk-buttons">' + btn2("save", busy ? "Подготовка…" : "Скачать JSON", "bk-primary", busy) + btn2("home", "Отмена", "", busy) + "</div>";
    } else if (step === "files") {
      main.innerHTML = toolbar("Восстановить из файла") + '<p class="bk-desc">Выберите JSON-файл с устройства или автоматический снимок ниже. Сначала покажем отличия.</p><div class="bk-buttons">' + btn2("file", icon("file") + "Выбрать JSON", "bk-primary", busy) + btn2("home", "Отмена", "", busy) + "</div>";
    } else if (step === "error") {
      main.innerHTML = toolbar("Не удалось проверить копию") + '<p class="bk-risk">Текущие данные не изменились.</p><div class="bk-buttons">' + btn2("file", "Выбрать другой файл", "bk-primary", busy) + btn2("home", "Назад", "", busy) + "</div>";
    } else if (source2) {
      const plan = previewPlan(), replace = mode === "replace", confirm = step === "confirm", stale2 = state.revision !== expectedRevision;
      const table = plan.lines ? '<div class="bk-table-wrap"><table class="bk-table"><thead><tr><th>Данные</th><th>Сейчас</th><th>В копии</th><th>Будет</th></tr></thead><tbody>' + plan.lines.map(([k, a, b, c]) => "<tr><td>" + k + "</td><td>" + fmt3(a) + "</td><td>" + fmt3(b) + '</td><td class="' + (c > a ? "bk-plus" : c < a ? "bk-minus" : "") + '">' + fmt3(c) + "</td></tr>").join("") + "</tbody></table></div>" : "";
      const description = replace ? "Текущие записи будут заменены содержимым копии. Настройки и журнал действий сохранятся." : "Добавятся только записи с отсутствующими идентификаторами. При расхождениях останется текущая версия.";
      const summary = plan.stats ? "Добавится " + fmt3(plan.stats.added) + " · Изменится " + fmt3(plan.stats.changed) + " · Удалится " + fmt3(plan.stats.removed) + (plan.stats.kept ? " · Сохранится текущих версий " + fmt3(plan.stats.kept) : "") + (plan.historyAdded ? " · Записей журнала " + fmt3(plan.historyAdded) : "") : "";
      const canApply = !busy && !stale2 && !plan.error && !!(plan.total || plan.historyAdded);
      main.innerHTML = toolbar(confirm ? replace ? "Подтвердите замену" : "Подтвердите объединение" : "Проверка и сравнение") + '<div class="bk-flag">' + icon("shield") + "<span>Резервная копия · " + escapeHtml(date(source2.backup.exportedAt)) + "</span></div>" + (!confirm ? '<div class="bk-mode" role="group" aria-label="Способ восстановления">' + btn2("merge", "Объединить", "", busy, ' aria-pressed="' + (mode === "merge") + '"') + btn2("replace", "Заменить всё", "", busy, ' aria-pressed="' + replace + '"') + "</div>" : "") + '<p class="bk-desc">' + description + "</p>" + table + '<p class="' + (plan.error || stale2 || replace ? "bk-risk" : "bk-desc") + '">' + escapeHtml(stale2 ? "Данные изменились. Проверьте копию повторно." : (plan.error ? "Для восстановления нужна сверка." : "") || summary || "Данные совпадают.") + "</p>" + (plan.warning ? '<p class="bk-risk" role="status">' + escapeHtml(plan.warning) + "</p>" : "") + '<details class="bk-details"><summary>' + (plan.details?.length ? "Подробнее об отличиях · " + fmt3(plan.total + plan.stats.kept) : "Подробнее о копии") + "</summary><div></div></details>" + (confirm ? '<div class="bk-safe">' + icon("shield") + "<span>Перед изменением создадим снимок текущих данных. После восстановления сверим сохранённые записи.</span></div>" + (replace ? '<label class="bk-agree"><input type="checkbox" ' + (agreed ? "checked " : "") + (busy ? "disabled " : "") + ">Я понимаю, что записи вне копии будут удалены</label>" : "") : "") + '<div class="bk-buttons">' + (stale2 ? btn2("recheck", "Проверить заново", "bk-primary", busy) : confirm ? btn2("apply", busy ? "Восстановление…" : replace ? "Заменить данные" : "Объединить данные", replace ? "bk-danger" : "bk-primary", !canApply || replace && !agreed) : btn2("confirm", "Продолжить", "bk-primary", !canApply)) + btn2(confirm ? "preview" : "home", confirm ? "Назад" : "Отмена", "", busy) + (source2.id && !confirm ? btn2("snapshot-download", "Скачать снимок", "", busy) : "") + "</div>";
      const details = main.querySelector(".bk-details"), label = source2.label;
      details.ontoggle = () => {
        details.querySelector("div").innerHTML = details.open ? "<p>" + escapeHtml(label) + "</p>" + (plan.error ? "<p>" + escapeHtml(plan.error) + "</p>" : "") + (plan.details || []).map((x) => "<p>" + escapeHtml(x.label) + " · " + escapeHtml(x.kind) + "</p>").join("") + (plan.details?.length && plan.total + plan.stats.kept > plan.details.length ? "<p>Показаны первые " + plan.details.length + " отличий.</p>" : "") : "";
      };
    }
    $(".bk-number").textContent = loaded && !loadError ? snapshots.length + " из " + SNAPSHOT_LIMIT : "—";
    $(".pref-snaps").innerHTML = loadError ? "Не удалось прочитать локальные снимки." : !loaded ? '<p class="g-loading" role="status">Проверяем снимки…</p>' : snapshots.length ? snapshots.map((s) => '<button type="button" class="pref-row" data-bk="snapshot" data-id="' + Number(s.id) + '"' + (busy ? " disabled" : "") + '><span class="pref-icon">' + icon("archive") + '</span><span class="pref-copy"><strong>' + escapeHtml(date(s.createdAt, true)) + "</strong><small>" + escapeHtml(SNAPSHOT_NAMES[s.stage] || "Локальный снимок") + " · " + fmt3(s.sessions) + " сесс. · " + fmt3(s.finance) + " оп.</small></span>" + icon("next") + "</button>").join("") : '<p class="bk-desc">Снимков пока нет.</p>';
    $('[data-bk-pref="days"]').value = String(config.days);
    $('[data-bk-pref="changes"]').value = String(config.changes);
  }
  function computeReminder() {
    const r = reminderStatus({ base: baseline, current: backupPayload(), stamp: baseline?.exportedAt, ...config });
    warning = r.warning;
    changeCount = r.count;
  }
  async function refresh(includeSnapshots = true) {
    const id = ++generation;
    if (isStorageBlocked()) {
      paint();
      return;
    }
    try {
      const [b, s] = await Promise.all([readManualBackup(), includeSnapshots ? snapshotSummaries() : Promise.resolve(null)]);
      if (id !== generation) return;
      baseline = b;
      if (s) {
        snapshots = s;
        loaded = true;
        loadError = false;
      }
    } catch {
      if (id !== generation) return;
      loaded = true;
      loadError = true;
    }
    computeReminder();
    paint();
  }
  function preview(backup, label, id = null) {
    const check2 = core_default.validateBackup(backup);
    if (!check2.ok) {
      step = "error";
      setMessage("Проверка не пройдена: " + check2.errors.slice(0, 3).join(" "), true);
      source2 = null;
    } else {
      source2 = { backup, label, id };
      step = "preview";
      mode = "merge";
      expectedRevision = state.revision;
      agreed = false;
      setMessage("");
    }
    paint();
    main.querySelector("button")?.focus({ preventScroll: true });
  }
  function fileError(error2) {
    step = "error";
    source2 = null;
    setMessage(error2, true);
    paint();
  }
  wrap.addEventListener("change", (e) => {
    if (e.target.matches(".bk-agree input")) {
      agreed = e.target.checked;
      const apply = $('[data-bk="apply"]');
      if (apply) {
        const p = previewPlan();
        apply.disabled = !agreed || state.revision !== expectedRevision || !!p.error || !(p.total || p.historyAdded);
      }
      return;
    }
    if (e.target.dataset.bkPref) {
      const key2 = e.target.dataset.bkPref;
      config[key2] = Number(e.target.value);
      try {
        storage.setItem(key2 === "days" ? DAY_KEY : CHANGE_KEY, String(config[key2]));
        setMessage("");
      } catch {
        setMessage("Не удалось сохранить настройку напоминания.", true);
      }
      computeReminder();
      paint();
    }
  });
  wrap.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-bk]");
    if (!b || b.disabled || busy) return;
    const action3 = b.dataset.bk;
    setMessage("");
    if (action3 === "recovery") {
      busy = true;
      paint();
      try {
        const data = await readRecoveryLedger();
        download(backupPayload(data));
        setMessage("Копия IndexedDB подготовлена. Проверьте скачанный файл. Запись остаётся заблокированной.");
      } catch (error2) {
        setMessage(error2.message, true);
      }
      busy = false;
      paint();
      return;
    }
    if (["home", "create", "files", "preview", "confirm"].includes(action3)) {
      step = action3;
      agreed = false;
      if (action3 === "home") source2 = null;
      paint();
    } else if (action3 === "file") {
      chooseFile();
      return;
    } else if (action3 === "merge" || action3 === "replace") {
      mode = action3;
      agreed = false;
      paint();
    } else if (action3 === "recheck") {
      expectedRevision = state.revision;
      step = "preview";
      agreed = false;
      paint();
    } else if (action3 === "snapshot") {
      busy = true;
      paint();
      try {
        const s = await readSnapshot(b.dataset.id);
        if (!s) throw new Error("Снимок больше недоступен.");
        busy = false;
        preview(s.backup, SNAPSHOT_NAMES[s.stage] || "Снимок", s.id);
      } catch (error2) {
        busy = false;
        fileError(error2.message);
      }
    } else if (action3 === "snapshot-download") {
      try {
        download(source2.backup);
        showToast("Снимок подготовлен к скачиванию");
      } catch (error2) {
        setMessage(error2.message, true);
        paint();
      }
    } else if (action3 === "save") {
      busy = true;
      paint();
      try {
        await withStorageLock(async () => {
          if (isStorageBlocked() || !await verifyRevision()) throw new Error("Локальные данные прочитаны не полностью. Повторите после обновления.");
          const data = backupPayload();
          if (!core_default.validateBackup(data).ok) throw new Error("Данные не прошли проверку.");
          download(data);
          try {
            await saveManualBackup(data);
            baseline = data;
            if (!markBackupExported(data.exportedAt)) setMessage("JSON подготовлен, но не удалось обновить отметку в настройках.", true);
            else setMessage("JSON подготовлен к скачиванию. Проверьте сохранение файла.");
          } catch {
            setMessage("JSON подготовлен, но не удалось сохранить отметку для напоминаний.", true);
          }
        });
        step = "home";
      } catch (error2) {
        setMessage(error2.message, true);
      }
      busy = false;
      await refresh();
    } else if (action3 === "apply") {
      if (step !== "confirm" || mode === "replace" && !agreed) return;
      busy = true;
      paint();
      let result;
      try {
        result = await restoreGraphiteBackup({ source: source2.backup, mode, expectedRevision });
      } catch (error2) {
        result = { error: error2.message };
      }
      busy = false;
      if (result.error) {
        setMessage(result.error, true);
        if (result.stale) {
          step = "preview";
          agreed = false;
        }
        paint();
      } else {
        step = "home";
        source2 = null;
        setMessage("Восстановление завершено. Проверка пройдена. Предыдущее состояние доступно в снимках.");
        onRestored();
        await refresh();
      }
    }
    if (action3 !== "file") main.querySelector("button")?.focus({ preventScroll: true });
  });
  paint();
  return { refresh, preview, fileError, leave() {
    if (!busy) {
      step = "home";
      source2 = null;
      setMessage("");
      paint();
    }
  } };
}

// version.js?v=13
var APP_VERSION = "1.2.0";

// ui.js
function escapeHtml2(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
var toastTimer2 = null;
var toastDeadline2 = 0;
var toastRemaining2 = 0;
var toastActive2 = false;
var getToast2 = () => document.getElementById("toast");
function hideToast2() {
  const toast = getToast2();
  if (!toast) return;
  clearTimeout(toastTimer2);
  toastTimer2 = null;
  toastActive2 = false;
  toastRemaining2 = 0;
  toast.classList.remove("show");
  toast.inert = true;
}
function toastPaused2(toast) {
  return toast.matches(":hover") || toast.contains(document.activeElement);
}
function pauseToast2() {
  if (!toastActive2 || !toastTimer2) return;
  clearTimeout(toastTimer2);
  toastTimer2 = null;
  toastRemaining2 = Math.max(0, toastDeadline2 - Date.now());
}
function resumeToast2() {
  const toast = getToast2();
  if (!toast || !toastActive2 || toastTimer2 || toastRemaining2 <= 0 || toastPaused2(toast)) return;
  toastDeadline2 = Date.now() + toastRemaining2;
  toastTimer2 = setTimeout(hideToast2, toastRemaining2);
}
var toastElement2 = typeof document === "undefined" ? null : getToast2();
if (toastElement2) {
  toastElement2.addEventListener("mouseenter", pauseToast2);
  toastElement2.addEventListener("mouseleave", resumeToast2);
  toastElement2.addEventListener("focusin", pauseToast2);
  toastElement2.addEventListener("focusout", (event) => {
    if (!toastElement2.contains(event.relatedTarget)) queueMicrotask(resumeToast2);
  });
}

// views/diagnostics.js?v=152
var SHELL_GENERATION = "v152";
var { sessionKey, financeRecordError: financeRecordError2 } = core_default;
function renderDiagnostics() {
  const dup = groupBy(state.sessions, sessionKey), dups = [...dup.values()].reduce((n2, r) => n2 + (r.length > 1 ? r.length - 1 : 0), 0);
  const financeFieldsOk = state.finance.every((x) => !financeRecordError2(x));
  let html = '<div class="card"><div class="row"><span>Версия приложения</span><strong>' + escapeHtml2(APP_VERSION) + " · Оболочка " + SHELL_GENERATION + '</strong></div><div class="row"><span>Импортированные сессии</span><strong>' + state.sessions.length + '</strong></div><div class="row"><span>Повторяющиеся сессии</span><strong class="' + (dups ? "warning" : "status-good") + '">' + dups + '</strong></div><div class="row"><span>Финансовые операции</span><strong>' + state.finance.length + '</strong></div><div class="row"><span>Дубликаты финансовых операций</span><strong>' + countFinanceDuplicates(state.finance) + '</strong></div><div class="row"><span>Проверка обязательных полей финансов</span><strong class="' + (financeFieldsOk ? "status-good" : "warning") + '">' + (financeFieldsOk ? "Пройдена" : "Есть проблемы") + "</strong></div></div>";
  if (state.storageWarnings.length) html += '<div class="card" style="margin-top:16px"><h2>Предупреждения хранилища</h2><ul>' + state.storageWarnings.map((w) => '<li class="warning">' + escapeHtml2(w) + "</li>").join("") + "</ul></div>";
  const quarantine = getQuarantineEntries(), kinds = Object.keys(quarantine);
  if (kinds.length) {
    const labels2 = { sessions: "Сессии", finance: "Финансовые операции", "import-log": "Журнал изменений", "account-costs": "Стоимость игр" };
    html += '<div class="card" style="margin-top:16px"><h2>Карантин повреждённых данных</h2><div class="sub">Исходные данные сохранены до перезаписи. Скачайте файл, чтобы разобрать записи вручную.</div><div class="import-controls">' + kinds.map((kind) => '<button class="button" type="button" data-quarantine-download="' + escapeHtml2(kind) + '">' + escapeHtml2(labels2[kind] || kind) + " · " + quarantine[kind].length + " сохран.</button>").join("") + "</div></div>";
  }
  html += '<div class="card" style="margin-top:16px"><h2>Офлайн-режим</h2><div class="row"><span>Service Worker</span><strong id="pwaStatus" role="status">Проверка…</strong></div><div class="import-controls"><button class="button" id="pwaCheck" type="button">Проверить обновление</button></div><div class="sub" id="pwaUpdateNote"></div></div>';
  document.getElementById("diagnosticsContent").innerHTML = html;
  bindPwaDiagnostics(document.getElementById("pwaStatus"), document.getElementById("pwaUpdateNote"), document.getElementById("pwaCheck"));
}
function bindPwaDiagnostics(status, note2, button2, checkNow = false) {
  const sw = typeof navigator === "undefined" ? null : navigator.serviceWorker;
  if (!sw) {
    status.textContent = "Недоступен";
    note2.textContent = "Откройте приложение в поддерживаемом браузере по HTTPS.";
    button2.disabled = true;
    return;
  }
  async function refresh(check2 = false) {
    try {
      const registration = await sw.getRegistration();
      if (!registration) {
        status.textContent = "Не зарегистрирован";
        note2.textContent = "Для офлайн-запуска нужна успешная установка. Проверьте подключение и перезагрузите страницу.";
        return;
      }
      if (check2) await registration.update();
      status.textContent = sw.controller?.state === "activated" ? "Активен" : registration.installing ? "Устанавливается" : "Ожидает активации";
      note2.textContent = registration.waiting ? "Обновление готово. Завершите редактирование, закройте все окна RentLedger и откройте приложение снова." : registration.installing ? "Загружается новая версия. Повторите проверку после установки." : checkNow && check2 && !registration.waiting && sw.controller ? "Проверка завершена. Обновлений не найдено." : sw.controller ? "Страница контролируется Service Worker." : "Откройте приложение повторно после установки.";
    } catch (error2) {
      status.textContent = sw.controller ? "Активен" : "Не удалось проверить";
      note2.textContent = "Проверка обновления не удалась. Проверьте подключение.";
    }
  }
  button2.onclick = async () => {
    button2.disabled = true;
    try {
      await refresh(true);
    } finally {
      button2.disabled = false;
    }
  };
  if (checkNow) button2.onclick();
  else refresh();
}

// views/graphite-settings.js?v=11
var glyphs = {
  check: "m5 12 4 4L19 6",
  calendar: "M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M8 14h2m4 0h2M8 17h2",
  shield: "m12 3 9 4v5q0 5-9 10-9-5-9-10V7z",
  update: "M20 5v6h-6m6 0a8 8 0 1 0-3 7",
  help: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 10a3 3 0 1 1 4 2.8q-1 .3-1 1.7M12 17h.01",
  terms: "M5 3h10l4 4v14H5zM14 3v6h5M9 13h6m-6 4h5",
  mail: "M3 5h18v14H3zM3 6l9 7 9-7",
  support: "M12 21 4 13C-2 6 6 0 12 6c6-6 14 0 8 7Z",
  drive: "M5 5h14l3 10v4H2v-4zM2 15h20m-5 2h2",
  next: "m9 6 6 6-6 6",
  diagnostics: "M2 12h5l3-9 4 18 3-9h5"
};
var icon2 = (k) => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="' + glyphs[k] + '"/></svg>';
var mini = (kind) => '<span class="pref-demo pref-' + kind + '"><span class="pref-window"><span class="pref-rail"><i></i><i></i><i></i><i></i><i></i></span><span class="pref-main"><i></i><i></i><span class="pref-mini-chart"><svg viewBox="0 0 124 30" preserveAspectRatio="none" fill="none" aria-hidden="true"><path d="M2 26 17 20 30 23 43 12 55 18 69 8 82 14 96 4 110 9 122 2" stroke="currentColor"/></svg></span></span></span></span>';
var themes = { light: "Светлая", dark: "Тёмная", system: "Системная" };
function row(glyph2, title2, attrs, sub = "", value = "") {
  const tag = attrs.startsWith("href") ? "a" : "button";
  return `<${tag} class="pref-row" ${tag === "button" ? 'type="button"' : ""} ${attrs}>
   <span class="pref-icon">${icon2(glyph2)}</span><span class="pref-copy"><strong>${title2}</strong>${sub ? "<small>" + sub + "</small>" : ""}</span>
   ${value ? '<span class="pref-value">' + value + "</span>" : ""}${icon2("next")}</${tag}>`;
}
var group = (key2, label, body, note2 = "") => `<section aria-labelledby="pref-${key2}"><h2 id="pref-${key2}">${label}</h2><div class="pref-panel">${body}</div>${note2}</section>`;
var sheet = (key2, title2, body) => `<dialog class="g-dialog pref-sheet" id="pref-${key2}-panel" aria-labelledby="pref-${key2}-title">
 <div class="g-dialog-head"><h2 id="pref-${key2}-title">${title2}</h2><button type="button" data-pref-close aria-label="Закрыть">×</button></div>${body}</dialog>`;
function settingsMarkup() {
  const samples = Object.entries(themes).map(([v, label]) => `<button type="button" data-pref-theme="${v}" aria-pressed="false">
   <span class="pref-sample" aria-hidden="true">${v === "dark" ? "" : mini("day")}${v === "light" ? "" : mini("night")}</span>
   <span class="pref-caption">${label}<span class="pref-dot">${icon2("check")}</span></span></button>`).join("");
  const appearance = '<div class="pref-themes" role="group" aria-label="Тема оформления">' + samples + "</div>" + row("calendar", "Период по умолчанию", 'data-pref-open="period" aria-haspopup="dialog"', "", '<span class="pref-current"></span>');
  const privacy = row("shield", "Аналитика использования", 'data-pref-open="metrics" aria-haspopup="dialog"', "Яндекс Метрика", '<span class="pref-metric-state"></span>');
  const data = row("drive", "Резервные копии", 'data-open-page="backups"', '<span class="pref-backup-status"></span>') + row("diagnostics", "Диагностика", 'data-open-page="diagnostics"');
  const about = row("update", "Проверить обновления", 'data-pref-open="update" aria-haspopup="dialog"', "Текущая версия", APP_VERSION) + row("help", "Помощь", 'data-g-action="help" aria-haspopup="dialog"') + row("shield", "Политика конфиденциальности", 'data-g-action="privacy" aria-haspopup="dialog"') + row("terms", "Условия использования", 'data-g-action="terms" aria-haspopup="dialog"') + row("mail", "Обратная связь", 'href="mailto:rentledger@mail.ru"') + row("support", "Поддержать автора", 'href="https://yoomoney.ru/fundraise/1ME8QDJ4L19.261227" data-support-link target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer"');
  return '<div class="prefs"><div>' + group("appearance", "Оформление", appearance) + group("privacy", "Конфиденциальность", privacy, '<p class="pref-caption-note">Аналитика необязательна и не влияет на работу приложения.</p>') + group("data", "Данные", data) + "</div><div>" + group("about", "О приложении", about) + '<p class="pref-auto" role="status"></p></div></div>' + sheet("period", "Период по умолчанию", Object.entries(PERIOD_LABELS).map(([v, l]) => `<button type="button" data-pref-period value="${v}">${l}${icon2("check")}</button>`).join("")) + sheet("metrics", "Аналитика использования", `<p>Яндекс Метрика получает сведения о просмотрах разделов и технические данные соединения. Логины, суммы, история и содержимое полей не отправляются. Отказ не ограничивает работу RentLedger.</p>
    <p class="pref-metrica-status" role="status"></p>
    <button type="button" data-g-action="consent">Условия согласия на аналитику</button>
    <button type="button" data-metrica-choice="yes">Разрешить аналитику</button>
    <button type="button" data-metrica-choice="no">Отказаться / отозвать согласие</button>`) + sheet("update", "Проверка обновлений", `<p>RentLedger ${APP_VERSION}</p><strong class="pref-worker"></strong><p role="status" class="pref-update-note"></p><button type="button" data-pref-check>Проверить ещё раз</button>`);
}
function mountGraphiteSettings(section2, { preferences: preferences2, chooseTheme, choosePeriod, metrica: metrica2 }) {
  section2.innerHTML = settingsMarkup();
  const $ = (s) => section2.querySelector(s);
  function refresh() {
    section2.querySelectorAll("[data-pref-theme]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.prefTheme === preferences2.theme)));
    section2.querySelectorAll("[data-pref-period]").forEach((b) => b.setAttribute("aria-pressed", String(b.value === preferences2.period)));
    $(".pref-current").textContent = { month: "Месяц", all: "Всё" }[preferences2.period] || PERIOD_LABELS[preferences2.period];
    const state2 = metrica2?.allowed ? "Включена" : "Отключена";
    $(".pref-metric-state").textContent = state2;
    $(".pref-metrica-status").textContent = metrica2?.failed ? "Не удалось сохранить выбор. Сбор остановлен в этом окне. Проверьте настройки хранилища." : !metrica2?.enabled && metrica2?.choice === "yes" ? "Выбор сохранён. На этом адресе сбор отключён. Перед запуском потребуется подтверждение." : metrica2?.choice === "no" ? "Отказ сохранён. Аналитика отключена." : "Аналитика " + state2.toLowerCase() + ".";
    $('[data-metrica-choice="yes"]').disabled = !metrica2 || metrica2.choice === "yes";
    const status = $(".pref-auto");
    status.classList.toggle("pref-error", preferences2.unavailable);
    status.textContent = preferences2.unavailable ? "Хранилище недоступно. Изменения могут действовать только до перезагрузки." : "Изменения настроек сохраняются автоматически.";
  }
  function backupStatus({ warning, changeCount, stamp, unavailable }) {
    const el = $(".pref-backup-status");
    el.classList.toggle("pref-error", warning || unavailable);
    el.textContent = unavailable ? "Не удалось проверить" : warning ? "Требуется обновить" : !stamp ? "Ещё не создана" : changeCount === 0 ? "Актуальна" : backupStatusLabel(stamp);
  }
  section2.addEventListener("click", (event) => {
    const target = event.target;
    if (target.matches("dialog")) {
      const r = target.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) target.close();
      return;
    }
    const b = target.closest("button");
    if (!b) return;
    const { prefTheme, prefOpen, metricaChoice } = b.dataset;
    if (prefTheme) {
      chooseTheme(prefTheme);
      refresh();
    }
    if (prefOpen) {
      const dialog = $("#pref-" + prefOpen + "-panel");
      dialog.showModal();
      dialog.scrollTop = 0;
      if (prefOpen === "update") bindPwaDiagnostics($(".pref-worker"), $(".pref-update-note"), $("[data-pref-check]"), true);
    }
    if (b.hasAttribute("data-pref-period")) {
      choosePeriod(b.value);
      refresh();
      b.closest("dialog").close();
    }
    if (b.hasAttribute("data-pref-close")) b.closest("dialog").close();
    if (metricaChoice) metrica2?.choose(metricaChoice === "yes");
  });
  metrica2?.subscribe(refresh);
  refresh();
  return { refresh, backupStatus };
}

// views/comparison.js?v=5
var {
  getPeriodRange: getPeriodRange5,
  isInPeriod: isInPeriod3,
  isInPreviousPeriod: isInPreviousPeriod2,
  parseDateTime: parseDateTime4,
  accountKey: accountKey6,
  gameKey: gameKey5,
  normalizeAccount: normalizeAccount3,
  normalizeGame: normalizeGame3,
  incomeForMinutes,
  dayKey: dayKey3,
  monthKey: monthKey4
} = core_default;
var midnight2 = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
var addDays = (d, n2) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n2);
var calendarDays2 = (a, b) => Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5);
var alphabet = (a, b) => a.name.localeCompare(b.name, "ru");
var fresh = () => ({ minutes: 0, count: 0, maxMinutes: 0 });
function add(stat, minutes) {
  stat.minutes += minutes;
  stat.count++;
  stat.maxMinutes = Math.max(stat.maxMinutes, minutes);
}
var finish = (stat) => ({ ...stat, income: incomeForMinutes(stat.minutes), average: stat.count ? stat.minutes / stat.count : null });
var empty = () => finish(fresh());
function aggregate(rows) {
  const total = fresh(), maps = { game: /* @__PURE__ */ new Map(), account: /* @__PURE__ */ new Map() }, days = /* @__PURE__ */ new Set();
  for (const row2 of rows) {
    add(total, row2.minutes);
    days.add(dayKey3(row2.date));
    for (const cut of ["game", "account"]) {
      const key2 = row2[cut], stat = maps[cut].get(key2) || fresh();
      add(stat, row2.minutes);
      maps[cut].set(key2, stat);
    }
  }
  return { ...finish(total), maps, activeDays: days.size, accounts: maps.account.size, games: maps.game.size };
}
function buildAnalytics(rows, mode, filters = {}, today = /* @__PURE__ */ new Date()) {
  const period = getPeriodRange5(mode, today);
  const names3 = { account: /* @__PURE__ */ new Map(), game: /* @__PURE__ */ new Map() }, current = [], previous = [];
  let first = null, last = null;
  for (const row2 of rows) {
    const date3 = parseDateTime4(row2.startedAt), minutes = Number(row2.duration);
    const account = accountKey6(row2.account), game = gameKey5(row2.game);
    if (!date3 || !Number.isFinite(minutes) || minutes <= 0 || !account || !game) continue;
    if (!names3.account.has(account)) names3.account.set(account, normalizeAccount3(row2.account));
    if (!names3.game.has(game)) names3.game.set(game, normalizeGame3(row2.game));
    if (!first || date3 < first) first = date3;
    if (!last || date3 > last) last = date3;
    if (filters.account && account !== filters.account || filters.game && game !== filters.game) continue;
    const value = { date: date3, minutes, account, game };
    if (isInPeriod3(date3, period)) current.push(value);
    else if (isInPreviousPeriod2(date3, period)) previous.push(value);
  }
  const range = period.start ? { start: period.start, end: period.end } : first ? { start: midnight2(first), end: addDays(last, 1) } : null;
  const priorRange = period.compare ? { start: period.previousStart, end: period.previousEnd } : null;
  const now = aggregate(current), before = aggregate(previous);
  const groups = {};
  for (const cut of ["game", "account"]) {
    groups[cut] = [.../* @__PURE__ */ new Set([...now.maps[cut].keys(), ...before.maps[cut].keys()])].map((key2) => {
      const active = now.maps[cut].has(key2) ? finish(now.maps[cut].get(key2)) : empty();
      const prior = before.maps[cut].has(key2) ? finish(before.maps[cut].get(key2)) : empty();
      return { key: key2, name: names3[cut].get(key2), active, prior };
    });
  }
  const options = Object.fromEntries(Object.entries(names3).map(([k, map]) => [k, [...map].map(([key2, name]) => ({ key: key2, name })).sort(alphabet)]));
  return {
    period,
    range,
    priorRange,
    days: range ? calendarDays2(range.start, range.end) : 0,
    current,
    previous,
    now,
    before,
    groups,
    options
  };
}
var contributionValue = (stat) => stat.income;
var contributionDelta = (item) => contributionValue(item.active) - contributionValue(item.prior);
function contributionPage(items, { compare, expanded = false, query: query2 = "", sort: sort2 = "impact", page: page2 = 0 } = {}) {
  const value = (item) => contributionValue(item.active);
  const diff = (item) => contributionDelta(item);
  const fallback = compare ? "impact" : "amount";
  const allowed = [...compare ? ["impact", "up", "down"] : [], "amount", "sessions", "az"];
  const selected = expanded && allowed.includes(sort2) ? sort2 : fallback;
  const order = {
    impact: (a, b) => Math.abs(diff(b)) - Math.abs(diff(a)),
    up: (a, b) => diff(b) - diff(a),
    down: (a, b) => diff(a) - diff(b),
    amount: (a, b) => value(b) - value(a),
    sessions: (a, b) => b.active.count - a.active.count,
    az: alphabet
  };
  const normalize2 = (s) => gameKey5(s).replace(/[’'ʼ:.,-]/g, "");
  const matches = items.filter((item) => !expanded || normalize2(item.name).includes(normalize2(query2))).sort((a, b) => order[selected](a, b) || alphabet(a, b));
  const size = expanded ? 10 : 5, lastPage = Math.max(0, Math.ceil(matches.length / size) - 1);
  const index = expanded ? Math.max(0, Math.min(lastPage, page2)) : 0;
  const visible = matches.slice(index * size, (index + 1) * size);
  const metric = (item) => compare ? diff(item) : value(item);
  const remainder = items.reduce((sum, item) => sum + metric(item), 0) - visible.reduce((sum, item) => sum + metric(item), 0);
  return { visible, total: items.length, matched: matches.length, page: index, lastPage, size, sort: selected, allowed, remainder };
}
function grainOptions(model) {
  const days = Math.max(model.days, model.priorRange ? calendarDays2(model.priorRange.start, model.priorRange.end) : 0);
  return [...days <= 100 ? ["day"] : [], ...days <= 730 ? ["week"] : [], ...days <= 3653 ? ["month"] : [], "year"];
}
function defaultGrain(model) {
  const options = grainOptions(model);
  if (model.period.mode === "year" || !options.includes("day") && options.includes("month")) return "month";
  return options[0];
}
function bucketStart(date3, grain, start) {
  if (grain === "day") return midnight2(date3);
  if (grain === "week") return addDays(start, Math.floor(calendarDays2(start, date3) / 7) * 7);
  if (grain === "month") return new Date(date3.getFullYear(), date3.getMonth(), 1);
  return new Date(date3.getFullYear(), 0, 1);
}
function nextBucket(d, grain) {
  if (grain === "day" || grain === "week") return addDays(d, grain === "week" ? 7 : 1);
  if (grain === "month") return new Date(d.getFullYear(), d.getMonth() + 1, 1);
  return new Date(d.getFullYear() + 1, 0, 1);
}
var keyFor = (d, grain) => grain === "month" ? monthKey4(d) : grain === "year" ? String(d.getFullYear()) : dayKey3(d);
function series(rows, range, grain) {
  if (!range) return [];
  const totals = /* @__PURE__ */ new Map();
  for (const row2 of rows) {
    const key2 = keyFor(bucketStart(row2.date, grain, range.start), grain);
    const stat = totals.get(key2) || fresh();
    add(stat, row2.minutes);
    totals.set(key2, stat);
  }
  const points = [];
  for (let d = bucketStart(range.start, grain, range.start); d < range.end; d = nextBucket(d, grain)) {
    const start = d < range.start ? range.start : d, next = nextBucket(d, grain), end = next > range.end ? range.end : next;
    const stat = finish(totals.get(keyFor(d, grain)) || fresh());
    points.push({ start, end, ...stat });
  }
  return points;
}
function buildAnalyticsTrend(model, grain) {
  const safe = grainOptions(model).includes(grain) ? grain : defaultGrain(model);
  return { grain: safe, current: series(model.current, model.range, safe), previous: series(model.previous, model.priorRange, safe) };
}
function incomeShares(model, cut) {
  const total = model.now.income;
  if (!total) return [];
  const parts = model.groups[cut].filter((item) => item.active.income > 0).map((item) => ({ key: item.key, name: item.name, income: item.active.income })).sort((a, b) => b.income - a.income || alphabet(a, b));
  if (parts.length > 5) {
    const rest = parts.splice(5);
    parts.push({ key: null, name: "Остальные (" + rest.length + ")", income: rest.reduce((sum, x) => sum + x.income, 0) });
  }
  return parts.map((part) => ({ ...part, share: part.income / total }));
}
function activityStats({ range, current, days, now }) {
  const size = Math.max(1, Math.ceil(days / 31));
  const buckets = Array.from({ length: Math.ceil(days / size) }, (_, i) => ({
    ...fresh(),
    start: addDays(range.start, i * size),
    end: addDays(range.start, Math.min(days, (i + 1) * size))
  }));
  const daily = /* @__PURE__ */ new Map();
  for (const { date: date3, minutes } of current) {
    const offset = calendarDays2(range.start, date3);
    const day = daily.get(offset) || { ...fresh(), start: midnight2(date3), end: addDays(date3, 1) };
    add(day, minutes);
    daily.set(offset, day);
    add(buckets[Math.floor(offset / size)], minutes);
  }
  let best = null, peak = 0;
  for (const day of daily.values()) {
    if (!best || day.minutes > best.minutes || day.minutes === best.minutes && day.start < best.start) best = day;
    peak = Math.max(peak, day.count);
  }
  return { buckets: buckets.map(finish), best: best && finish(best), peak, mean: days ? now.count / days : null };
}

// views/analytics-chart.js?v=2
var number = (n2) => n2.toLocaleString("ru-RU", { maximumFractionDigits: 1 });
function rangeLabel(range) {
  if (!range) return "За всё время";
  const last = new Date(range.end.getTime() - 1);
  const showYear = range.start.getFullYear() !== last.getFullYear() || last.getFullYear() !== (/* @__PURE__ */ new Date()).getFullYear();
  if (range.start.getFullYear() !== last.getFullYear() || range.start.getMonth() !== last.getMonth()) {
    const numeric2 = (d) => d.toLocaleDateString("ru-RU", { year: "2-digit", month: "2-digit", day: "2-digit" });
    return numeric2(range.start) + "–" + numeric2(last);
  }
  const date3 = (d) => d.toLocaleDateString("ru-RU", { day: "numeric", month: "short", ...showYear ? { year: "2-digit" } : {} }).replace(/ г\.$/, "");
  if (range.start.getMonth() === last.getMonth() && range.start.getFullYear() === last.getFullYear() && range.start.getDate() !== last.getDate())
    return range.start.getDate() + "–" + date3(last);
  return date3(range.start) === date3(last) ? date3(range.start) : date3(range.start) + " – " + date3(last);
}
var tick = (n2) => Math.abs(n2) >= 1e3 ? number(n2 / 1e3) + " тыс." : n2.toLocaleString("ru-RU", { maximumFractionDigits: 2 });
var shortDate = (d, grain) => d.toLocaleDateString("ru-RU", grain === "year" ? { year: "numeric" } : grain === "month" ? { month: "short", year: "2-digit" } : { day: "numeric", month: "short" });
var coords2 = (p) => p.x.toFixed(2) + " " + p.y.toFixed(2);
function analyticsGeometry(trend, metric, width2) {
  const count2 = Math.max(trend.current.length, trend.previous.length);
  const axis = homeAxis([...trend.current, ...trend.previous].map((point) => point[metric]));
  const height2 = width2 < 450 ? 168 : 228, left2 = axis.max >= 1e3 ? 64 : 48, right2 = 10, top2 = 10, bottom2 = 30;
  const plotWidth2 = width2 - left2 - right2, base = height2 - bottom2, plotHeight2 = base - top2;
  const x = (i) => count2 === 1 ? left2 + plotWidth2 / 2 : left2 + plotWidth2 * i / (count2 - 1);
  const project = (points) => points.map((point, i) => ({ ...point, x: x(i), y: base - point[metric] / axis.max * plotHeight2, value: point[metric] }));
  return {
    count: count2,
    width: width2,
    height: height2,
    left: left2,
    right: right2,
    top: top2,
    base,
    plotHeight: plotHeight2,
    axis,
    x,
    current: project(trend.current),
    previous: project(trend.previous)
  };
}
function line(points) {
  if (!points.length) return "";
  return "M " + points.map(coords2).join(" L ");
}
function analyticsSvg(g, grain, metric) {
  const { width: width2, height: height2, left: left2, right: right2, top: top2, base, plotHeight: plotHeight2, axis, current, previous, count: count2, x } = g;
  if (!count2) return "";
  const ticks = Array.from({ length: 5 }, (_, i) => {
    const y = base - i * plotHeight2 / 4;
    return '<path class="ga-grid" d="M' + left2 + " " + y + "H" + (width2 - right2) + '"/><text x="' + (left2 - 6) + '" y="' + (y + 4) + '" text-anchor="end">' + tick(axis.step * i) + (metric === "income" && axis.max < 1e3 ? " ₽" : "") + "</text>";
  }).join("");
  const compact2 = grain === "day" && count2 <= 31 && current.length === count2 && current[0].start.getDate() === 1;
  const n2 = Math.min(count2, compact2 ? 5 : width2 < 450 ? 3 : 6), indices = Array.from({ length: n2 }, (_, i) => Math.round(i * (count2 - 1) / Math.max(1, n2 - 1)));
  const dates = indices.map((i, j) => {
    const p = current[i] || previous[i];
    return '<text x="' + x(i) + '" y="' + (height2 - 7) + '" text-anchor="' + (n2 === 1 ? "middle" : j === 0 ? "start" : j === n2 - 1 ? "end" : "middle") + '">' + compact2 ? p.start.getDate() : escapeHtml(shortDate(p.start, grain)) + "</text>";
  }).join("");
  const path = line(current), prior = line(previous);
  const area = current.length > 1 ? path + " L " + coords2({ x: current.at(-1).x, y: base }) + " L " + coords2({ x: current[0].x, y: base }) + " Z" : "";
  const draw = (pts, path2, cls) => pts.length === 1 ? '<circle class="' + cls + '-point" cx="' + pts[0].x + '" cy="' + pts[0].y + '" r="4"/>' : pts.length ? '<path class="' + cls + '" d="' + path2 + '"/>' : "";
  return '<svg class="ga-svg" viewBox="0 0 ' + width2 + " " + height2 + '" role="img" aria-label="' + (metric === "income" ? "Начисления в рублях" : "Длительность в тарифных минутах") + '"><defs><linearGradient id="gaArea" x1="0" x2="0" y1="0" y2="1"><stop stop-color="var(--ga-accent)" stop-opacity=".08"/><stop offset="1" stop-color="var(--ga-accent)" stop-opacity=".015"/></linearGradient></defs>' + ticks + (area ? '<path d="' + area + '" fill="url(#gaArea)"/>' : "") + draw(previous, prior, "ga-prior") + draw(current, path, "ga-line") + '<path class="ga-cross" visibility="hidden" d="M' + left2 + " " + top2 + "V" + base + '"/><circle class="ga-current-dot" r="4" visibility="hidden"/><circle class="ga-prior-dot" r="4" visibility="hidden"/>' + dates + "</svg>";
}
function mountAnalyticsTrend(holder, trend, metric) {
  holder.replaceChildren();
  const g = analyticsGeometry(trend, metric, Math.max(240, holder.clientWidth || 600));
  if (!g.count) return;
  holder.innerHTML = analyticsSvg(g, trend.grain, metric) + '<input class="ga-scrub" type="range" min="0" max="' + (g.count - 1) + '" step="1" value="' + (g.count - 1) + '" aria-label="Точки графика"><div class="ga-tip" hidden></div>';
  const svg = holder.querySelector("svg"), control = holder.querySelector("input"), tip = holder.querySelector(".ga-tip");
  const currentDot = svg.querySelector(".ga-current-dot"), priorDot = svg.querySelector(".ga-prior-dot"), cross = svg.querySelector(".ga-cross");
  const value = (n2) => metric === "income" ? money(n2) : number(n2) + " мин";
  control.style.left = g.left / g.width * 100 + "%";
  control.style.width = (g.width - g.left - g.right) / g.width * 100 + "%";
  function select(index, show) {
    const current = g.current[index], prior = g.previous[index], x = g.x(index);
    const lines = [["Текущий", current], ["Предыдущий", prior]].filter(([, p]) => p);
    control.setAttribute("aria-valuetext", lines.map(([label, p]) => label + ": " + rangeLabel(p) + " · " + value(p.value)).join("; "));
    tip.innerHTML = lines.map(([label, p]) => "<span>" + label + " · " + escapeHtml(rangeLabel(p)) + "</span><strong>" + value(p.value) + "</strong>").join("");
    tip.style.setProperty("--tip-x", x / g.width * 100 + "%");
    tip.hidden = !show;
    cross.setAttribute("d", "M" + x + " " + g.top + "V" + g.base);
    cross.setAttribute("visibility", show ? "visible" : "hidden");
    for (const [dot, p] of [[currentDot, current], [priorDot, prior]]) {
      if (p) {
        dot.setAttribute("cx", p.x);
        dot.setAttribute("cy", p.y);
      }
      dot.setAttribute("visibility", p && (show || dot === currentDot) ? "visible" : "hidden");
    }
  }
  const reveal = () => select(Number(control.value), true);
  const reset = () => {
    if (document.activeElement !== control) {
      control.value = String(g.count - 1);
      select(g.count - 1, false);
    }
  };
  select(g.count - 1, false);
  control.addEventListener("input", reveal);
  control.addEventListener("focus", reveal);
  control.addEventListener("blur", reset);
  control.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse") return;
    const rect = control.getBoundingClientRect();
    control.value = String(Math.round(Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * (g.count - 1)));
    reveal();
  });
  control.addEventListener("pointerleave", reset);
}

// views/analytics.js?v=7
var fmt4 = number;
var signed = (value, format) => {
  const formatted = format(Math.abs(value));
  return (formatted === format(0) ? "" : value > 0 ? "+" : value < 0 ? "−" : "") + formatted;
};
var tone = (delta) => delta === 0 ? "neutral" : delta > 0 ? "positive" : "negative";
var direction2 = (compare) => compare ? "Изменение начислений" : "Начисления за период";
var percent = (n2) => fmt4(n2) + "%";
var groupLabels = { game: "игры", account: "аккаунты" };
var sortLabels2 = { impact: "По величине изменения", up: "Сначала рост", down: "Сначала снижение", amount: "По начислениям", sessions: "По сессиям", az: "По названию" };
var grainLabels = { day: "По дням", week: "По 7 дням", month: "По месяцам", year: "По годам" };
var arrow2 = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
var option2 = (key2, name) => '<option value="' + escapeHtml(key2) + '">' + escapeHtml(name) + "</option>";
var comparable = (model) => model.period.compare && model.before.count > 0;
var column = (label, value, detail, style = "neutral") => "<div><span>" + label + '</span><strong class="ga-' + style + '">' + value + "</strong><span>" + detail + "</span></div>";
function comparisonSummary(model) {
  const { now, before, period, range, priorRange } = model;
  const format = money, a = contributionValue(now), b = contributionValue(before);
  if (!comparable(model)) {
    const note2 = !now.count ? "Нет записей по выбранным фильтрам" : period.compare ? "В предыдущем периоде нет записей" : "";
    return (now.count ? "<strong>" + format(a) + "</strong>" : "") + "<span>" + rangeLabel(range) + "</span>" + (note2 ? "<span>" + note2 + "</span>" : "");
  }
  const delta = a - b, style = tone(format(Math.abs(delta)) === format(0) ? 0 : delta);
  return '<strong class="ga-' + style + '">' + signed(delta, format) + "</strong>" + (b ? '<b class="ga-' + style + '">' + signed(delta / b * 100, percent) + "</b>" : "") + '<div class="ga-pair">' + column("Предыдущий период", format(b), rangeLabel(priorRange)) + column("Текущий период", format(a), rangeLabel(range)) + "</div>" + (!now.count ? "<span>В текущем периоде нет записей</span>" : "");
}
function changes({ now, before }) {
  const count2 = now.count - before.count, avg = now.count ? now.average - before.average : null;
  return '<h3>Что изменилось</h3><div class="ga-pair">' + column("Сессии", signed(count2, fmt4), fmt4(before.count) + " → " + fmt4(now.count), tone(count2, false)) + column(
    "В среднем за сессию",
    avg === null ? "—" : signed(avg, fmt4) + " мин",
    fmt4(before.average) + " → " + (avg === null ? "—" : fmt4(now.average) + " мин"),
    tone(avg === null || fmt4(Math.abs(avg)) === "0" ? 0 : avg, false)
  ) + "</div>";
}
function activityHtml(model) {
  const { now, days } = model, { buckets, best, peak, mean } = activityStats(model);
  const metric = (value, label2) => "<div><strong>" + value + "</strong><span>" + label2 + "</span></div>";
  const row2 = (label2, value) => "<div><dt>" + label2 + "</dt><dd>" + value + "</dd></div>";
  const dates = buckets.length ? [buckets[0].start, ...buckets.length > 3 ? [buckets[Math.floor(buckets.length / 2)].start] : [], ...days > 1 ? [new Date(+model.range.end - 1)] : []] : [];
  const label = (b) => rangeLabel(b) + " · Сессии " + fmt4(b.count) + (" · " + fmt4(b.minutes) + " мин · " + money(b.income));
  return '<h3>Активность</h3><div class="ga-metrics">' + metric(fmt4(now.activeDays) + "<small> / " + fmt4(days) + "</small>", "Активные дни") + metric(fmt4(now.games), "Игры") + metric(fmt4(now.accounts), "Аккаунты") + '</div><div class="ga-calendar">' + buckets.map((b) => '<button type="button" class="' + (b.count ? "ga-recorded" : "") + '" aria-label="' + label(b) + '"></button>').join("") + '</div><div class="ga-scale">' + dates.map((start) => "<span>" + rangeLabel({ start, end: /* @__PURE__ */ new Date(+start + 1) }) + "</span>").join("") + '</div><div class="ga-readout" role="status">Светлые деления — есть записи. Пробелы в истории не означают простой.</div><h3>Показатели периода</h3><dl>' + row2("Лучший день" + (best ? "<small>" + rangeLabel(best) + "</small>" : ""), best ? money(best.income) : "—") + row2("Сессий в среднем за день", mean === null ? "—" : fmt4(mean)) + row2("Макс. сессий за день", fmt4(peak)) + row2("Макс. минут за сессию", now.count ? fmt4(now.maxMinutes) + " мин" : "—") + "</dl>";
}
function contributionRowsHtml(model, cut, page2) {
  const compare = comparable(model), format = money, total = contributionValue(model.now);
  const amplitude = model.groups[cut].reduce((max, item) => Math.max(max, Math.abs(contributionDelta(item))), 1e-10);
  const detail = (label, old, current) => "<div><span>" + label + "</span><b>" + (compare ? old + " → " : "") + current + "</b></div>";
  const duration = (stat) => stat.average === null ? "—" : fmt4(stat.average) + " мин";
  if (!page2.visible.length) return '<p class="ga-empty-list">' + (page2.total ? "Нет совпадений" : "Нет записей по выбранным фильтрам") + "</p>";
  return '<div class="ga-cols"><span>' + (cut === "game" ? "Игра" : "Аккаунт") + "</span><span>" + (compare ? "Изменение" : "Начислено") + "</span></div>" + page2.visible.map((item) => {
    const a = item.active, b = item.prior, delta = contributionDelta(item), v = contributionValue(a);
    const share = total > 0 ? v / total * 100 : 0, w = compare ? 50 * Math.abs(delta) / amplitude : share;
    const left2 = compare ? delta < 0 ? 50 - w : 50 : 0;
    return '<details class="ga-item"><summary><span class="ga-name">' + escapeHtml(item.name) + '</span><span class="ga-change ga-' + tone(compare && format(Math.abs(delta)) !== format(0) ? delta : 0) + '"><i class="' + (compare ? "ga-axis" : "ga-share-track") + '" aria-hidden="true"><em style="left:' + left2 + "%;width:" + w + '%"></em></i><b>' + (compare ? signed(delta, format) : format(v)) + '</b></span></summary><div class="ga-extra">' + detail("Начисления", money(b.income), money(a.income)) + detail("Сессии", fmt4(b.count), fmt4(a.count)) + (detail("В среднем за сессию", duration(b), duration(a)) + detail("Всего минут", fmt4(b.minutes), fmt4(a.minutes))) + '<button type="button" class="ga-button ga-focus" data-ga-focus="' + escapeHtml(item.key) + '">Показать на графике</button></div></details>';
  }).join("");
}
function mountGraphiteAnalytics(root, { sessions, period }) {
  root.classList.add("ga-analytics");
  root.innerHTML = `
    <div class="ga-tools"><div class="ga-period-slot"></div><div class="ga-filters">
      <select aria-label="Аккаунт" data-ga-filter="account"><option value="">Все аккаунты</option></select>
      <select aria-label="Игра" data-ga-filter="game"><option value="">Все игры</option></select>
      <button class="ga-button ga-reset" type="button" hidden>Сбросить фильтры</button>
    </div></div>
    <div class="ga-layout">
    <section class="card ga-comparison" aria-labelledby="ga-comparison-title">
      <h2 id="ga-comparison-title"></h2>
      <div class="ga-summary" aria-live="polite"></div>
      <p class="ga-rounding" hidden>Из-за округления разница отображаемых сумм может отличаться на копейку.</p>
      <div class="ga-panel">
        <div class="ga-chart-head">
          <div class="ga-tabs ga-segments" role="group" aria-label="Показатель">
            <button type="button" data-ga-mode="income">Начисления</button><button type="button" data-ga-mode="minutes">Минуты</button>
          </div>
          <label class="ga-grain-label"><span aria-hidden="true"></span>${arrow2}<select aria-label="Детализация" class="ga-grain"></select></label>
        </div>
        <div class="ga-key"></div><div class="ga-trend"></div>
      </div>
      <div class="ga-changes"></div>
    </section>
    <section class="card ga-contributions">
      <div class="ga-controls"><h2 class="ga-contribution-title">Вклад в изменение</h2>
        <div class="ga-segments" role="group" aria-label="Сравнить по"><button type="button" data-ga-cut="game">Игры</button><button type="button" data-ga-cut="account">Аккаунты</button></div>
      </div>
      <div class="ga-library-top" hidden><span class="ga-library-caption"></span><button type="button" class="ga-button ga-library-toggle" aria-expanded="false" aria-controls="ga-library-search"></button></div>
      <div id="ga-library-search" class="ga-library-search" hidden>
        <input type="search" aria-label="Поиск по названию" placeholder="Найти игру" autocomplete="off" class="ga-query">
        <select aria-label="Сортировка" class="ga-sort"></select>
        <div class="ga-pager"><span class="ga-count" aria-live="polite"></span><button class="ga-button ga-prev" type="button" aria-label="Предыдущая страница">${arrow2}</button><button class="ga-button ga-next" type="button" aria-label="Следующая страница">${arrow2}</button></div>
      </div>
      <div class="ga-list"></div>
      <button type="button" class="ga-button ga-rest" hidden><span></span><b></b>${arrow2}</button>
    </section>
    </div>
    <details class="card ga-stats"><summary>Расширенная статистика${arrow2}</summary>
      <div class="ga-dates"></div>
      <div class="ga-stats-grid"><div class="ga-activity"></div>
      <div class="ga-distribution"><h3>Доход по играм</h3><p class="ga-note">Доля в начислениях за период</p>
      <div class="ga-donut" hidden><div class="ga-ring"><svg viewBox="0 0 200 200" aria-hidden="true"></svg><div><strong></strong><span></span></div></div><div class="ga-legend" role="group" aria-label="Выбрать долю"></div></div>
      </div></div>
    </details>`;
  const q = (selector) => root.querySelector(selector), qa = (selector) => [...root.querySelectorAll(selector)];
  const settings = { account: "", game: "", cut: "game", mode: "income", grain: null, expanded: false, query: "", sort: "impact", page: 0 };
  let model, lastMode2, trend, chartWidth = 0;
  const pressed = (selector, key2) => qa(selector).forEach((button2) => button2.setAttribute("aria-pressed", String(Object.values(button2.dataset)[0] === key2)));
  const syncOptions = (select, html, value) => {
    if (select.innerHTML !== html) select.innerHTML = html;
    select.value = value;
  };
  function resetLibrary() {
    settings.expanded = false;
    settings.query = "";
    settings.page = 0;
    settings.sort = "impact";
    q(".ga-query").value = "";
  }
  function refresh() {
    const mode = period();
    if (mode !== lastMode2) {
      resetLibrary();
      if (mode !== lastMode2) settings.grain = null;
      lastMode2 = mode;
    }
    model = buildAnalytics(sessions(), mode, settings);
    let invalid = false;
    for (const cut of ["account", "game"]) {
      if (settings[cut] && !model.options[cut].some((item) => item.key === settings[cut])) {
        settings[cut] = "";
        invalid = true;
      }
      syncOptions(q('[data-ga-filter="' + cut + '"]'), option2("", cut === "account" ? "Все аккаунты" : "Все игры") + model.options[cut].map((item) => option2(item.key, item.name)).join(""), settings[cut]);
    }
    if (invalid) {
      resetLibrary();
      model = buildAnalytics(sessions(), mode, settings);
    }
    q(".ga-reset").hidden = !settings.account && !settings.game;
    if (!grainOptions(model).includes(settings.grain)) settings.grain = defaultGrain(model);
    q("#ga-comparison-title").textContent = direction2(comparable(model));
    q(".ga-dates").textContent = rangeLabel(model.range);
    q(".ga-summary").innerHTML = comparisonSummary(model);
    q(".ga-changes").hidden = !comparable(model);
    q(".ga-changes").innerHTML = comparable(model) ? changes(model) : "";
    q(".ga-activity").innerHTML = activityHtml(model);
    drawRing();
    const cents = (value) => Math.round(value * 100);
    q(".ga-rounding").hidden = !model.period.compare || cents(model.now.income - model.before.income) === cents(model.now.income) - cents(model.before.income);
    renderLibrary();
    renderChart();
  }
  function renderLibrary() {
    const compare = comparable(model), cut = settings.cut, items = model.groups[cut], large = items.length > 5;
    if (!large) settings.expanded = false;
    const page2 = contributionPage(items, { ...settings, compare });
    settings.page = page2.page;
    settings.sort = page2.sort;
    q(".ga-contribution-title").textContent = compare ? "Вклад в изменение" : "Рейтинг по начислениям";
    pressed("[data-ga-cut]", cut);
    q(".ga-library-top").hidden = !large;
    q(".ga-library-search").hidden = !settings.expanded;
    q(".ga-library-caption").textContent = settings.expanded ? "Все " + groupLabels[cut] + " · " + items.length : compare ? "5 крупнейших изменений" : "Топ-5 по начислениям";
    q(".ga-library-toggle").textContent = settings.expanded ? "Свернуть" : "Все " + groupLabels[cut] + " · " + items.length;
    q(".ga-library-toggle").insertAdjacentHTML("beforeend", arrow2);
    q(".ga-library-toggle").setAttribute("aria-expanded", String(settings.expanded));
    q(".ga-query").placeholder = cut === "game" ? "Найти игру" : "Найти аккаунт";
    syncOptions(q(".ga-sort"), page2.allowed.map((key2) => option2(key2, sortLabels2[key2])).join(""), settings.sort);
    q(".ga-count").textContent = page2.matched ? page2.page * page2.size + 1 + "–" + (page2.page * page2.size + page2.visible.length) + " из " + page2.matched : "Нет совпадений";
    q(".ga-prev").disabled = page2.page === 0;
    q(".ga-next").disabled = page2.page === page2.lastPage;
    q(".ga-list").innerHTML = contributionRowsHtml(model, cut, page2);
    const rest = q(".ga-rest");
    rest.hidden = !large || settings.expanded;
    rest.querySelector("span").textContent = "Остальные (" + (items.length - page2.visible.length) + ")";
    rest.querySelector("b").textContent = compare ? signed(page2.remainder, money) : money(page2.remainder);
    if (settings[cut]) qa("[data-ga-focus]").forEach((button2) => {
      if (button2.dataset.gaFocus === settings[cut]) button2.textContent = "Снять фильтр";
    });
  }
  function drawRing() {
    const parts = incomeShares(model, "game"), ring = q(".ga-ring svg"), legend = q(".ga-legend");
    let start = 0;
    q(".ga-distribution").hidden = !parts.length;
    q(".ga-donut").hidden = !parts.length;
    q(".ga-ring strong").textContent = q(".ga-ring span").textContent = "";
    ring.innerHTML = parts.map((p, i) => {
      const length = p.share * 100, gap = parts.length === 1 ? 0 : Math.min(0.6, length * 0.15);
      const arc = '<circle cx="100" cy="100" r="80" fill="none" stroke="var(--text)" stroke-opacity="' + (1 - 0.145 * i) + '" stroke-width="23" pathLength="100" stroke-dasharray="' + Math.max(0, length - gap) + " " + (100 - length + gap) + '" stroke-dashoffset="' + (-start - gap / 2) + '" transform="rotate(-90 100 100)"/>';
      start += length;
      return arc;
    }).join("");
    legend.innerHTML = parts.map((p, i) => '<button type="button" data-ga-segment="' + i + '"><i style="opacity:' + (1 - 0.145 * i) + '" aria-hidden="true"></i><span>' + escapeHtml(p.name) + "</span><b>" + money(p.income) + "</b><small>" + percent(p.share * 100) + "</small></button>").join("");
    function select(i) {
      const p = parts[i];
      if (!p) return;
      q(".ga-ring strong").textContent = percent(p.share * 100);
      q(".ga-ring span").textContent = p.name;
      [...legend.children].forEach((button2, j) => button2.setAttribute("aria-pressed", String(i === j)));
      [...ring.children].forEach((arc, j) => arc.setAttribute("stroke-width", i === j ? "30" : "23"));
    }
    [...legend.children].forEach((button2, i) => button2.onclick = () => select(i));
    [...ring.children].forEach((arc, i) => arc.addEventListener("click", () => select(i)));
    select(0);
  }
  function drawTrend() {
    const holder = q(".ga-trend");
    if (holder.hidden || !root.classList.contains("active")) return;
    if (holder.clientWidth > 0) {
      chartWidth = holder.clientWidth;
      mountAnalyticsTrend(holder, trend, settings.mode);
    }
  }
  function renderChart() {
    const blocked = !model.now.count && !model.before.count;
    q(".ga-panel").hidden = q(".ga-trend").hidden = blocked;
    q(".ga-trend").replaceChildren();
    q(".ga-key").replaceChildren();
    if (blocked) return;
    pressed("[data-ga-mode]", settings.mode);
    syncOptions(q(".ga-grain"), grainOptions(model).map((key3) => option2(key3, grainLabels[key3])).join(""), settings.grain);
    q(".ga-grain-label span").textContent = grainLabels[settings.grain];
    trend = buildAnalyticsTrend(model, settings.grain);
    if (!comparable(model)) trend.previous = [];
    const key2 = (range, title2) => {
      const month = range.start.toLocaleDateString("ru-RU", { month: "long" });
      return "<span>" + (model.period.mode === "month" ? month[0].toUpperCase() + month.slice(1) : title2) + "</span>";
    };
    q(".ga-key").innerHTML = comparable(model) ? key2(model.range, "Текущий период") + key2(model.priorRange, "Предыдущий период") : "";
    drawTrend();
  }
  function showActivity(event) {
    const button2 = event.target.closest(".ga-calendar button");
    if (!button2) return;
    qa(".ga-calendar button").forEach((b) => b.classList.toggle("ga-selected", b === button2));
    q(".ga-readout").textContent = button2.getAttribute("aria-label");
  }
  for (const type of ["pointerover", "focusin", "click"]) q(".ga-activity").addEventListener(type, showActivity);
  qa("[data-ga-filter]").forEach((select) => select.addEventListener("change", () => {
    settings[select.dataset.gaFilter] = select.value;
    resetLibrary();
    refresh();
  }));
  q(".ga-reset").addEventListener("click", () => {
    settings.account = settings.game = "";
    resetLibrary();
    refresh();
  });
  qa("[data-ga-cut]").forEach((button2) => button2.onclick = () => {
    settings.cut = button2.dataset.gaCut;
    resetLibrary();
    renderLibrary();
  });
  function toggleLibrary() {
    settings.expanded = !settings.expanded;
    settings.page = 0;
    settings.query = "";
    q(".ga-query").value = "";
    renderLibrary();
  }
  q(".ga-library-toggle").onclick = toggleLibrary;
  q(".ga-rest").onclick = () => {
    toggleLibrary();
    q(".ga-query").focus();
  };
  q(".ga-query").oninput = (event) => {
    settings.query = event.target.value;
    settings.page = 0;
    renderLibrary();
  };
  q(".ga-sort").onchange = (event) => {
    settings.sort = event.target.value;
    settings.page = 0;
    renderLibrary();
  };
  q(".ga-prev").onclick = () => {
    settings.page--;
    renderLibrary();
  };
  q(".ga-next").onclick = () => {
    settings.page++;
    renderLibrary();
  };
  q(".ga-list").addEventListener("click", (event) => {
    const button2 = event.target.closest("[data-ga-focus]");
    if (!button2) return;
    const cut = settings.cut;
    settings[cut] = settings[cut] === button2.dataset.gaFocus ? "" : button2.dataset.gaFocus;
    settings.mode = "income";
    resetLibrary();
    refresh();
    const tab = q('[data-ga-mode="income"]');
    tab.focus({ preventScroll: true });
    q(".ga-panel").scrollIntoView({ block: "nearest" });
  });
  qa("[data-ga-mode]").forEach((button2) => button2.onclick = () => {
    settings.mode = button2.dataset.gaMode;
    renderChart();
  });
  q(".ga-grain").onchange = (event) => {
    settings.grain = event.target.value;
    renderChart();
  };
  new ResizeObserver(() => {
    if (model && !q(".ga-trend").hidden && q(".ga-trend").clientWidth !== chartWidth) drawTrend();
  }).observe(q(".ga-panel"));
  function scopeAccount(name) {
    settings.account = core_default.accountKey(name);
    settings.game = "";
    settings.mode = "income";
    settings.cut = "game";
    resetLibrary();
  }
  return { refresh, scopeAccount };
}

// views/finance.js?v=20
var { parseDateTime: parseDateTime5 } = core_default;
var financeJournalBound = /* @__PURE__ */ new WeakSet();
async function onFinanceJournalClick(event) {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const btn4 = target.closest("[data-finance-delete]");
  if (!btn4) return;
  const id = btn4.dataset.financeDelete;
  const removedIndex = state.finance.findIndex((x) => String(x.id) === id);
  if (removedIndex < 0) return;
  const removed = state.finance[removedIndex];
  if (!await confirmAction({ title: "Удалить операцию?", description: "Действие можно отменить в уведомлении или через историю.", confirmLabel: "Удалить операцию", destructive: true })) return;
  const saved = await withStorageLock(() => {
    if (!state.finance.some((x) => x.id === id && historySignature(x) === historySignature(removed))) return false;
    const next = state.finance.filter((x) => String(x.id) !== id), issue = financeHistoryIssue(state.sessions, state.finance, next);
    if (issue) {
      showToast(issue, void 0, void 0, "warning");
      return false;
    }
    return saveHistoryChange("finance", next, { kind: "delete" });
  });
  if (!saved) {
    emitDataChanged();
    return;
  }
  emitDataChanged();
  showToast("Операция удалена", "Отменить", async () => {
    const result = await applyHistoryAction(saved.id);
    emitDataChanged();
    showToast(result.error || "Операция восстановлена", void 0, void 0, result.error ? "warning" : "success");
  });
}
function bindFinanceJournalEvents(holder) {
  if (!holder || financeJournalBound.has(holder)) return;
  financeJournalBound.add(holder);
  holder.addEventListener("click", onFinanceJournalClick);
}

// views/graphite-finance.js?v=8
var { RUB_PER_MINUTE: RUB_PER_MINUTE5, formatDateTime: formatDateTime2, dayKey: dayKey4, parseFinance: parseFinance2, financeKey: financeKey2 } = core_default;
var h = escapeHtml;
var fmt5 = (n2) => n2.toLocaleString("ru-RU", { maximumFractionDigits: 2 });
var mins = (n2) => n2 === null || n2 === void 0 ? "Нет данных" : fmt5(n2) + " мин";
var cash2 = (n2) => n2 === null || n2 === void 0 ? "Нет данных" : money(n2);
var dollars = (n2) => n2 === null || n2 === void 0 ? "Нет данных" : usdMoney(n2);
var pair2 = (label, value) => '<div class="gf-kv"><span>' + h(label) + "</span><b>" + h(value) + "</b></div>";
var card = (title2, body) => '<section class="card gf-box"><h2>' + h(title2) + "</h2>" + body + "</section>";
var empty2 = (text) => '<p class="gf-empty">' + h(text) + "</p>";
var paths = { earned: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0", card: "M3 5h18v14H3zM3 10h18", steam: "M8 8h8c3 0 5 4 5 8l-1 2-4-3H8l-4 3-1-2c0-4 2-8 5-8ZM7 10v4m-2-2h4m7 0h.1m3 0h.1", transfer: "M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4", fee: "M5 19 19 5M8 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0m12 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0", refund: "M4 10a8 8 0 1 1 3 8M4 4v6h6", other: "M4 4h16v16H4zm4 5h8m-8 5h6", ambiguous: "M12 3 2 21h20ZM12 9v5m0 3h.01", next: "m9 6 6 6-6 6", plus: "M12 4v16M4 12h16", wallet: "M3 6h18v13H3zm12 5h6v5h-6z" };
var icon3 = (kind) => '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + (paths[kind] || paths.other) + '"/></svg>';
var glyph = (kind) => '<span class="gf-glyph">' + icon3(kind) + "</span>";
var button = (action3, label) => '<button type="button" data-gf-action="' + action3 + '">' + label + "</button>";
var note = (text) => '<p class="gf-note">' + h(text) + "</p>";
var big = (value) => '<strong class="gf-big">' + h(value) + "</strong>";
var source = (book) => !book.mainAt ? "Нет данных о счёте" : book.mainCalculated ? "расчётный остаток" : "остаток из RG";
function walletMarkup(book) {
  const main = book.mainAt ? mins(book.main) + " · " + source(book) : source(book);
  const pending2 = book.minutes == null ? "Нет данных о накоплениях" : "≈ " + money(book.minutes * RUB_PER_MINUTE5) + " · ещё не перенесено";
  return `<div class="gf-wallet-grid">
    <div><span>${icon3("wallet")} На счёте RG</span><strong>${h(cash2(book.mainAt ? book.mainRub : null))}</strong><small>${h(main)}</small></div>
    <div><span>${icon3("earned")} Накоплено</span><strong>${book.minutes == null ? "Нет данных" : fmt5(book.minutes) + " <small>мин</small>"}</strong><small>${h(pending2)}</small></div>
  </div>` + button("balance", "Подробнее о балансе" + icon3("next"));
}
function balanceDetails(book) {
  const b = graphiteBalance([], [], book);
  if (b.balanceNetRub === null) return empty2("Для расчёта выплаты нужен остаток счёта RG. Импортируйте финансовую историю.");
  return note("Ориентировочно на карту") + big(cash2(b.balanceNetRub)) + pair2("Остаток счёта RG", cash2(book.mainRub)) + pair2("Возврат 10% при выводе", "+" + cash2(b.balanceRub - book.mainRub)) + pair2("До комиссии за вывод", cash2(b.balanceRub)) + pair2("Комиссия 3%", "−" + cash2(b.balanceFeeRub)) + note("Основа расчёта — " + source(book) + " на " + formatDateTime2(book.mainAt) + ". Неперенесённые минуты сюда не входят. Фактическая сумма зависит от условий заявки.");
}
function reconciliation(book) {
  const snap = book.snapshot, diff = snap?.expected != null ? snap.value - snap.expected : null;
  const count2 = book.rows.filter((r) => r.invalid || r.warnings?.length || r.kind === "ambiguous").length;
  const mismatch = diff !== null && Math.abs(diff) >= 5e-3;
  const status = mismatch ? "Расхождение со снимком" : !snap ? "Снимок минут не сохранён" : diff === null ? "Нечего сравнить со снимком" : "Остаток совпал со снимком";
  return { count: count2, diff, mismatch, status, summary: [count2 ? "Требуют проверки · " + count2 : "", mismatch || !count2 ? status : ""].filter(Boolean).join(" · ") };
}
function reconcileDetails(book) {
  const { count: count2, diff, status } = reconciliation(book), snap = book.snapshot;
  return (book.actualAt ? pair2("Последний остаток из RG", mins(book.actualMinutes)) + note(formatDateTime2(book.actualAt)) : note("Нет подтверждённого остатка RG.")) + pair2("Накоплено сейчас", mins(book.minutes)) + (snap ? pair2("Снимок · " + formatDateTime2(snap.date), mins(snap.value)) + pair2("Расчёт на дату снимка", mins(snap.expected)) + pair2("Расхождение", mins(diff)) : "") + note(status + ". Снимок нужен только для сравнения и не меняет остатки.") + (count2 ? button("review", "Записи для проверки · " + count2 + icon3("next")) : "") + button("snapshot", "Сохранить снимок минут");
}
function payoutAmount(p, kind) {
  if (kind === "card") return p.withdrawnCardCount ? cash2(p.withdrawnNetRub) : "Нет выплат";
  return p.withdrawnSteamCount ? dollars(p.withdrawnSteamUsd) : "Нет пополнений";
}
function payoutDetails(book, kind) {
  const p = buildPayoutSummary(book.confirmed);
  if (!(kind === "card" ? p.withdrawnCardCount : p.withdrawnSteamCount)) {
    return empty2(payoutAmount(p, kind)) + button(kind + "-log", "Показать операции" + icon3("next"));
  }
  const steam = book.rows.filter((r) => r.kind === "steam" && !r.invalid);
  const quantity = steam.length && steam.every((r) => Number.isFinite(r.quantity)) ? steam.reduce((sum, r) => sum + r.quantity, 0) : null;
  return big(payoutAmount(p, kind)) + (kind === "card" ? pair2("Заявки до комиссии", cash2(p.withdrawnRub)) + pair2("Комиссия за вывод", cash2(p.withdrawnFeeRub)) + pair2("Выплаты", fmt5(p.withdrawnCardCount)) + note("Возврат 10% уже учтён в обработанных заявках. Комиссия 3% округляется по каждой выплате.") : pair2("Списано минут", mins(quantity)) + pair2("Пополнения", fmt5(p.withdrawnSteamCount))) + button(kind + "-log", "Показать операции" + icon3("next"));
}
function overview2(book) {
  const p = buildPayoutSummary(book.confirmed);
  const tile = (kind, title2, sub) => `<button type="button" class="gf-total" data-gf-action="${kind}" ${""}>
    ${glyph(kind)}<span><span>${title2}</span><strong>${h(payoutAmount(p, kind))}</strong><small>${sub}</small></span>${icon3("next")}</button>`;
  const status = reconciliation(book);
  const check2 = `<button type="button" class="card gf-check" data-gf-action="reconcile">
    ${glyph(status.count || status.mismatch ? "ambiguous" : "earned")}<span><b>Сверка данных</b>
    <small class="${status.count || status.mismatch ? "gf-warning" : ""}">${h(status.summary)}</small></span>${icon3("next")}</button>`;
  return '<div class="gf-overview">' + card("Средства в RentalGames", walletMarkup(book)) + card("Получено за всё время", tile("card", "На карту", "После комиссии") + tile("steam", "В Steam", "Зачислено в кошелёк")) + check2 + "</div>" + (book?.actualAt ? note("Последний остаток из RG · " + formatDateTime2(book.actualAt)) : "");
}
function journalPage(rows, filter, page2) {
  const movements = filter === "all" ? rows.filter((r) => r.kind !== "earned") : rows;
  return ledgerPage(movements, "ledger", filter, page2);
}
function operationMarkup(entry, feeFilter = false) {
  const r = entry.row, k = entry.kind, q = entry.quantity, desc = r?.description || operationLabels[k], label = operationLabels[k], actual = !!r && !entry.manual;
  let v = "—", sub = "", detail = "";
  if (k === "earned") {
    v = "+" + mins(q);
    sub = "Из сессий";
    detail = pair2("Сессии", fmt5(entry.count)) + pair2("Начислено", cash2(q * RUB_PER_MINUTE5));
  } else if (k === "card") {
    v = feeFilter ? "−" + cash2(entry.feeRub) : cash2(entry.net);
    sub = feeFilter ? "Комиссия 3%" : "После комиссии";
    detail = pair2("Заявка до комиссии", cash2(entry.amount)) + pair2("Комиссия 3%", cash2(entry.feeRub)) + pair2("На карту", cash2(entry.net));
  } else if (k === "steam") {
    v = dollars(entry.amount);
    sub = q === null ? "Минуты не указаны" : "−" + mins(q);
    detail = pair2("Списано минут", mins(q));
  } else if (k === "transfer") {
    v = feeFilter ? entry.feeMinutes == null ? "—" : "−" + mins(entry.feeMinutes) : entry.creditMinutes == null ? "—" : "+" + cash2(entry.creditMinutes * RUB_PER_MINUTE5);
    sub = feeFilter ? "Комиссия 10% (расчёт)" : q === null ? "Перенос минут" : "−" + mins(q);
    detail = pair2("Переведено до комиссии", mins(q)) + pair2("Комиссия 10% (расчёт)", mins(entry.feeMinutes)) + pair2("Зачислено на счёт", entry.creditMinutes == null ? "Нет данных" : cash2(entry.creditMinutes * RUB_PER_MINUTE5));
  } else if (k === "fee" || k === "refund") {
    v = q === null ? "—" : (k === "fee" ? "−" : "+") + mins(q);
    sub = "Указано в операции";
  } else {
    v = r?.amountRaw && r.amountRaw !== "-" ? r.amountRaw : "—";
    sub = k === "ambiguous" ? "Проверьте исходную строку" : "Из отчёта RG";
  }
  if (entry.invalid) sub = "Не учтено · требуется сверка";
  if (actual || k === "ambiguous") detail += pair2("Описание RG", desc) + pair2("Баланс до", r.balanceBeforeRaw || "—") + pair2("Количество", r.quantityRaw || "—") + pair2("Баланс после", r.balanceAfterRaw || "—") + pair2("Сумма", r.amountRaw || "—");
  detail += pair2("Накоплено после", mins(entry.minutes)) + pair2("Баланс RG после", entry.main === null ? "Нет данных" : cash2(entry.main * RUB_PER_MINUTE5));
  for (const warning of entry.warnings || []) detail += '<p class="gf-warning">' + h(warning) + "</p>";
  if (r) detail += '<div class="gf-row-actions"><button type="button" data-gf-edit="' + h(r.id) + '">Редактировать</button><button type="button" class="gf-danger" data-finance-delete="' + h(r.id) + '" aria-label="Удалить операцию ' + h(formatDateTime2(entry.date)) + '">Удалить</button></div>';
  return '<details class="gf-line"><summary><span class="gf-identity">' + glyph(k) + "<span><b>" + h(k === "other" ? desc : label) + "</b><small>" + h(formatDateTime2(entry.date)) + (entry.manual ? " · вручную" : "") + '</small></span></span><span class="gf-date">' + h(formatDateTime2(entry.date)) + (entry.manual ? " · вручную" : "") + '</span><span class="gf-right"><b>' + h(v) + "</b><small>" + h(sub) + "</small></span>" + icon3("next") + '</summary><div class="gf-detail">' + detail + "</div></details>";
}
var localTimestamp = () => {
  const d = /* @__PURE__ */ new Date();
  return dayKey4(d) + "T" + [d.getHours(), d.getMinutes(), d.getSeconds()].map((x) => String(x).padStart(2, "0")).join(":");
};
function mountGraphiteFinance(section2, { period, setPeriod, navigate, refreshAccounts, requestImport }) {
  const root = document.createElement("div");
  root.className = "gf";
  root.innerHTML = '<div class="gf-nav"><div class="gf-tabs" role="group" aria-label="Разделы финансов">' + [["overview", "Обзор"], ["ledger", "Операции"]].map(([key2, title2]) => '<button type="button" data-gf-tab="' + key2 + '" aria-pressed="' + (key2 === "overview") + '">' + title2 + "</button>").join("") + '</div></div><div class="gf-notice" role="status" hidden></div><section class="gf-editor card" hidden></section><div class="gf-view"><div class="gf-period-slot" hidden></div><div class="gf-body"></div></div><dialog class="g-dialog gf-sheet" aria-labelledby="gf-title"></dialog>';
  section2.prepend(root);
  const $ = (selector) => root.querySelector(selector), editor = $(".gf-editor"), view = $(".gf-view"), body = $(".gf-body"), sheet2 = $(".gf-sheet"), slot = $(".gf-period-slot");
  const management = document.createElement("details");
  management.className = "gf-management";
  management.innerHTML = '<summary>Управление данными</summary><div class="gf-management-actions"><button type="button" class="button" data-gf-action="import">Импорт финансовых операций</button></div>';
  const clearFinance = section2.querySelector("#clearFinanceData"), clearConfirm = section2.querySelector("#clearFinanceConfirm");
  management.querySelector(".gf-management-actions").append(clearFinance);
  management.append(clearConfirm);
  view.append(management);
  bindFinanceJournalEvents(body);
  bindFinanceJournalEvents(sheet2);
  const choices = document.querySelector(".g-period .g-choices").cloneNode(true);
  const picker = document.createElement("div");
  picker.className = "g-period";
  picker.setAttribute("role", "group");
  picker.setAttribute("aria-label", "Период операций");
  const tools = document.createElement("div"), typeFilter = document.createElement("select");
  tools.className = "gf-tools";
  typeFilter.className = "gf-filter";
  typeFilter.setAttribute("aria-label", "Вид операции");
  const options = [["all", "Все операции"], ["earned", "Начисления"], ["transfer", "Переводы на счёт"], ["card", "На карту"], ["steam", "Steam"], ["fees", "Комиссии"], ["fee", "Удержания"], ["refund", "Возвраты"], ["ambiguous", "Требуют проверки"], ["other", "Другие операции"]];
  for (const [key2, label] of options) typeFilter.add(new Option(label, key2));
  picker.append(choices);
  tools.append(picker, typeFilter);
  view.insertBefore(tools, body);
  let mode = "all";
  picker.onclick = (e) => {
    const b = e.target.closest("[data-range]");
    if (!b) return;
    mode = b.dataset.range;
    page2 = 0;
    refresh();
  };
  function dismiss() {
    if (sheet2.open) sheet2.close();
    sheet2.replaceChildren();
  }
  function details(title2, content) {
    sheet2.innerHTML = '<div class="g-dialog-head"><h2 id="gf-title">' + h(title2) + '</h2><button type="button" aria-label="Закрыть" data-gf-action="close">×</button></div>' + content;
    sheet2.showModal();
    sheet2.scrollTop = 0;
  }
  body.addEventListener("click", (e) => {
    const summary = e.target.closest(".gf-line summary");
    if (!summary || !matchMedia("(max-width:700px)").matches) return;
    e.preventDefault();
    details(summary.querySelector("b").textContent, note(summary.querySelector("small").textContent) + big(summary.querySelector(".gf-right b").textContent) + summary.nextElementSibling.innerHTML);
  });
  let tab = "overview", filter = "all", page2 = 0, book = null;
  const notice = (message) => {
    const el = $(".gf-notice");
    el.textContent = message;
    el.hidden = !message;
  };
  function closeEditor() {
    dismiss();
    editor.hidden = true;
    editor.replaceChildren();
    view.hidden = false;
  }
  function openImport() {
    requestImport?.();
  }
  function selectTab(next, reset = true) {
    tab = next;
    if (reset) {
      filter = "all";
      page2 = 0;
    }
    closeEditor();
    notice("");
    refresh();
  }
  function refresh() {
    dismiss();
    root.querySelectorAll("[data-gf-tab]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.gfTab === tab)));
    choices.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.range === mode)));
    management.hidden = tab !== "ledger";
    tools.hidden = tab !== "ledger";
    const clear = management.querySelector("#clearFinanceData");
    if (clear) clear.disabled = !state.finance.length;
    const count2 = management.querySelector("#clearFinanceCount");
    if (count2) count2.textContent = fmt5(state.finance.length);
    book = buildFinanceLedger(state.sessions, state.finance);
    if (tab === "overview") {
      body.innerHTML = overview2(book);
      return;
    }
    const selected = financePeriod(book, state.finance, mode);
    const list = journalPage(selected.rows, filter, page2);
    page2 = list.page;
    typeFilter.value = filter;
    const pages = list.last ? '<div class="gf-pages"><button type="button" data-gf-action="prev" aria-label="Предыдущая страница" ' + (!page2 ? "disabled" : "") + '>‹</button><span aria-live="polite">' + (page2 * list.size + 1) + "–" + Math.min((page2 + 1) * list.size, list.total) + " из " + list.total + '</span><button type="button" data-gf-action="next" aria-label="Следующая страница" ' + (page2 === list.last ? "disabled" : "") + ">›</button></div>" : "";
    body.innerHTML = '<section class="card gf-log" aria-label="Журнал операций">' + (list.visible.length ? '<div class="gf-columns"><span>Операция</span><span>Дата и время</span><span>Сумма</span></div>' + list.visible.map((r) => operationMarkup(r, filter === "fees")).join("") : empty2("За выбранный период операций нет.")) + pages + "</section>" + note("Начисления доступны в фильтре журнала. Ручная запись хранится локально и не перемещает деньги в RentalGames.");
  }
  function startEditor(kind = "card", row2 = null) {
    dismiss();
    notice("");
    editor.hidden = false;
    view.hidden = true;
    const actual = row2 && !isManual(row2), snapshot = kind === "snapshot";
    const title2 = snapshot ? "Сверка минут" : "Редактировать операцию";
    const time3 = row2 ? row2.timestamp.replace(" ", "T") : localTimestamp();
    editor.innerHTML = "<h2>" + title2 + '</h2><p class="gf-note">' + (snapshot ? "Снимок используется только для сравнения. Расчётный баланс не изменится." : actual ? "Изменяйте только фактические данные из отчёта RG." : "Локальная запись. Деньги и минуты в RentalGames не перемещаются. Не дублируйте операцию при следующем импорте.") + '</p><form class="gf-form"><div class="gf-fields">' + (actual ? '<label>Описание RG<input name="description" required maxlength="500" value="' + h(row2.description) + '"></label>' : !snapshot ? '<label>Операция<select name="kind">' + (kind === "ambiguous" ? '<option value="" selected disabled>Выберите после сверки</option>' : "") + ["card", "steam", "transfer", "fee", "refund"].map((k) => '<option value="' + k + '"' + (k === kind ? " selected" : "") + ">" + operationLabels[k] + "</option>").join("") + "</select></label>" : "") + '<label>Дата и время<input name="timestamp" type="datetime-local" step="1" required ' + (snapshot ? "readonly " : "") + 'value="' + h(time3) + '" max="' + localTimestamp() + '"></label>' + (actual ? ["balanceBeforeRaw", "quantityRaw", "balanceAfterRaw", "amountRaw"].map((key2, i) => "<label>" + ["Баланс до", "Количество", "Баланс после", "Сумма"][i] + '<input name="' + key2 + '" value="' + h(row2[key2] || "-") + '" maxlength="80" required></label>').join("") : '<label class="gf-amount-field"><span></span><input name="amount" inputmode="decimal" maxlength="14" placeholder="0,00" value="' + h(row2?.amount ?? "") + '"></label><label class="gf-quantity-field"><span></span><input name="quantity" inputmode="decimal" maxlength="14" placeholder="0" value="' + h(row2?.quantity ?? "") + '"></label>') + '</div><div class="gf-preview" aria-live="polite"></div><p class="gf-error" role="alert"></p><div class="gf-submit">' + button("cancel", "Отмена") + '<button type="submit" class="gf-primary">' + (snapshot ? "Сохранить снимок" : "Сохранить") + "</button></div></form>";
    const form = editor.querySelector("form"), fields = form.elements, preview = editor.querySelector(".gf-preview"), error2 = editor.querySelector(".gf-error"), submit = form.querySelector("[type=submit]");
    const id = row2?.id || "gf-manual-" + crypto.randomUUID();
    let activeKind = fields.kind?.value;
    function candidate() {
      const type = snapshot ? "snapshot" : fields.kind?.value || kind;
      if (actual) {
        const values = [fields.timestamp.value.replace("T", " "), fields.description.value, fields.balanceBeforeRaw.value, fields.quantityRaw.value, fields.balanceAfterRaw.value, fields.amountRaw.value];
        if (values.some((v) => /[|\r\n\t]/.test(v))) return { error: "Недопустимый разделитель в поле." };
        const p = parseFinance2(values.join(" | "));
        return p.errors.length || p.records.length !== 1 ? { error: "Проверьте дату и значения полей." } : { row: { ...row2, ...p.records[0], id } };
      }
      if (fields.kind && !fields.kind.value) return { error: "Требуется сверка. Укажите вид операции и введите подтверждённые значения." };
      if (fields.kind && type !== activeKind) {
        fields.amount.value = "";
        fields.quantity.value = "";
        activeKind = type;
      }
      editor.querySelector(".gf-amount-field").hidden = !["card", "steam"].includes(type);
      editor.querySelector(".gf-quantity-field").hidden = !["steam", "fee", "refund", "snapshot"].includes(type);
      editor.querySelector(".gf-amount-field span").textContent = type === "steam" ? "Зачислено в Steam, $" : "Сумма заявки до комиссии, ₽";
      editor.querySelector(".gf-quantity-field span").textContent = type === "snapshot" ? "Минуты по данным RG" : type === "refund" ? "Возвращено минут" : "Списано минут";
      return createManualFinance({ kind: type, timestamp: fields.timestamp.value, amount: fields.amount.value, quantity: fields.quantity.value, id });
    }
    function validate() {
      preview.replaceChildren();
      submit.disabled = true;
      const c = candidate();
      if (c.error) {
        error2.textContent = c.error;
        return null;
      }
      const reason = financeIssue(c.row);
      if (reason) {
        error2.textContent = reason;
        return null;
      }
      if (row2 && !state.finance.some((x) => x.id === row2.id && financeKey2(x) === financeKey2(row2))) {
        error2.textContent = "Операция изменилась в другой вкладке. Откройте её заново.";
        return null;
      }
      if (state.finance.some((x) => x.id !== id && (financeKey2(x) === financeKey2(c.row) || manualOverlap(x, c.row)))) {
        error2.textContent = "Похожая операция уже существует в журнале. Проверьте дубликаты.";
        return null;
      }
      const next = row2 ? state.finance.map((x) => x.id === id ? c.row : x) : [...state.finance, c.row], base = buildFinanceLedger(state.sessions, state.finance), trial = buildFinanceLedger(state.sessions, next);
      const previousInvalid = new Set(base.invalid.map((x) => x.id)), bad = trial.invalid.find((x) => x.id === id || !previousInvalid.has(x.id));
      if (bad) {
        error2.textContent = bad.message + (bad.id !== id ? " Последующая ручная операция станет некорректной." : "");
        return null;
      }
      const issue = transferChangeIssue(base, trial, id);
      if (issue) {
        error2.textContent = issue;
        return null;
      }
      const entry = trial.rows.find((r) => r.row?.id === id);
      if (entry?.manual && entry.kind === "transfer") {
        c.row.quantity = entry.quantity;
        c.row.quantityRaw = entry.quantity + " мин.";
      }
      if (snapshot) {
        const snap = trial.snapshot;
        preview.innerHTML = pair2("По данным RentLedger", mins(snap?.expected)) + pair2("Расхождение", snap?.expected == null ? "Нет данных" : mins(snap.value - snap.expected));
      } else if (entry) {
        preview.innerHTML = pair2("Накоплено до", mins(entry.beforeMinutes)) + pair2("Баланс RG до", entry.beforeMain === null ? "Нет данных" : money(entry.beforeMain * RUB_PER_MINUTE5)) + (entry.kind === "card" ? pair2("Комиссия 3%", cash2(entry.feeRub)) + pair2("На карту", cash2(entry.net)) : entry.kind === "transfer" ? pair2("Перевод всех минут", mins(entry.quantity)) + pair2("Комиссия 10% (расчёт)", mins(entry.feeMinutes)) + pair2("Зачислено на счёт", entry.creditMinutes == null ? "Нет данных" : money(entry.creditMinutes * RUB_PER_MINUTE5)) : "") + pair2("Накоплено после", mins(entry.minutes)) + pair2("Баланс RG после", entry.main === null ? "Нет данных" : money(entry.main * RUB_PER_MINUTE5));
      }
      error2.textContent = "";
      submit.disabled = false;
      return next;
    }
    form.addEventListener("input", validate);
    form.addEventListener("change", validate);
    validate();
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const saved = await withStorageLock(async () => {
        if (isStorageBlocked() || !await verifyRevision()) return false;
        const next = validate();
        if (!next) return false;
        let staged;
        if (row2) {
          const rev = state.revision;
          try {
            staged = await prepareSnapshot("before-finance-edit");
          } catch (error3) {
            notice("Не удалось создать снимок. Правка остановлена. " + error3.message);
            return false;
          }
          if (state.revision !== rev || !await verifyRevision()) return false;
        }
        const event = await saveHistoryChange("finance", next, { snapshot: staged, kind: row2 ? "edit" : snapshot ? "snap" : "manual", type: snapshot ? "Сверка минут" : "Финансы" });
        if (event && staged) await settleSnapshot().catch(() => {
        });
        return event;
      });
      if (!saved) return;
      selectTab(snapshot ? "overview" : "ledger");
      if (!snapshot) {
        const savedRow = state.finance.find((x) => x.id === id);
        if (!inFinancePeriod(savedRow.timestamp, core_default.getPeriodRange(mode))) mode = "all";
        const selected = financePeriod(buildFinanceLedger(state.sessions, state.finance), state.finance, mode);
        const index = selected.rows.filter((r) => r.kind !== "earned").reverse().findIndex((x) => x.row?.id === id);
        page2 = Math.max(0, Math.floor(index / 7));
      }
      emitDataChanged();
      notice(snapshot ? "Снимок сохранён. Баланс не изменился." : row2 ? "Изменения сохранены." : "Операция записана.");
      if (row2) {
        showToast("Операция изменена", "Отменить", async () => {
          const result = await applyHistoryAction(saved.id);
          emitDataChanged();
          showToast(result.error || "Прежняя запись восстановлена", void 0, void 0, result.error ? "warning" : "success");
        });
      }
    });
    editor.querySelector("input,select")?.focus();
  }
  root.addEventListener("click", (event) => {
    const b = event.target.closest("button");
    if (!b) return;
    if (b.dataset.gfTab) {
      selectTab(b.dataset.gfTab);
      return;
    }
    if (b.dataset.gfInvest) {
      navigate("accounts", false, true);
      refreshAccounts(b.dataset.gfInvest);
      return;
    }
    if (b.dataset.gfEdit) {
      const row2 = state.finance.find((r) => String(r.id) === b.dataset.gfEdit);
      if (row2) startEditor(financeKind(row2), row2);
      return;
    }
    const action3 = b.dataset.gfAction;
    if (action3 === "close") {
      dismiss();
      return;
    }
    if (action3 === "balance") return details("Подробнее о балансе", balanceDetails(book));
    if (action3 === "card" || action3 === "steam") return details(action3 === "card" ? "Получено на карту" : "Зачислено в Steam", payoutDetails(book, action3));
    if (action3 === "reconcile") return details("Сверка данных", reconcileDetails(book));
    if (["card-log", "steam-log", "review"].includes(action3)) {
      filter = action3 === "review" ? "ambiguous" : action3.split("-")[0];
      mode = "all";
      page2 = 0;
      selectTab("ledger", false);
      window.scrollTo(0, 0);
      return;
    }
    switch (action3) {
      case "import":
        openImport();
        break;
      case "snapshot":
        startEditor("snapshot");
        break;
      case "cancel":
        closeEditor();
        refresh();
        break;
      case "prev":
        page2--;
        refresh();
        body.querySelector("[data-gf-action=prev]")?.focus();
        break;
      case "next":
        page2++;
        refresh();
        body.querySelector("[data-gf-action=next]")?.focus();
        break;
    }
  });
  typeFilter.addEventListener("change", () => {
    filter = typeFilter.value;
    page2 = 0;
    refresh();
  });
  return { refresh, slot, openImport, showLedger() {
    mode = "all";
    selectTab("ledger");
  }, leave: () => {
    closeEditor();
    notice("");
  } };
}

// views/graphite-sessions.js?v=7
var { parseDateTime: parseDateTime6, formatDateTime: formatDateTime3, sessionRecordError: sessionRecordError2, sessionKey: sessionKey2, RUB_PER_MINUTE: RUB_PER_MINUTE6, dayKey: dayKey5, MAX_SESSION_MINUTES } = core_default;
var SESSION_PAGE_SIZE = 8;
var n = (x) => Number(x).toLocaleString("ru-RU", { maximumFractionDigits: 2 });
var mins2 = (x) => n(x);
var income = (x) => (x * RUB_PER_MINUTE6).toLocaleString("ru-RU", { style: "currency", currency: "RUB" });
var shortMonths = "янв фев мар апр мая июн июл авг сен окт ноя дек".split(" ");
var paths2 = { left: "m15 6-6 6 6 6", right: "m9 6 6 6-6 6", down: "m6 9 6 6 6-6", search: "M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16Zm6-2 5 5", close: "m6 6 12 12M18 6 6 18", edit: "m4 16 12-12 4 4L8 20H4Z", trash: "M3 6h18M9 6V3h6v3m-9 0 1 15h10l1-15M10 10v7m4-7v7" };
var icon4 = (k) => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="' + paths2[k] + '"/></svg>';
var fold = (s) => String(s ?? "").toLocaleLowerCase("ru-RU").normalize("NFKC").replace(/[’']/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
var pad = (n2) => String(n2).padStart(2, "0");
var time = (d) => [d.getHours(), d.getMinutes(), d.getSeconds()].map(pad).join(":");
function sessionJournal(rows, { query: query2 = "", account = null } = {}) {
  const terms = fold(query2).split(" ").filter(Boolean);
  const source2 = account ? sessionsForExactAccount(rows, account) : rows;
  const filtered = source2.filter((r) => {
    const index = fold(r.account + " " + r.game);
    return terms.every((t) => index.includes(t));
  }).map((r, i) => ({ r, i, date: parseDateTime6(r.startedAt) })).sort((a, b) => (b.date?.getTime() ?? -Infinity) - (a.date?.getTime() ?? -Infinity) || a.i - b.i).map((x) => x.r);
  const groups = groupSessionsByMonth(filtered);
  return { groups, years: [...new Set(groups.map((g) => g.key === "no-date" ? "no-date" : g.key.slice(0, 4)))], count: filtered.length };
}
function journalYear(journal, year, query2 = "") {
  const actual = journal.groups.filter((g) => year === "no-date" ? g.key === "no-date" : g.key.startsWith(year + "-"));
  if (query2.trim() || year === "no-date" || !year) return actual;
  const map = new Map(actual.map((g) => [g.key, g]));
  return Array.from({ length: 12 }, (_, i) => {
    const key2 = year + "-" + pad(12 - i);
    return map.get(key2) || { key: key2, label: sessionMonthLabel(key2), sessions: [], minutes: 0 };
  });
}
function sessionPage(rows, page2, size = SESSION_PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(pages - 1, Math.max(0, Number.isInteger(page2) ? page2 : 0));
  return { page: current, pages, rows: rows.slice(current * size, (current + 1) * size), first: current * size + 1, last: Math.min((current + 1) * size, rows.length) };
}
function editSessionRecord(old, fields, rows) {
  const date3 = String(fields.date || ""), clock = String(fields.time || "");
  const next = { ...old, startedAt: date3 + " " + (clock.length === 5 ? clock + ":00" : clock), duration: Number(fields.minutes), account: String(fields.account || "").trim(), game: String(fields.game || "").trim() };
  const error2 = sessionRecordError2(next);
  if (error2) return { error: error2 };
  if (sessionKey2(next) !== sessionKey2(old) && rows.some((r) => r.id !== old.id && sessionKey2(r) === sessionKey2(next))) return { error: "Такая сессия уже существует. Проверьте данные." };
  return { next };
}
var prop = (label, value) => "<span><small>" + escapeHtml(label) + "</small>" + escapeHtml(value) + "</span>";
var action = (key2, label, glyph2 = "") => '<button type="button" data-ss-act="' + key2 + '">' + (glyph2 ? icon4(glyph2) : "") + escapeHtml(label) + "</button>";
function sessionDetailMarkup(r, mode = "") {
  const d = parseDateTime6(r.startedAt);
  if (mode === "edit" && d) return '<form class="ss-detail ss-edit"><div class="ss-form"><label>Аккаунт<input name="account" required value="' + escapeHtml(r.account) + '"></label><label>Игра<input name="game" required value="' + escapeHtml(r.game) + '"></label><label>Дата<input name="date" type="date" required value="' + dayKey5(d) + '"></label><label>Начало<input name="time" type="time" step="1" required value="' + time(d) + '"></label><label>Начислено минут<input name="minutes" type="number" step="any" min="0.000000001" max="' + MAX_SESSION_MINUTES + '" required value="' + escapeHtml(r.duration) + '"></label></div><div class="ss-error" role="alert"></div><div class="ss-actions"><button type="submit" class="ss-main">Сохранить</button>' + action("cancel", "Отмена") + "</div></form>";
  return '<div class="ss-detail"><div class="ss-info">' + prop("Начало", formatDateTime3(r.startedAt, true)) + prop("Начислено минут", mins2(r.duration)) + prop("Доход", income(r.duration)) + '</div><div class="ss-actions"><button type="button" data-account-link="' + escapeHtml(r.account) + '">Открыть аккаунт</button>' + action("edit", "Редактировать", "edit") + action("delete", "Удалить", "trash") + "</div></div>";
}
function sessionRowMarkup(r, selected = null, mode = "") {
  const d = parseDateTime6(r.startedAt), open2 = selected === String(r.id);
  return '<div class="ss-item"><button type="button" class="ss-grid ss-entry" aria-expanded="' + open2 + '" data-ss-id="' + escapeHtml(r.id) + '"><span>' + (d ? d.getDate() + " " + shortMonths[d.getMonth()] : "Без даты") + "<small>" + (d ? time(d).slice(0, 5) : "—") + '</small></span><span class="ss-game">' + escapeHtml(r.game) + '<small class="ss-compact">' + escapeHtml(r.account) + '</small></span><span class="ss-wide">' + escapeHtml(r.account) + '</span><span class="ss-wide ss-right">' + mins2(r.duration) + '</span><span class="ss-right ss-amount">' + income(r.duration) + '<small class="ss-compact">' + mins2(r.duration) + ' мин</small></span><span class="ss-chevron">' + icon4("right") + "</span></button>" + (open2 ? sessionDetailMarkup(r, mode) : "") + "</div>";
}
function pager(key2, p) {
  if (p.pages <= 1) return "";
  const arrow3 = (page2, label, glyph2) => '<button type="button" data-ss-step="' + page2 + '" aria-label="' + label + '"' + (page2 < 0 || page2 >= p.pages ? " disabled" : "") + ">" + icon4(glyph2) + "</button>";
  return '<div class="ss-pages" data-ss-pages="' + key2 + '"><span>' + n(p.first) + "–" + n(p.last) + " из " + n(p.total) + "</span><div>" + arrow3(p.page - 1, "Новые сессии", "left") + '<select aria-label="Страница сессий">' + Array.from({ length: p.pages }, (_, i) => '<option value="' + i + '"' + (i === p.page ? " selected" : "") + ">" + (i + 1) + " / " + p.pages + "</option>").join("") + "</select>" + arrow3(p.page + 1, "Предыдущие сессии", "right") + "</div></div>";
}
function sessionMonthMarkup(g, expanded, page2, selected, mode) {
  const metric = (label, value, extra = "") => '<span class="ss-metric ' + extra + '"><small>' + label + "</small>" + value + "</span>";
  if (!g.sessions.length) return '<article class="ss-month"><button class="ss-month-head ss-no-month" disabled type="button"><span class="ss-title">' + escapeHtml(g.label) + '</span><span class="ss-no-label">Нет сессий</span></button></article>';
  const p = sessionPage(g.sessions, page2);
  return '<article class="ss-month" aria-label="' + escapeHtml(g.label) + '"><button class="ss-month-head" type="button" aria-expanded="' + expanded + '" data-ss-key="' + g.key + '"><span class="ss-title">' + escapeHtml(g.label) + "</span>" + metric("Сессии", n(g.sessions.length)) + metric("Минуты", mins2(g.minutes)) + metric("Доход", income(g.minutes), "ss-money") + '<span class="ss-head-chev">' + icon4("down") + "</span></button>" + (expanded ? '<div class="ss-grid ss-labels"><span>Начало</span><span>Игра</span><span>Аккаунт</span><span class="ss-right">Минуты</span><span class="ss-right">Доход</span></div>' + p.rows.map((r) => sessionRowMarkup(r, selected, mode)).join("") + pager(g.key, { ...p, total: g.sessions.length }) : "") + "</article>";
}
function mountGraphiteSessions(section2, { requestImport } = {}) {
  const danger = section2.querySelector(".session-danger-zone");
  const root = document.createElement("div");
  root.className = "ss";
  root.innerHTML = '<div class="ss-view"><div class="ss-tools"><div class="ss-years" role="group" aria-label="Год журнала"><button type="button" class="ss-older" aria-label="Предыдущий год">' + icon4("left") + '</button><select aria-label="Год сессий"></select><button type="button" class="ss-newer" aria-label="Следующий год">' + icon4("right") + '</button></div><div class="ss-search">' + icon4("search") + '<input type="search" maxlength="120" placeholder="Поиск по аккаунту или игре" aria-label="Поиск по аккаунту или игре" autocomplete="off" spellcheck="false"><button type="button" class="ss-clear" aria-label="Очистить поиск" hidden>' + icon4("close") + '</button></div></div><div class="ss-scope" hidden></div><div class="ss-counter"><span role="status"></span><button type="button" class="ss-collapse">Свернуть все</button></div><div class="ss-list"></div><div class="ss-bottom"><button type="button" data-ss-act="import">Импорт сессий</button><button type="button" data-ss-act="csv">Экспорт CSV</button><details class="ss-manage"><summary>Управление данными</summary></details></div></div>';
  section2.prepend(root);
  const $ = (s) => root.querySelector(s), find = $(".ss-search input"), picker = $(".ss-years select"), list = $(".ss-list"), view = $(".ss-view");
  $(".ss-manage").append(danger);
  let journal = { groups: [], years: [], count: 0 }, year = "", expanded = /* @__PURE__ */ new Map(), selected = null, mode = "", scope = null, scopeName = "", reset = true, editing = null, busy = false;
  const openImport = () => requestImport?.();
  const clearSelection = () => {
    selected = null;
    mode = "";
    editing = null;
  };
  const inYear = () => journalYear(journal, year, find.value);
  const populated = () => inYear().filter((g) => g.sessions.length);
  function refresh() {
    const previousYear = year;
    journal = sessionJournal(state.sessions, { query: find.value, account: scope });
    if (!journal.years.includes(year)) year = journal.years[0] || "";
    if (reset || previousYear !== year) {
      expanded.clear();
      clearSelection();
      const first = populated()[0];
      if (first) expanded.set(first.key, 0);
      reset = false;
    }
    const groups = inYear(), valid = new Set(populated().map((g) => g.key));
    for (const [key2, p] of expanded) {
      const g = groups.find((g2) => g2.key === key2);
      if (!valid.has(key2)) expanded.delete(key2);
      else expanded.set(key2, sessionPage(g.sessions, p).page);
    }
    const row2 = state.sessions.find((r) => String(r.id) === selected);
    if (!row2 || !groups.some((g) => expanded.has(g.key) && sessionPage(g.sessions, expanded.get(g.key)).rows.includes(row2))) clearSelection();
    if (mode === "edit" && row2 !== editing) clearSelection();
    picker.innerHTML = journal.years.map((y) => '<option value="' + y + '"' + (y === year ? " selected" : "") + ">" + (y === "no-date" ? "Без даты" : y) + "</option>").join("");
    $(".ss-years").hidden = !journal.years.length;
    $(".ss-older").disabled = journal.years.indexOf(year) >= journal.years.length - 1;
    $(".ss-newer").disabled = journal.years.indexOf(year) <= 0;
    $(".ss-clear").hidden = !find.value;
    const count2 = groups.reduce((sum, g) => sum + g.sessions.length, 0);
    $(".ss-counter span").textContent = (find.value.trim() ? "Найдено" : "Сессий") + (year && year !== "no-date" ? " за " + year : "") + " · " + n(count2);
    $(".ss-collapse").hidden = !count2;
    $(".ss-collapse").textContent = expanded.size ? "Свернуть все" : "Раскрыть все";
    $(".ss-scope").hidden = !scope;
    $(".ss-scope").innerHTML = scope ? "Аккаунт: " + escapeHtml(scopeName) + " " + action("clear-scope", "Сбросить") : "";
    list.innerHTML = count2 ? groups.map((g) => sessionMonthMarkup(g, expanded.has(g.key), expanded.get(g.key), selected, mode)).join("") : '<div class="ss-empty"><strong>' + (state.sessions.length ? "Сессий не найдено" : "Пока нет сессий") + "</strong><span>" + (state.sessions.length ? "Проверьте логин или название игры" : "Импортируйте подробный отчёт RentalGames.") + "</span>" + (state.sessions.length ? action("reset", "Сбросить поиск") : action("import", "Импорт сессий")) + "</div>";
    $('.ss-bottom [data-ss-act="csv"]').disabled = !count2;
    $('.ss-bottom [data-ss-act="import"]').hidden = !state.sessions.length;
  }
  function focusData(key2, value) {
    [...list.querySelectorAll("[data-" + key2 + "]")].find((el) => el.getAttribute("data-" + key2) === value)?.focus({ preventScroll: true });
  }
  function search2() {
    reset = true;
    refresh();
  }
  function reveal(row2) {
    const group2 = journal.groups.find((g) => g.sessions.some((r) => r.id === row2.id));
    if (!group2) return false;
    const targetYear = group2.key === "no-date" ? "no-date" : group2.key.slice(0, 4);
    if (year !== targetYear) {
      year = targetYear;
      expanded.clear();
    }
    expanded.set(group2.key, Math.floor(group2.sessions.findIndex((r) => r.id === row2.id) / SESSION_PAGE_SIZE));
    selected = String(row2.id);
    mode = "";
    editing = null;
    refresh();
    focusData("ss-id", selected);
    return true;
  }
  function chooseYear(value) {
    if (!journal.years.includes(value)) return;
    year = value;
    expanded.clear();
    clearSelection();
    refresh();
    picker.focus({ preventScroll: true });
  }
  function turn(key2, page2) {
    expanded.set(key2, page2);
    clearSelection();
    refresh();
    focusData("ss-key", key2);
  }
  async function change(next, old) {
    if (busy) return;
    busy = true;
    const id = old.id;
    let issue = null;
    const changed = await withStorageLock(async () => {
      const index = state.sessions.findIndex((x) => x.id === id);
      if (index < 0 || state.sessions[index] !== old || isStorageBlocked()) return false;
      if (next) {
        const check2 = editSessionRecord(old, { date: next.startedAt.slice(0, 10), time: next.startedAt.slice(11), minutes: next.duration, account: next.account, game: next.game }, state.sessions);
        if (check2.error) {
          issue = check2.error;
          return false;
        }
      }
      const candidate = state.sessions.slice();
      if (next) candidate[index] = next;
      else candidate.splice(index, 1);
      issue = sessionMutationIssue(state.sessions, candidate, state.finance);
      if (issue) return false;
      let staged;
      if (!next) {
        const rev = state.revision;
        if (!await verifyRevision()) return false;
        try {
          staged = await prepareSnapshot("before-delete");
        } catch (error2) {
          issue = "Не удалось создать снимок. Удаление остановлено. " + error2.message;
          return false;
        }
        if (state.revision !== rev || !await verifyRevision()) return false;
      }
      const event = await saveHistoryChange("sessions", candidate, { snapshot: staged, kind: next ? "edit" : "delete" });
      if (event && staged) await settleSnapshot().catch(() => {
      });
      return event ? { index, logged: true, id: event.id } : false;
    });
    busy = false;
    if (!changed) {
      showToast(issue || "Изменение не сохранено. Проверьте актуальные данные.", void 0, void 0, "warning");
      emitDataChanged();
      return;
    }
    clearSelection();
    emitDataChanged();
    const shown = next && reveal(next);
    const message = (next ? shown ? "Сессия изменена" : "Сессия изменена и больше не подходит под поиск" : "Сессия удалена") + (changed.logged ? "" : " · журнал изменений не сохранён");
    showToast(message, "Отменить", async () => {
      const result = await applyHistoryAction(changed.id);
      emitDataChanged();
      if (!result.error && section2.classList.contains("active")) reveal(old);
      showToast(result.error || "Сессия восстановлена", void 0, void 0, result.error ? "warning" : "success");
    });
    if (!next || !shown) document.querySelector("#toast button")?.focus({ preventScroll: true });
  }
  find.addEventListener("input", search2);
  find.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      find.value = "";
      search2();
    }
  });
  $(".ss-clear").onclick = () => {
    find.value = "";
    search2();
    find.focus();
  };
  picker.onchange = () => chooseYear(picker.value);
  $(".ss-older").onclick = () => chooseYear(journal.years[journal.years.indexOf(year) + 1]);
  $(".ss-newer").onclick = () => chooseYear(journal.years[journal.years.indexOf(year) - 1]);
  $(".ss-collapse").onclick = () => {
    const open2 = !expanded.size;
    expanded.clear();
    if (open2) populated().forEach((g) => expanded.set(g.key, 0));
    clearSelection();
    refresh();
  };
  root.addEventListener("change", (e) => {
    const p = e.target.closest("[data-ss-pages]");
    if (p && e.target.matches("select")) turn(p.dataset.ssPages, Number(e.target.value));
  });
  root.addEventListener("submit", (e) => {
    if (!e.target.matches(".ss-edit")) return;
    e.preventDefault();
    if (!editing || busy) return;
    const r = editSessionRecord(editing, Object.fromEntries(new FormData(e.target)), state.sessions);
    if (r.error) {
      e.target.querySelector(".ss-error").textContent = r.error;
      return;
    }
    if (JSON.stringify(r.next) === JSON.stringify(editing)) {
      mode = "";
      editing = null;
      refresh();
      return;
    }
    change(r.next, editing);
  });
  root.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const { ssKey, ssId, ssStep, ssAct } = b.dataset;
    if (ssKey) {
      if (expanded.has(ssKey)) expanded.delete(ssKey);
      else expanded.set(ssKey, 0);
      clearSelection();
      refresh();
      focusData("ss-key", ssKey);
      return;
    }
    if (ssId !== void 0) {
      const activate = selected !== ssId;
      clearSelection();
      if (activate) selected = ssId;
      refresh();
      focusData("ss-id", ssId);
      return;
    }
    if (ssStep !== void 0) {
      turn(b.closest("[data-ss-pages]").dataset.ssPages, Number(ssStep));
      return;
    }
    if (ssAct === "import") {
      openImport();
      return;
    }
    if (ssAct === "csv") {
      exportSessionsCsv(inYear().flatMap((g) => g.sessions));
      return;
    }
    if (ssAct === "clear-scope" || ssAct === "reset") {
      clearAccountScope();
      find.value = "";
      reset = true;
      renderSessions();
      return;
    }
    const r = state.sessions.find((x) => String(x.id) === selected);
    if (!r || busy) return;
    if (ssAct === "edit") {
      mode = "edit";
      editing = r;
    } else if (ssAct === "delete") {
      if (await confirmAction({ title: "Удалить эту сессию?", description: "Действие можно отменить в уведомлении или через историю.", confirmLabel: "Удалить сессию", destructive: true })) await change(null, r);
      return;
    } else if (ssAct === "cancel") {
      mode = "";
      editing = null;
    } else return;
    refresh();
    list.querySelector(mode === "edit" ? ".ss-edit input" : '[data-ss-act="edit"]')?.focus({ preventScroll: true });
  });
  registerGraphiteSessionView({ render(nextScope, nextName) {
    if (nextScope !== scope) {
      scope = nextScope;
      find.value = "";
      reset = true;
    }
    scopeName = nextName;
    refresh();
  }, resetQuery() {
    find.value = "";
    reset = true;
  }, openImport });
  return { openImport, showImported(rows) {
    clearAccountScope();
    find.value = "";
    reset = true;
    renderSessions();
    const newest = rows.slice().sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)))[0];
    if (newest && reveal(newest)) {
      [...list.querySelectorAll("[data-ss-id]")].find((el) => el.dataset.ssId === String(newest.id))?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
  }, leave() {
    clearSelection();
    refresh();
  } };
}

// views/graphite-history.js?v=4
var icons = { import: "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4", edit: "m4 16 11-11 4 4L8 20H4zM13 7l4 4", delete: "M3 6h18M9 6V3h6v3m4 0-1 15H6L5 6m5 4v7m4-7v7", restore: "M3 12a9 9 0 1 1 2.6 6.4M3 5v7h7", undo: "M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10", rollback: "M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10", cost: "M5 4h14v16H5zM8 8h8m-8 4h3m2 0h3m-8 4h3m2 0h3", snap: "M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18", manual: "M12 5v14M5 12h14", down: "m6 9 6 6 6-6", right: "m9 6 6 6-6 6", clock: "M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18", shield: "m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6zM9 12l2 2 4-4" };
var icon5 = (k) => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="' + (icons[k] || icons.edit) + '"/></svg>';
var fmt6 = (n2) => Number(n2).toLocaleString("ru-RU", { maximumFractionDigits: 2 });
var count = (n2) => fmt6(n2) + " " + pluralRu(n2, ["запись", "записи", "записей"]);
var date2 = (d) => new Date(d).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
var time2 = (d) => new Date(d).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
var mins3 = (n2) => fmt6(n2) + " мин.";
var pair3 = (label, value) => '<div class="hx-pair"><span>' + escapeHtml(label) + "</span><strong>" + escapeHtml(value) + "</strong></div>";
var title = { import: "Импорт", edit: "Изменение записи", delete: "Удаление", restore: "Восстановление", undo: "Отмена изменения", rollback: "Отмена импорта", cost: "Изменение стоимости", snap: "Сверка минут", manual: "Ручная операция" };
var costText = (v) => v == null ? "Не указано" : money(v);
function recordDetails(row2, field, prefix = "") {
  if (field === "sessions") return pair3(prefix + "Начало", row2.startedAt) + pair3(prefix + "Аккаунт", row2.account) + pair3(prefix + "Игра", row2.game) + pair3(prefix + "Длительность", mins3(row2.duration));
  return pair3(prefix + "Дата операции", row2.timestamp) + pair3(prefix + "Описание", row2.description) + pair3(prefix + "Количество", row2.quantityRaw) + pair3(prefix + "Сумма", row2.amountRaw) + pair3(prefix + "Баланс после", row2.balanceAfterRaw);
}
function dayLabel(at) {
  const today = /* @__PURE__ */ new Date(), yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const prefix = at.toDateString() === today.toDateString() ? "Сегодня · " : at.toDateString() === yesterday.toDateString() ? "Вчера · " : "";
  return prefix + at.toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
}
function rowInfo(e, tab) {
  const d = e.detail, kind = historyKind(e), r = d?.removed[0] || d?.changed[0]?.after;
  const domain = d?.field === "sessions" ? "Сессии" : d?.field === "finance" ? "Финансы" : d?.field === "accountCosts" ? "Аккаунты" : e.type;
  let label = title[kind] || e.type;
  if (kind === "import") label = d?.field === "finance" || e.type === "Финансы" ? "Импорт финансов" : d?.field === "sessions" || e.type === "Сессия" ? "Импорт сессий" : "Импорт: " + e.type;
  if (tab === "bin" && r && d.removed.length === 1) label = d.field === "sessions" ? r.game : "Финансовая операция";
  if (tab === "bin" && d?.removed.length > 1) label = fmt6(d.removed.length) + " " + (d.field === "sessions" ? pluralRu(d.removed.length, ["сессия", "сессии", "сессий"]) : pluralRu(d.removed.length, ["операция", "операции", "операций"]));
  let sub = r && d.field === "sessions" && d.removed.length <= 1 ? tab === "bin" ? r.account : r.account + " · " + r.game : domain;
  if (d?.kind === "cost" && d.costs.length === 1) sub = d.costs[0].account;
  if (kind === "import") sub = e.duplicates ? fmt6(e.duplicates) + " возможных дублей" : domain;
  const amount2 = kind === "import" ? "+" + fmt6(e.added) : ["delete", "rollback"].includes(kind) ? "−" + fmt6(e.total) : kind === "restore" ? "+" + fmt6(e.total) : fmt6(e.total);
  return { label, sub, amount: amount2 };
}
function mountGraphiteHistory(section2) {
  section2.insertAdjacentHTML("beforeend", '<div class="hx"><div class="hx-tabs" role="group" aria-label="Разделы истории"><button type="button" data-hx-tab="all">Все изменения</button><button type="button" data-hx-tab="imports">Импорты</button><button type="button" data-hx-tab="bin">Корзина <span class="hx-count" hidden></span></button></div><div class="hx-policy" hidden>' + icon5("clock") + 'Через 30 дней записи удаляются из корзины навсегда.</div><div class="hx-notice" role="status" hidden></div><div class="hx-list"></div></div>');
  const root = section2.querySelector(".hx"), list = root.querySelector(".hx-list"), policy = root.querySelector(".hx-policy"), notice = root.querySelector(".hx-notice");
  let tab = "all", selected = "", confirm = "", limit = 18, closed = /* @__PURE__ */ new Set(), message = "", warning = false, busy = false, timer;
  const key2 = (e) => e.detail ? e.id : "legacy-" + state.importLog.indexOf(e);
  const button2 = (act, label, cls = "") => '<button type="button" data-hx-act="' + act + '" class="' + cls + '"' + (busy ? " disabled" : "") + ">" + label + "</button>";
  function details(e) {
    const d = e.detail, kind = historyKind(e), done = historyResolved(e, state.importLog);
    let body = pair3("Тип данных", e.type) + pair3("Дата изменения", date2(e.importedAt) + " · " + time2(e.importedAt));
    if (kind === "import") body += pair3("Строк в отчёте", fmt6(e.total)) + pair3("Добавлено", fmt6(e.added)) + pair3("Возможные дубли", fmt6(e.duplicates)) + pair3("Пропущено / ошибки", fmt6(e.errors));
    else body += pair3("Записей", fmt6(e.total));
    if (!d) return '<div class="hx-detail">' + body + '<p class="hx-help">В старом журнале сохранено только количество записей. Восстановление и отмена недоступны.</p></div>';
    if (d.minutes !== void 0) body += pair3("Всего минут", mins3(d.minutes)) + pair3("Начислено до комиссий", money(d.minutes * core_default.RUB_PER_MINUTE));
    if (d.removed.length) {
      body += d.removed.slice(0, 3).map((r) => '<div class="hx-record">' + recordDetails(r, d.field) + "</div>").join("");
      if (d.removed.length > 3) body += '<p class="hx-help">И ещё ' + count(d.removed.length - 3) + ". При восстановлении возвращаются все записи события.</p>";
    }
    if (d.changed.length) body += d.changed.slice(0, 3).map((c) => '<div class="hx-record">' + recordDetails(c.before, d.field, "Было · ") + recordDetails(c.after, d.field, "Стало · ") + "</div>").join("");
    if (d.costs.length) for (const c of d.costs.slice(0, 5)) {
      body += pair3("Аккаунт", c.account);
      if (c.before?.accountCost !== c.after?.accountCost) body += pair3("Стоимость аккаунта", costText(c.before?.accountCost) + " → " + costText(c.after?.accountCost));
      for (const game of /* @__PURE__ */ new Set([...Object.keys(c.before?.games || {}), ...Object.keys(c.after?.games || {})])) if (core_default.ownValue(c.before?.games, game) !== core_default.ownValue(c.after?.games, game)) body += pair3(game, costText(core_default.ownValue(c.before?.games, game)) + " → " + costText(core_default.ownValue(c.after?.games, game)));
    }
    if (["snap", "manual"].includes(kind) && d.added.length === 1) {
      const r = state.finance.find((x) => x.id === d.added[0].id && historySignature(x) === d.added[0].sig);
      if (r) body += recordDetails(r, "finance");
    }
    if (isTrashed(e, state.importLog)) body += pair3("Удаление из корзины", date2(trashDeadline(e)) + " · " + time2(trashDeadline(e)));
    if (d.expired) body += '<p class="hx-help">Срок восстановления истёк.</p>';
    else if (done) body += '<p class="hx-help">Действие уже выполнено.</p>';
    else if (["import", "edit", "cost", "snap", "manual", "delete", "rollback"].includes(kind)) {
      const plan = isStorageBlocked() ? { error: "Локальное хранилище недоступно. Перезагрузите страницу." } : planHistoryAction(e);
      const label = ["delete", "rollback"].includes(kind) ? "Восстановить" : kind === "import" ? "Отменить импорт" : "Отменить изменение";
      if (plan.error) body += '<p class="hx-help hx-warn">' + escapeHtml(plan.error) + "</p>";
      else if (confirm === key2(e)) body += '<div class="hx-check">' + icon5("shield") + "<span>" + (kind === "import" ? "Добавленные записи попадут в корзину на 30 дней. Перед отменой будет создан снимок." : label === "Восстановить" ? "Вернуть записи в исходный журнал?" : "Вернуть прежнее состояние?") + '</span></div><div class="hx-actions">' + button2("apply", label, "hx-primary") + button2("cancel", "Назад") + "</div>";
      else body += '<div class="hx-actions">' + button2("check", icon5(label === "Восстановить" ? "restore" : "undo") + label) + "</div>";
    }
    return '<div class="hx-detail">' + body + "</div>";
  }
  function render() {
    const entries = historyList(state.importLog, tab), bin = historyList(state.importLog, "bin"), badge = root.querySelector(".hx-count");
    root.querySelectorAll("[data-hx-tab]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.hxTab === tab)));
    badge.hidden = !bin.length;
    badge.textContent = fmt6(bin.length);
    policy.hidden = tab !== "bin";
    notice.hidden = !message;
    notice.textContent = message;
    notice.classList.toggle("hx-warn", warning);
    const groups = historyGroups(entries.slice(0, limit)), totals = new Map(historyGroups(entries).map((g) => [g.key, g.count]));
    list.innerHTML = groups.map((g) => '<section class="hx-month"><button type="button" class="hx-month-title" data-hx-month="' + g.key + '" aria-expanded="' + !closed.has(g.key) + '"><strong>' + escapeHtml(g.at.toLocaleDateString("ru-RU", { month: "long", year: "numeric" }).replace(" г.", "")) + "</strong><span>" + count(totals.get(g.key)) + "</span>" + icon5("down") + "</button>" + (closed.has(g.key) ? "" : g.days.map((day) => '<div class="hx-day"><h3>' + escapeHtml(dayLabel(day.at)) + "</h3>" + day.entries.map((e) => {
      const inf = rowInfo(e, tab), open2 = selected === key2(e), kind = historyKind(e);
      return '<div class="hx-event"><button type="button" class="hx-row" data-hx-id="' + escapeHtml(key2(e)) + '" data-kind="' + escapeHtml(kind) + '" aria-expanded="' + open2 + '"><span class="hx-symbol">' + icon5(kind) + '</span><span class="hx-descr"><strong>' + escapeHtml(inf.label) + "</strong><small>" + escapeHtml(inf.sub) + '</small></span><span class="hx-change">' + escapeHtml(inf.amount) + '<small>зап.</small></span><span class="hx-time">' + time2(e.importedAt) + "</span>" + icon5("right") + "</button>" + (open2 ? details(e) : "") + "</div>";
    }).join("") + "</div>").join("")) + "</section>").join("") + (!entries.length ? '<div class="hx-empty">' + icon5(tab === "bin" ? "delete" : tab === "imports" ? "import" : "clock") + "<strong>" + (tab === "bin" ? "Корзина пуста" : tab === "imports" ? "Импортов пока нет" : "История пока пуста") + "</strong></div>" : "") + (entries.length > limit ? button2("more", "Показать ещё " + icon5("down"), "hx-more") : "");
  }
  const focus2 = (attr, value) => [...root.querySelectorAll("[" + attr + "]")].find((x) => x.getAttribute(attr) === value)?.focus({ preventScroll: true });
  async function cleanup() {
    await withStorageLock(() => expireHistory());
    render();
    clearTimeout(timer);
    if (section2.classList.contains("active")) timer = setTimeout(cleanup, 60 * 60 * 1e3);
  }
  function show(id) {
    tab = "imports";
    selected = id || "";
    confirm = "";
    message = "";
    closed.clear();
    const idx = historyList(state.importLog, tab).findIndex((e) => e.id === id);
    limit = Math.max(18, idx + 1);
    render();
    if (id) focus2("data-hx-id", id);
  }
  root.addEventListener("click", async (ev) => {
    const b = ev.target.closest("button");
    if (!b || busy) return;
    const { hxTab: t, hxMonth: m, hxId: id, hxAct: act } = b.dataset;
    if (t) {
      tab = t;
      selected = confirm = "";
      limit = 18;
      closed.clear();
      message = "";
      render();
      focus2("data-hx-tab", t);
    } else if (m) {
      closed.has(m) ? closed.delete(m) : closed.add(m);
      confirm = "";
      render();
      focus2("data-hx-month", m);
    } else if (id) {
      selected = selected === id ? "" : id;
      confirm = "";
      message = "";
      render();
      focus2("data-hx-id", id);
    } else if (act === "more") {
      limit += 18;
      render();
      focus2("data-hx-act", "more");
    } else if (act === "check") {
      confirm = selected;
      render();
      focus2("data-hx-act", "cancel");
    } else if (act === "cancel") {
      confirm = "";
      render();
      focus2("data-hx-act", "check");
    } else if (act === "apply" && confirm === selected) {
      busy = true;
      render();
      let result;
      try {
        result = await applyHistoryAction(selected);
      } catch (e) {
        result = { error: e.message || "Не удалось выполнить действие." };
      }
      busy = false;
      confirm = "";
      warning = !!result.error;
      message = result.error || (result.event.detail.kind === "restore" ? "Записи восстановлены." : "Изменение отменено.");
      if (!result.error) {
        selected = "";
        emitDataChanged();
        showToast(message, void 0, void 0, "success");
      }
      render();
      focus2("data-hx-tab", tab);
    }
  });
  render();
  return { refresh: () => {
    render();
  }, open: () => {
    render();
    void cleanup();
  }, leave: () => {
    clearTimeout(timer);
    confirm = "";
  }, show };
}

// views/import-model.js?v=2
var { parseBulk, parseFinance: parseFinance3, parseDelimitedLine, parseDateTime: parseDateTime7, sessionKey: sessionKey3, financeKey: financeKey3, RUB_PER_MINUTE: RUB_PER_MINUTE7 } = core_default;
var MAX_IMPORT_BYTES = 20 * 1024 * 1024;
var IMPORT_PAGE_SIZE = 4;
var MAX_IMPORT_ROWS = 5e4;
var rowLimitMessage = "За один импорт можно добавить до 50 000 записей. Разделите отчёт на части. Данные не изменены.";
var rejected = (error2) => ({ kind: "", lines: [], units: [], layout: "", blocked: true, globalErrors: [error2] });
function overLineBudget(text) {
  let breaks = 0;
  for (let pos = text.indexOf("\n"); pos >= 0; pos = text.indexOf("\n", pos + 1)) {
    if (++breaks > MAX_IMPORT_ROWS * 4 + 10) return true;
  }
  let count2 = 0, blocks = false;
  for (const match of text.matchAll(/[^\n]+/g)) {
    const line2 = match[0].trim();
    if (!line2) continue;
    if (++count2 <= 2 && dateStart.test(line2)) blocks = true;
    if (count2 > MAX_IMPORT_ROWS * (blocks ? 4 : 1) + 10) return true;
  }
  return false;
}
var normalizedLines = (text) => String(text ?? "").split(/\r?\n/).map(core_default.trimReportLine).filter(Boolean);
var dateStart = /^\d{4}-\d{2}-\d{2} \d{1,2}:\d{2}:\d{2}$/;
var looksMinutes = /^\d+(?:[.,]\d+)?(?:\s*\(\s*\d+(?:[.,]\d+)?\s*\))?\s*(?:мин\.?)?$/i;
var doubleTime = /^\d+(?:[.,]\d+)?\s*\(\s*\d+(?:[.,]\d+)?\s*\)\s*(?:мин\.?)?$/i;
var delims = ["	", ";", "|", ","];
function structuralSignals(lines) {
  let session = false, finance = false, partial = false;
  for (let i = 0; i < lines.length; i++) {
    const line2 = lines[i];
    if (dateStart.test(line2) && i + 1 < lines.length && doubleTime.test(lines[i + 1])) {
      session = true;
      partial = true;
    }
    if (dateStart.test(line2) && i + 3 < lines.length && looksMinutes.test(lines[i + 1])) session = true;
    for (const d of delims) {
      if (!line2.includes(d)) continue;
      const c = parseDelimitedLine(line2, d);
      if (c.length < 4) continue;
      const fields = c.join(" ").toLocaleLowerCase("ru-RU");
      if (/дата|date|start/i.test(c[0]) && /аккаунт|логин|account|login/.test(fields) && /игр|game/.test(fields) && /мин|длит|duration|minutes/.test(fields)) session = true;
      if (/дата|время|date|timestamp/i.test(c[0]) && /операц|описан|operation|description/i.test(c[1] || "")) finance = true;
      if ((c.length === 4 || c.length === 5) && dateStart.test(c[0]) && looksMinutes.test(c[1])) {
        session = true;
        if (doubleTime.test(c[1])) partial = true;
      }
    }
  }
  return { session, finance, partial };
}
function importLimitError(text) {
  if (text.length > MAX_IMPORT_BYTES || new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) return "Объём данных превышает 20 МБ. Разделите отчёт на части.";
  return overLineBudget(text) ? rowLimitMessage : "";
}
function analyzeImportSource(text, hint = "") {
  const error2 = importLimitError(text);
  if (error2) return rejected(error2);
  if (/[\u0000\uFFFD]/.test(text)) return { kind: "", lines: [], globalErrors: ["Текст повреждён или файл не в UTF-8. Загрузите корректный текстовый отчёт."], units: [], layout: "" };
  let lines = normalizedLines(text);
  if (!lines.length) return { kind: "", lines, globalErrors: ["Вставьте данные или выберите файл."], units: [], layout: "" };
  const s = parseBulk(text, { details: true }), f = parseFinance3(text), signals = structuralSignals(lines);
  const session = signals.session || !!s.records.length || !!s.blocked && !s.invalidHeader, finance = signals.finance || !!f.records.length;
  if (session && finance) return { kind: "mixed", lines, globalErrors: ["Сессии и финансовые операции нужно загрузить отдельно. Разделите исходные данные."], units: [], layout: "" };
  if (f.invalidHeader && signals.finance) return rejected(f.errors[0]);
  if (s.invalidHeader && !finance) return rejected(s.errors[0]);
  const kind = session ? "session" : finance ? "finance" : hint === "session" || hint === "finance" ? hint : "";
  if (!kind) return { kind, lines, globalErrors: ["Не удалось определить тип. Выберите тип отчёта или сверяйтесь с примером."], units: [], layout: "" };
  const p = kind === "session" ? s : f, layout = kind === "session" ? s.layout : "table";
  if (layout === "blocks" && p.blockLines) lines = p.blockLines;
  const errorsByRow = /* @__PURE__ */ new Map(), globalErrors = [];
  for (const error3 of p.errors) {
    const match = error3.match(/^Строка (\d+):\s*(.*)$/s);
    if (match) {
      const n2 = Number(match[1]);
      const list = errorsByRow.get(n2) || [];
      list.push(match[2]);
      errorsByRow.set(n2, list);
    } else if (kind === "session" && layout === "blocks" && /^После удаления пустых строк/.test(error3)) {
      errorsByRow.set(Math.floor(lines.length / 4) + 1, [error3]);
    } else globalErrors.push(error3);
  }
  const recordsByRow = new Map(p.records.map((r) => [r.sourceRow, r]));
  const rows = [.../* @__PURE__ */ new Set([...recordsByRow.keys(), ...errorsByRow.keys()])].sort((a, b) => a - b);
  if (rows.length > MAX_IMPORT_ROWS) return rejected(rowLimitMessage);
  const units = rows.map((no) => {
    const start = layout === "blocks" ? (no - 1) * 4 : no - 1, end = Math.min(lines.length, start + (layout === "blocks" ? 4 : 1));
    return { no, start, end, raw: lines.slice(start, end).join("\n"), record: recordsByRow.get(no) || null, errors: errorsByRow.get(no) || [] };
  });
  if (kind === "session" && signals.partial && !p.blocked) globalErrors.push("В отчёте найдено двойное время. Сформируйте отчёт за период, включающий сессии целиком.");
  return { kind, lines, layout, units, globalErrors, blocked: !!p.blocked || kind === "session" && signals.partial, inferred: session || finance };
}
function repairImportUnit(source2, unit, replacement, omitted = /* @__PURE__ */ new Set(), included = /* @__PURE__ */ new Set()) {
  const lines = normalizedLines(replacement), expected = source2.layout === "blocks" ? 4 : 1;
  if (lines.length !== expected) return { error: expected === 4 ? "Нужны четыре строки: дата и время, минуты, логин, игра." : "Исправление должно занимать одну строку отчёта." };
  const delta = lines.length - (unit.end - unit.start);
  const adjusted = (set) => new Set([...set].filter((k) => k !== unit.start).map((k) => k >= unit.end ? k + delta : k));
  const text = [...source2.lines.slice(0, unit.start), ...lines, ...source2.lines.slice(unit.end)].join("\n");
  const next = analyzeImportSource(text, source2.kind);
  if (next.kind !== source2.kind || next.layout !== source2.layout || next.blocked) return { error: "Формат изменился или отчёт неполный. Исправьте исходные данные на первом шаге." };
  if (!next.units.some((x) => x.start === unit.start)) return { error: "Строка не распознана. Не удаляйте обязательные поля." };
  return { text, source: next, omitted: adjusted(omitted), included: adjusted(included) };
}
var balanceMismatch = (r) => r.balanceBefore !== null && r.quantity !== null && r.balanceAfter !== null && Math.abs(r.balanceBefore + r.quantity - r.balanceAfter) > 0.01;
function buildImportReview(source2, { sessions = [], finance = [], omitted = /* @__PURE__ */ new Set(), included = /* @__PURE__ */ new Set() } = {}) {
  const isSession = source2.kind === "session", existing = isSession ? sessions : finance, key2 = isSession ? sessionKey3 : financeKey3;
  const known = new Set(existing.map(key2)), overlaps = isSession ? null : manualOverlapCheck(finance);
  const valid = [], duplicates = [], possible = [], bad = [], skipped = [];
  for (const u of source2.units) {
    if (omitted.has(u.start)) {
      skipped.push(u);
      continue;
    }
    if (u.errors.length || !u.record) {
      bad.push(u);
      continue;
    }
    const k = key2(u.record);
    if (known.has(k)) {
      duplicates.push(u);
      continue;
    }
    if (overlaps?.(u.record)) {
      const choice = { ...u, separate: included.has(u.start) };
      possible.push(choice);
      if (!choice.separate) {
        duplicates.push(choice);
        continue;
      }
    }
    known.add(k);
    valid.push(u);
  }
  const minutes = isSession ? valid.reduce((sum, u) => sum + u.record.duration, 0) : 0;
  const warnings = [], globalErrors = [...source2.globalErrors];
  let projected = null;
  if (isSession && valid.length && finance.some(isManual)) {
    const issue = sessionMutationIssue(sessions, sessions.concat(valid.map((u) => u.record)), finance);
    if (issue) globalErrors.push(issue);
  }
  if (source2.kind === "finance") {
    const disputed = valid.filter((u) => financeIssue(u.record));
    if (disputed.length) warnings.push("Требуют сверки и не войдут в расчёты: " + disputed.length + ". " + financeIssue(disputed[0].record));
    const mismatches = valid.filter((u) => balanceMismatch(u.record)).length;
    if (mismatches) warnings.push("В " + mismatches + " строках баланс до + количество не совпадает с балансом после. Значения RG не исправляются автоматически.");
    if (valid.length) {
      const candidate = finance.concat(valid.map((u, i) => ({ ...u.record, id: "preview-import-" + i })));
      const book = buildFinanceLedger(sessions, candidate);
      projected = { minutes: book.minutes, mainRub: book.mainRub };
      if (book.main === null && book.issues.some((x) => x.id?.startsWith("preview-import-"))) warnings.push("Остаток счёта RG неизвестен. Сверьте операции с финансовым отчётом.");
      if (finance.some(isManual)) {
        const before = buildFinanceLedger(sessions, finance);
        const issue = transferChangeIssue(before, book);
        if (issue) globalErrors.push(issue);
        const existingInvalid = new Set(before.invalid.map((x) => JSON.stringify([x.id, x.message])));
        if (book.invalid.some((x) => !existingInvalid.has(JSON.stringify([x.id, x.message])))) warnings.push("После импорта ручные финансовые записи могут потребовать сверки. Фактические строки RG сохраняются без изменений.");
      }
    }
  }
  return {
    kind: source2.kind,
    valid,
    duplicates,
    possible,
    bad,
    skipped,
    minutes,
    income: minutes * RUB_PER_MINUTE7,
    warnings,
    projected,
    globalErrors,
    blocked: source2.blocked || globalErrors.length > 0,
    canApply: !source2.blocked && !globalErrors.length && !bad.length && valid.length > 0,
    total: source2.units.length
  };
}
function importReviewFingerprint(review) {
  return JSON.stringify([review.kind, review.valid.map((x) => [x.start, x.record]), review.duplicates.map((x) => x.start), review.bad.map((x) => x.start), review.skipped.map((x) => x.start), review.blocked]);
}
function importPage(rows, page2, size = IMPORT_PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(rows.length / size)), current = Math.max(0, Math.min(pages - 1, Number.isInteger(page2) ? page2 : 0));
  return { page: current, pages, rows: rows.slice(current * size, (current + 1) * size), first: current * size + 1, last: Math.min((current + 1) * size, rows.length), total: rows.length };
}
function planUndoImport(batch, currentSessions, currentFinance) {
  const isSession = batch.kind === "session", current = isSession ? currentSessions : currentFinance;
  const byId3 = new Map(current.map((r) => [r.id, r]));
  if (!batch.rows.length || batch.rows.some((r) => JSON.stringify(byId3.get(r.id)) !== JSON.stringify(r))) return { error: "Импортированные записи были изменены или удалены. Отмена недоступна." };
  const ids = new Set(batch.rows.map((r) => r.id)), next = current.filter((r) => !ids.has(r.id));
  if (!currentFinance.some(isManual)) return { next };
  const issue = financialChangeIssue(
    buildFinanceLedger(currentSessions, currentFinance),
    buildFinanceLedger(isSession ? next : currentSessions, isSession ? currentFinance : next)
  );
  if (issue) return { error: issue };
  return { next };
}

// views/import-storage.js?v=5
var uuid = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
var makeRows = (valid, existing) => {
  const ids = new Set(existing.map((r) => r.id));
  return valid.map((u) => {
    let id;
    do {
      id = uuid();
    } while (ids.has(id));
    ids.add(id);
    return { ...u.record, id };
  });
};
var stale = () => ({ error: "Данные изменились после проверки. Проверьте обновлённый список и подтвердите импорт снова.", stale: true });
async function commitGraphiteImport({ source: source2, omitted, included, expectedRevision, fingerprint }, snapshot = prepareSnapshot) {
  return withStorageLock(async () => {
    if (isStorageBlocked()) return { error: "Локальные данные прочитаны не полностью. Импорт остановлен." };
    if (state.revision !== expectedRevision || !await verifyRevision()) return stale();
    const reparsed = analyzeImportSource(source2.lines.join("\n"), source2.kind);
    const review = buildImportReview(reparsed, { sessions: state.sessions, finance: state.finance, omitted, included });
    if (!review.canApply || importReviewFingerprint(review) !== fingerprint) return stale();
    let staged;
    try {
      staged = await snapshot("before-import");
    } catch (error2) {
      return { error: "Не удалось создать снимок. Импорт остановлен. " + (error2.message || "") };
    }
    if (state.revision !== expectedRevision || !await verifyRevision()) return stale();
    const isSession = review.kind === "session", field = isSession ? "sessions" : "finance", type = isSession ? "Сессия" : "Финансы";
    const rows = makeRows(review.valid, state[field]);
    const event = await saveHistoryChange(field, state[field].concat(rows), { kind: "import", snapshot: staged, expectedRevision, type, total: review.total, duplicates: review.duplicates.length, errors: review.skipped.length });
    if (!event) return { error: "Не удалось сохранить данные и журнал. Импорт не подтверждён." };
    if (staged?.token) await settleSnapshot().catch(() => {
    });
    const logged = true;
    return { historyId: event.id, kind: review.kind, rows: rows.map((r) => ({ ...r })), total: review.total, duplicates: review.duplicates.length, possible: review.duplicates.filter((u) => u.separate === false).length, skipped: review.skipped.length, minutes: review.minutes, income: review.income, logged, undone: false };
  });
}
async function undoGraphiteImport(batch, snapshot = prepareSnapshot) {
  return withStorageLock(async () => {
    if (batch.undone || isStorageBlocked()) return { error: "Отмена недоступна." };
    if (!await verifyRevision()) return { error: "Данные изменились в другой вкладке. Проверьте их и повторите отмену." };
    const revision = state.revision, plan = planUndoImport(batch, state.sessions, state.finance);
    if (plan.error) return plan;
    let staged;
    try {
      staged = await snapshot("before-undo");
    } catch (error2) {
      return { error: "Не удалось создать снимок. Отмена остановлена. " + (error2.message || "") };
    }
    if (state.revision !== revision || !await verifyRevision()) return { error: "Данные изменились. Отмена остановлена." };
    const isSession = batch.kind === "session", field = isSession ? "sessions" : "finance";
    const event = await saveHistoryChange(field, plan.next, { kind: "rollback", snapshot: staged, expectedRevision: revision, ref: batch.historyId });
    if (!event) return { error: "Не удалось сохранить отмену." };
    if (staged?.token) await settleSnapshot().catch(() => {
    });
    const logged = true;
    return { ...batch, undone: true, undoLogged: logged };
  });
}

// views/graphite-import.js?v=6
var { formatDateTime: formatDateTime4 } = core_default;
var fmt7 = (n2) => Number(n2).toLocaleString("ru-RU", { maximumFractionDigits: 2 });
var countLabel = (n2) => fmt7(n2) + " " + pluralRu(n2, ["запись", "записи", "записей"]);
var names = { session: "Сессии", finance: "Финансовые операции", mixed: "Разные типы данных" };
var icons2 = { x: "m6 6 12 12M18 6 6 18", arrow: "M3 12h17m-6-6 6 6-6 6", file: "M5 3h9l5 5v13H5zM14 3v6h5M12 17v-6m-3 3 3-3 3 3", check: "m5 12 5 5L20 7", undo: "M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10" };
var icon6 = (k) => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="' + icons2[k] + '"/></svg>';
var btn3 = (action3, label, cls = "", off = false, extra = "") => '<button type="button" class="' + cls + '" data-imp="' + action3 + '"' + (off ? " disabled" : "") + extra + ">" + label + "</button>";
var examples = {
  sessions: "2026-12-24 12:45:05\n90\ndemo_atlas\nExample Game A\n2026-12-24 13:15:00\n45\ndemo_nova\nExample Game B",
  finance: "2026-12-24 10:00:00 | Перенос времени. | 0 мин. | 1080 мин. | 1080 мин. | -\n2026-12-24 15:00:00 | Заявка обработана. | - | 1080 мин. | - | 70 руб.",
  issues: "2026-12-24 12:45:05;90;demo_atlas;Example Game A\n2026-12-24 12:45:05;90;demo_atlas;Example Game A\n2026-12-24 13:15:00;?;demo_nova;Example Game B",
  matches: "2026-12-24 10:00:00 | Возврат комиссии. | 0 мин. | 60 мин. | 60 мин. | -\n2026-12-24 10:00:00 | Возврат комиссии. | 0 мин. | 60 мин. | 60 мин. | -\n2026-12-24 15:00:00 | Возврат комиссии. | 60 мин. | 60 мин. | 120 мин. | -"
};
function importRecordMarkup(unit, kind) {
  const r = unit.record;
  if (!r) return "";
  const session = kind === "session";
  const first = session ? r.game : r.description;
  const second = session ? r.account + " · " + formatDateTime4(r.startedAt, true) : formatDateTime4(r.timestamp, true);
  const detail = session ? fmt7(r.duration) + " мин" : r.amountRaw && r.amountRaw !== "-" ? r.amountRaw : r.quantityRaw || "—";
  const extra = session ? money(r.duration * core_default.RUB_PER_MINUTE) : "Строка " + unit.no;
  const raw = !session ? "<small>До: " + escapeHtml(r.balanceBeforeRaw) + " · После: " + escapeHtml(r.balanceAfterRaw) + " · Количество: " + escapeHtml(r.quantityRaw) + "</small>" : "";
  return '<div class="im-record"><span><b>' + escapeHtml(first) + "</b><small>" + escapeHtml(second) + "</small>" + raw + "</span><span><b>" + escapeHtml(detail) + "</b><small>" + escapeHtml(extra) + "</small></span></div>";
}
function importReportMarkup(result) {
  const message = result.undone ? "Добавленные записи удалены из локальной базы. Остальные данные не изменены." : "Всего · " + fmt7(result.total) + " · Добавлено · " + fmt7(result.rows.length) + " · Дубли · " + fmt7(result.duplicates - result.possible) + (result.possible ? " · Возможные повторы · " + fmt7(result.possible) : "") + " · Пропущено вручную · " + fmt7(result.skipped);
  return '<div class="im-result" role="status"><span class="im-success">' + icon6(result.undone ? "undo" : "check") + "</span><h3>" + (result.undone ? "Импорт отменён" : "Импорт завершён") + "</h3><p>" + escapeHtml(message) + "</p>" + (!result.undone && result.kind === "session" ? '<strong class="im-summary">' + escapeHtml(fmt7(result.minutes) + " мин · " + money(result.income)) + "</strong>" : "") + (!result.logged || result.undoLogged === false ? '<p class="im-warning">Данные сохранены, но журнал изменений записать не удалось. Не повторяйте импорт.</p>' : "") + "</div>";
}
function pageMarkup(rows, page2, key2, render) {
  const p = importPage(rows, page2);
  const paging = p.pages <= 1 ? "" : '<div class="im-pages"><span>' + fmt7(p.first) + "–" + fmt7(p.last) + " из " + fmt7(p.total) + "</span><div>" + btn3("page", "Назад", "", p.page === 0, ' data-list="' + key2 + '" data-page-no="' + (p.page - 1) + '"') + btn3("page", "Далее", "", p.page === p.pages - 1, ' data-list="' + key2 + '" data-page-no="' + (p.page + 1) + '"') + "</div></div>";
  return p.rows.map(render).join("") + paging;
}
function mountGraphiteImport({ navigate, onShow, onHistory }) {
  const dialog = document.createElement("dialog");
  dialog.className = "im";
  dialog.setAttribute("aria-labelledby", "im-heading");
  dialog.innerHTML = '<div class="im-head"><h2 id="im-heading">Импорт</h2>' + btn3("close", icon6("x"), "im-close", false, ' aria-label="Закрыть импорт"') + '</div><ol class="im-steps" aria-label="Этапы импорта">' + ["Данные", "Проверка", "Итог"].map((v, i) => "<li><span>" + (i + 1) + "</span>" + v + "</li>").join("") + '</ol><div class="im-draft" hidden></div><div class="im-source">' + btn3("file", '<span class="im-file-symbol">' + icon6("file") + '</span><span><b>Выберите файл</b><span class="im-drag"> или перетащите его сюда</span></span><small>CSV, TSV или TXT</small>', "im-drop") + '<input type="file" class="im-file" hidden accept=".txt,.csv,.tsv,text/plain,text/csv,text/tab-separated-values"><div class="im-or">или</div><label class="im-lbl" for="im-input">Вставьте данные из RentalGames</label><textarea id="im-input" spellcheck="false" autocomplete="off" placeholder="Скопируйте строки сессий или финансовых операций"></textarea><div class="im-helper"><span class="im-detect" role="status">Тип данных определится автоматически</span>' + btn3("clear", "Очистить", "", false, " hidden") + '</div><label class="im-type" hidden>Тип отчёта<select aria-label="Тип отчёта"><option value="">Автоматически</option><option value="session">Сессии</option><option value="finance">Финансы</option></select></label><div class="im-examples"><small>Примеры</small>' + [["sessions", "Сессии"], ["finance", "Финансы"], ["issues", "С ошибками"], ["matches", "Совпадения"]].map(([key2, title2]) => btn3("example", title2, "", false, ' data-example="' + key2 + '"')).join("") + '</div><p class="im-example-note" hidden>Учебный пример: его можно проверить, но нельзя добавить в рабочую базу. Замените его своим отчётом.</p><div class="im-warning im-source-warning" role="alert" hidden></div><div class="im-actions">' + btn3("close", "Закрыть") + btn3("check", "Проверить " + icon6("arrow"), "im-main", true) + '</div></div><div class="im-out" hidden></div>';
  document.body.append(dialog);
  const $ = (s) => dialog.querySelector(s), text = $("#im-input"), file = $(".im-file"), out = $(".im-out"), sourceNode = $(".im-source"), draftNode = $(".im-draft"), type = $(".im-type select");
  let step = 1, draftText = "", filename = "", hint = "", source2 = null, review = null, omitted = /* @__PURE__ */ new Set(), included = /* @__PURE__ */ new Set(), problem = 0, pages = {}, revision = "", fingerprint = "", result = null, notice = "", undoConfirm = false, busy = false, example = false, hasDraft = false, discardConfirm = false, readToken = 0, reading = false, detectTimer, opener = null;
  const editTexts = /* @__PURE__ */ new Map(), detailsOpen = /* @__PURE__ */ new Set();
  function reset() {
    readToken++;
    reading = false;
    clearTimeout(detectTimer);
    step = 1;
    draftText = "";
    filename = "";
    source2 = null;
    review = null;
    omitted = /* @__PURE__ */ new Set();
    included = /* @__PURE__ */ new Set();
    problem = 0;
    pages = {};
    result = null;
    notice = "";
    undoConfirm = false;
    example = false;
    hasDraft = false;
    discardConfirm = false;
    editTexts.clear();
    detailsOpen.clear();
    text.value = "";
    file.value = "";
    type.value = hint;
  }
  function status(msg) {
    notice = msg;
    const w = $(".im-source-warning");
    w.textContent = msg;
    w.hidden = !msg;
    w.classList.toggle("g-loading", reading);
    w.setAttribute("role", reading ? "status" : "alert");
  }
  function draftBanner() {
    draftNode.hidden = step === 3 || !hasDraft;
    draftNode.innerHTML = draftNode.hidden ? "" : discardConfirm ? "<div><strong>Удалить черновик?</strong><small>Правки и пропуски будут потеряны.</small></div>" + btn3("keep", "Оставить") + btn3("discard-now", "Удалить", "im-danger") : "<div><strong>Черновик импорта</strong><small>Доступен до перезагрузки страницы</small></div>" + btn3("discard", "Сбросить");
  }
  function detect() {
    clearTimeout(detectTimer);
    if (!dialog.open || step !== 1) return;
    source2 = analyzeImportSource(draftText, hint);
    const known = source2.kind && source2.kind !== "mixed";
    $(".im-detect").textContent = !draftText.trim() ? "Тип данных определится автоматически" : known ? names[source2.kind] + " · " + countLabel(source2.units.length) : names[source2.kind] || "Проверьте формат";
    $(".im-type").hidden = !draftText.trim() || source2.kind === "mixed" || !!source2.inferred;
    $('[data-imp="check"]').disabled = reading || !draftText.trim() || source2.kind === "mixed" || !known;
    $('[data-imp="clear"]').hidden = !draftText;
    $(".im-drop small").textContent = filename || "CSV, TSV или TXT";
    $(".im-example-note").hidden = !example;
    if (source2.kind === "mixed" || !known && draftText.trim() && source2.globalErrors.length) status(source2.globalErrors.join(" "));
    else if (!known && draftText.trim()) status(source2.globalErrors.join(" "));
    else status(notice);
  }
  function inputChanged(name = "", isExample = false) {
    readToken++;
    reading = false;
    clearTimeout(detectTimer);
    draftText = text.value;
    source2 = null;
    filename = name;
    example = isExample;
    hasDraft = false;
    discardConfirm = false;
    omitted.clear();
    included.clear();
    editTexts.clear();
    detailsOpen.clear();
    notice = "";
    problem = 0;
    pages = {};
    $('[data-imp="check"]').disabled = true;
    $('[data-imp="clear"]').hidden = !draftText;
    $(".im-detect").textContent = draftText.trim() ? "Определяем тип данных…" : "Тип данных определится автоматически";
    $(".im-example-note").hidden = !example;
    draftBanner();
    detectTimer = setTimeout(detect, 140);
  }
  function reviewMarkup() {
    const oldDetails = out.querySelectorAll("details[data-im-details]");
    oldDetails.forEach((el) => {
      if (el.open) detailsOpen.add(el.dataset.imDetails);
      else detailsOpen.delete(el.dataset.imDetails);
    });
    review = buildImportReview(source2, { sessions: state.sessions, finance: state.finance, omitted, included });
    revision = state.revision;
    fingerprint = importReviewFingerprint(review);
    problem = Math.max(0, Math.min(problem, review.bad.length - 1));
    const counts = [["Готово", review.valid.length, "im-green"], ["Дубли", review.duplicates.length, ""], ["Ошибки", review.bad.length + (review.blocked ? 1 : 0), "im-amber"]];
    if (review.skipped.length) counts.push(["Пропущено", review.skipped.length, ""]);
    const block = (key2, title2, body) => '<details data-im-details="' + key2 + '"' + (detailsOpen.has(key2) ? " open" : "") + '><summary class="im-summary">' + escapeHtml(title2) + "</summary>" + body + "</details>";
    let html = '<div class="im-title"><h3>' + escapeHtml(names[review.kind] || "Проверка данных") + "</h3><small>" + countLabel(review.total) + '</small></div><div class="im-counts">' + counts.map(([label, n2, c]) => "<span><small>" + label + '</small><b class="' + c + '">' + fmt7(n2) + "</b></span>").join("") + "</div>";
    if (review.globalErrors.length) html += '<div class="im-problem" role="alert">' + review.globalErrors.map((x) => "<p>" + escapeHtml(x) + "</p>").join("") + "</div>";
    if (review.bad.length && !source2.blocked) {
      const u = review.bad[problem], edit = editTexts.get(u.start) ?? u.raw;
      html += '<div class="im-problem"><div class="im-line"><span class="im-amber">' + (source2.layout === "blocks" ? "Блок " : "Строка ") + u.no + "</span><small>Ошибка " + (problem + 1) + " из " + review.bad.length + "</small></div>" + u.errors.map((e) => "<p>" + escapeHtml(e) + "</p>").join("") + '<label class="sr-only" for="im-correction">Исправить запись</label><textarea id="im-correction" spellcheck="false">' + escapeHtml(edit) + '</textarea><div class="im-inline">' + btn3("problem-prev", "←", "", problem === 0, ' aria-label="Предыдущая ошибка"') + btn3("problem-next", "→", "", problem >= review.bad.length - 1, ' aria-label="Следующая ошибка"') + btn3("skip", "Пропустить") + btn3("fix", "Проверить строку") + "</div></div>";
    }
    if (review.skipped.length) html += block("skipped", "Пропущено вручную · " + fmt7(review.skipped.length), pageMarkup(review.skipped, pages.skipped, "skipped", (u) => '<div class="im-choice"><span>Запись ' + u.no + "<small>" + escapeHtml(u.raw) + "</small></span>" + btn3("restore", "Вернуть", "", false, ' data-unit="' + u.start + '"') + "</div>"));
    const exact = review.duplicates.filter((u) => u.separate === void 0);
    if (exact.length) html += block("duplicates", "Дубли не добавятся · " + fmt7(exact.length), pageMarkup(exact, pages.duplicates, "duplicates", (u) => importRecordMarkup(u, review.kind)));
    if (review.possible.length) {
      html += '<p class="im-warning">Возможные совпадения с ручными записями. Если строка RG заменяет ручную операцию, сначала удалите ручную запись. Раздельный учёт может удвоить выплату.</p>' + pageMarkup(review.possible, pages.possible, "possible", (u) => '<div class="im-choice"><span><strong>Строка ' + u.no + " · " + escapeHtml(u.record.description) + "</strong><small>" + escapeHtml(formatDateTime4(u.record.timestamp, true)) + " · " + escapeHtml(u.record.amountRaw || u.record.quantityRaw || "—") + "</small><small>" + (u.separate ? "Отдельная операция" : "Не добавится") + "</small></span>" + btn3("separate", u.separate ? "Исключить" : "Учесть отдельно", "", false, ' data-unit="' + u.start + '"') + "</div>");
    }
    if (review.valid.length) {
      const list = pageMarkup(review.valid, pages.valid, "valid", (u) => importRecordMarkup(u, review.kind));
      html += review.bad.length || review.blocked ? block("valid", "Готовы к импорту · " + fmt7(review.valid.length), list) : list;
      if (review.kind === "session") html += '<p class="im-message">' + escapeHtml(fmt7(review.minutes) + " мин · " + money(review.income)) + " до комиссий</p>";
      else if (review.projected) html += '<p class="im-message">Расчёт после импорта: накоплено ' + escapeHtml(review.projected.minutes === null ? "нет данных" : fmt7(review.projected.minutes) + " мин") + " · счёт RG до возврата 10%: " + escapeHtml(review.projected.mainRub === null ? "нет данных" : money(review.projected.mainRub)) + ". При неполной истории необходима сверка.</p>";
    }
    for (const w of review.warnings) html += '<p class="im-warning">' + escapeHtml(w) + "</p>";
    const info2 = notice || (example ? "Учебный пример не добавляется в рабочую базу." : review.blocked ? "Исправьте исходный отчёт на первом шаге." : review.bad.length ? "Исправьте или пропустите проблемную запись." : !review.valid.length ? "Новых записей нет. Изменения не нужны." : "Перед импортом будет создан локальный снимок текущих данных.");
    return html + '<p class="' + (notice || review.blocked ? "im-warning" : "im-message") + '" role="status">' + escapeHtml(info2) + '</p><div class="im-actions">' + btn3("back", "К данным") + btn3("apply", busy ? "Сохранение…" : "Добавить · " + fmt7(review.valid.length), "im-main", busy || !review.canApply || example) + "</div>";
  }
  function resultMarkup() {
    return importReportMarkup(result) + (notice ? '<p class="im-warning" role="alert">' + escapeHtml(notice) + "</p>" : "") + (!result.undone && !undoConfirm ? '<div class="im-undo">' + btn3("undo", icon6("undo") + "Отменить импорт") + "</div>" : "") + (undoConfirm ? '<p class="im-message">Удалить только добавленные этим импортом записи? Перед отменой будет создан снимок.</p><div class="im-actions">' + btn3("cancel-undo", "Назад", "", busy) + btn3("revert", busy ? "Отмена…" : "Отменить импорт", "im-danger", busy) + "</div>" : '<div class="im-actions">' + btn3("again", "Новый импорт") + (!result.undone ? btn3("show", result.kind === "session" ? "К сессиям" : "К финансам") : "") + btn3("history", "История") + btn3("done", "Готово", "im-main") + "</div>");
  }
  function paint() {
    draftBanner();
    sourceNode.hidden = step !== 1;
    out.hidden = step === 1;
    [...$(".im-steps").children].forEach((el, i) => {
      el.toggleAttribute("data-past", i + 1 < step);
      if (i + 1 === step) el.setAttribute("aria-current", "step");
      else el.removeAttribute("aria-current");
      el.querySelector("span").innerHTML = i + 1 < step ? icon6("check") : String(i + 1);
    });
    if (step === 1) {
      out.replaceChildren();
      text.value = draftText;
      type.value = hint;
      detect();
    } else out.innerHTML = step === 2 ? reviewMarkup() : resultMarkup();
    $(".im-close").disabled = busy;
  }
  function open2(kind = "") {
    if (dialog.open) return;
    opener = document.activeElement;
    if (!hasDraft || step === 3) {
      hint = kind;
      reset();
    } else if (step === 1 && !hint) hint = kind;
    discardConfirm = false;
    notice = "";
    dialog.showModal();
    paint();
    $(".im-close").focus({ preventScroll: true });
  }
  function close(destination = "") {
    if (busy) return;
    readToken++;
    reading = false;
    clearTimeout(detectTimer);
    if (step < 3 && draftText.trim()) {
      hasDraft = true;
      discardConfirm = false;
    } else reset();
    dialog.close();
    out.replaceChildren();
    text.value = "";
    file.value = "";
    if (destination === "history") navigate("history", false, true);
    else if (opener?.isConnected && opener.getClientRects().length) opener.focus({ preventScroll: true });
    else document.querySelector(".g-head [data-g-action=import]")?.focus({ preventScroll: true });
  }
  async function loadFile(f) {
    if (!f || busy) return;
    const token = ++readToken;
    reading = true;
    clearTimeout(detectTimer);
    $('[data-imp="check"]').disabled = true;
    status("Читаем файл…");
    try {
      if (!/\.(txt|csv|tsv)$/i.test(f.name) || f.size > MAX_IMPORT_BYTES) throw new Error("Выберите файл TXT, CSV или TSV размером до 20 МБ.");
      let value;
      try {
        value = new TextDecoder("utf-8", { fatal: true }).decode(await f.arrayBuffer());
      } catch {
        throw new Error("Файл не в UTF-8. Сохраните его в UTF-8 и повторите импорт.");
      }
      if (token !== readToken || !dialog.open) return;
      if (!value.trim() || value.includes("\0")) throw new Error("Файл пуст или не содержит текст.");
      const error2 = importLimitError(value);
      if (error2) throw new Error(error2);
      text.value = value;
      inputChanged(f.name);
      detect();
    } catch (e) {
      if (token === readToken && dialog.open) {
        reading = false;
        notice = e.message;
        detect();
      }
    }
  }
  text.addEventListener("paste", (e) => {
    const pasted = e.clipboardData?.getData("text/plain");
    if (!pasted) return;
    const error2 = importLimitError(text.value.slice(0, text.selectionStart) + pasted + text.value.slice(text.selectionEnd));
    if (error2) {
      e.preventDefault();
      status(error2);
    }
  });
  text.addEventListener("input", () => inputChanged());
  type.addEventListener("change", () => {
    hint = type.value;
    notice = "";
    detect();
  });
  file.addEventListener("change", () => {
    const f = file.files[0];
    file.value = "";
    loadFile(f);
  });
  const drop = $(".im-drop");
  drop.addEventListener("dragover", (e) => {
    e.preventDefault();
    drop.classList.add("im-over");
  });
  drop.addEventListener("dragleave", () => drop.classList.remove("im-over"));
  drop.addEventListener("drop", (e) => {
    e.preventDefault();
    drop.classList.remove("im-over");
    loadFile(e.dataTransfer?.files?.[0]);
  });
  out.addEventListener("input", (e) => {
    if (e.target.id === "im-correction") {
      const u = review.bad[problem];
      if (u) editTexts.set(u.start, e.target.value);
    }
  });
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    close();
  });
  dialog.addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-imp]");
    if (!b || busy) return;
    const action3 = b.dataset.imp, unit = Number(b.dataset.unit);
    if (action3 === "close" || action3 === "done") {
      close();
      return;
    }
    if (action3 === "file") {
      file.click();
      return;
    }
    if (action3 === "clear") {
      text.value = "";
      inputChanged();
      detect();
      text.focus();
      return;
    }
    if (action3 === "example") {
      if (draftText.trim() && !example && !await confirmAction({ title: "Заменить текущие данные учебным примером?", description: "Введённый черновик будет заменён. Уже сохранённые записи не изменятся.", confirmLabel: "Заменить черновик", destructive: true })) return;
      hint = b.dataset.example === "finance" || b.dataset.example === "matches" ? "finance" : "session";
      text.value = examples[b.dataset.example];
      inputChanged("", true);
      detect();
      return;
    }
    if (action3 === "discard") {
      discardConfirm = true;
      draftBanner();
      return;
    }
    if (action3 === "keep") {
      discardConfirm = false;
      draftBanner();
      return;
    }
    if (action3 === "discard-now" || action3 === "again") {
      reset();
      paint();
      return;
    }
    if (action3 === "check") {
      clearTimeout(detectTimer);
      if (!source2) detect();
      if (!source2.kind || source2.kind === "mixed") {
        detect();
        return;
      }
      step = 2;
      problem = 0;
      pages = {};
      notice = "";
      paint();
      out.querySelector("h3")?.setAttribute("tabindex", "-1");
      out.querySelector("h3")?.focus();
      return;
    }
    if (action3 === "back") {
      step = 1;
      notice = "";
      paint();
      text.focus();
      return;
    }
    if (action3 === "page") {
      pages[b.dataset.list] = Number(b.dataset.pageNo);
      paint();
      return;
    }
    if (action3 === "problem-prev" || action3 === "problem-next") {
      problem += action3 === "problem-prev" ? -1 : 1;
      notice = "";
      paint();
      return;
    }
    if (action3 === "skip") {
      const u = review.bad[problem];
      if (u) omitted.add(u.start);
      notice = "";
      paint();
      return;
    }
    if (action3 === "restore") {
      omitted.delete(unit);
      notice = "";
      paint();
      return;
    }
    if (action3 === "separate") {
      if (included.has(unit)) included.delete(unit);
      else included.add(unit);
      notice = "";
      paint();
      return;
    }
    if (action3 === "fix") {
      const u = review.bad[problem];
      if (!u) return;
      const fix = repairImportUnit(source2, u, $("#im-correction").value, omitted, included);
      if (fix.error) {
        notice = fix.error;
        paint();
        return;
      }
      draftText = fix.text;
      source2 = fix.source;
      omitted = fix.omitted;
      included = fix.included;
      editTexts.clear();
      notice = "";
      paint();
      return;
    }
    if (action3 === "apply") {
      if (!review.canApply || example) return;
      const args = { source: source2, omitted: new Set(omitted), included: new Set(included), expectedRevision: revision, fingerprint };
      busy = true;
      notice = "";
      paint();
      let response;
      try {
        response = await commitGraphiteImport(args);
      } catch (err) {
        response = { error: err.message || "Не удалось завершить импорт." };
      }
      busy = false;
      if (response.error) {
        notice = response.error;
        emitDataChanged();
        paint();
        return;
      }
      result = response;
      step = 3;
      hasDraft = false;
      undoConfirm = false;
      notice = "";
      emitDataChanged();
      paint();
      dialog.querySelector(".im-result h3")?.setAttribute("tabindex", "-1");
      dialog.querySelector(".im-result h3")?.focus();
      return;
    }
    if (action3 === "undo") {
      undoConfirm = true;
      notice = "";
      paint();
      return;
    }
    if (action3 === "cancel-undo") {
      undoConfirm = false;
      notice = "";
      paint();
      return;
    }
    if (action3 === "revert") {
      busy = true;
      paint();
      let response;
      try {
        response = await undoGraphiteImport(result);
      } catch (err) {
        response = { error: err.message || "Отмена не выполнена." };
      }
      busy = false;
      if (response.error) {
        notice = response.error;
      } else {
        result = response;
        notice = "";
        undoConfirm = false;
      }
      emitDataChanged();
      paint();
      return;
    }
    if (action3 === "show") {
      const batch = result;
      close();
      onShow(batch);
      return;
    }
    if (action3 === "history") {
      const batch = result;
      close();
      if (onHistory) onHistory(batch);
      else navigate("history", false, true);
      return;
    }
  });
  return { open: open2 };
}

// views/graphite.js?v=26
var paths3 = {
  dashboard: "M3 10 12 3l9 7v10H15v-7H9v7H3Z",
  analytics: "M3 20V5m0 15h18M6 15l5-6 4 3 6-8M16 4h5v5",
  accounts: "m3 7 9-5 9 5-9 5zM3 12l9 5 9-5M3 17l9 5 9-5",
  finance: "M20 8V5H5a2 2 0 0 0 0 4h16v11H5a2 2 0 0 1-2-2V7m18 6h-5v4h5",
  sessions: "M8 5h13M8 12h13M8 19h13M3 5h.2M3 12h.2M3 19h.2",
  history: "M3 12a9 9 0 1 1 2.4 6M3 5v7h6m3-5v6l4 2",
  settings: "M10 3h4l.6 2.5 2 .9 2.3-1.1 2 3.5-2 1.8v2.8l2 1.8-2 3.5-2.3-1.1-2 .9L14 21h-4l-.6-2.5-2-.9-2.3 1.1-2-3.5 2-1.8v-2.8l-2-1.8 2-3.5 2.3 1.1 2-.9ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  help: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 2.8q-1 .4-1 2.2m0 3h.01",
  support: "M12 21 4 13C-2 6 6 0 12 6c6-6 14 0 8 7Z",
  panel: "M3 4h18v16H3Zm7 0v16",
  plus: "M12 4v16M4 12h16",
  close: "M6 6l12 12M6 18 18 6",
  more: "M5 12h.1m6.9 0h.1m6.9 0h.1",
  next: "m9 6 6 6-6 6",
  diagnostics: "M2 12h5l3-9 4 18 3-9h5",
  backups: "M4 4h16v5H4zm1 5v11h14V9M10 13h4"
};
var icon7 = (name) => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (name === "more" ? 4 : 1.75) + '" stroke-linecap="round" stroke-linejoin="round"><path d="' + paths3[name] + '"/></svg>';
var names2 = {
  dashboard: "Главная",
  analytics: "Аналитика",
  accounts: "Аккаунты",
  finance: "Финансы",
  sessions: "Сессии",
  history: "История",
  settings: "Настройки",
  diagnostics: "Диагностика",
  backups: "Резервные копии"
};
var info = { help: "Помощь", support: "Поддержать автора", feedback: "Обратная связь", terms: "Условия использования", privacy: "Конфиденциальность" };
var primary = ["dashboard", "analytics", "accounts", "finance"];
var secondary = ["sessions", "history"];
var pageButton = (id) => '<button type="button" data-page="' + id + '" aria-label="' + names2[id] + '" title="' + names2[id] + '">' + icon7(id) + "<span>" + names2[id] + "</span></button>";
var action2 = (id, label, glyph2 = id) => '<button type="button" data-g-action="' + id + '" aria-label="' + label + '" title="' + label + '">' + (glyph2 ? icon7(glyph2) : "") + "<span>" + label + "</span></button>";
var byId2 = (id) => document.getElementById(id);
var read = (key2) => {
  try {
    return localStorage.getItem("rl-graphite-" + key2);
  } catch {
    return null;
  }
};
var save = (key2, value) => {
  try {
    localStorage.setItem("rl-graphite-" + key2, value);
  } catch {
  }
};
function mountGraphite({ navigate, refresh, sessions, finance, refreshAccounts, preferences: preferences2, onboarding: onboarding2, chooseTheme, onRestored, chooseFile, metrica: metrica2 }) {
  const root = document.documentElement;
  const shell = document.querySelector(".app-shell");
  const main = byId2("mainContent");
  const period = byId2("globalPeriod");
  const periodBar = document.querySelector(".g-period");
  periodBar.addEventListener("click", (event) => {
    const button2 = event.target.closest("[data-range]");
    if (!button2) return;
    period.value = button2.dataset.range;
    period.dispatchEvent(new Event("change", { bubbles: true }));
  });
  function syncPeriod() {
    for (const button2 of periodBar.querySelectorAll("[data-range]")) {
      button2.setAttribute("aria-pressed", String(period.value === button2.dataset.range));
    }
    const p = core_default.getPeriodRange(period.value);
    const range = p.start ? p : availableRange(sessions(), current === "analytics" ? [] : finance());
    const last = range ? new Date(range.end.getTime() - 1) : null;
    const date3 = (d) => d.toLocaleDateString("ru-RU", { day: "numeric", month: "short", ...period.value === "year" || range.start.getFullYear() !== last.getFullYear() ? { year: "2-digit" } : {} });
    const label = !range ? "За всё время" : core_default.dayKey(range.start) === core_default.dayKey(last) ? date3(range.start) : date3(range.start) + " – " + date3(last);
    periodBar.querySelector(".g-range span").textContent = label;
    period.title = "Выбрать период · " + label;
  }
  const history = mountGraphiteHistory(byId2("history"));
  const backups = byId2("backups");
  const settings = byId2("settings");
  const settingsView = mountGraphiteSettings(settings, { preferences: preferences2, metrica: metrica2, chooseTheme, choosePeriod: (value) => {
    preferences2.setPeriod(value);
    period.value = preferences2.period;
    period.dispatchEvent(new Event("change", { bubbles: true }));
  } });
  const analytics = byId2("analytics");
  const analysis = mountGraphiteAnalytics(analytics, { sessions, period: () => period.value });
  document.addEventListener("graphite-account-analytics", (event) => {
    analysis.scopeAccount(event.detail.account);
    navigate("analytics", false, true);
  });
  mountGraphiteHome(periodBar);
  const setup = mountOnboarding(byId2("dashboard"), onboarding2, () => ({ sessions: sessions(), finance: finance() }));
  const backupView = mountGraphiteBackups(backups, { onRestored, chooseFile, onStatus: settingsView.backupStatus });
  const finances = mountGraphiteFinance(byId2("finance"), { period: () => period.value, setPeriod: (value) => {
    period.value = value;
    period.dispatchEvent(new Event("change", { bubbles: true }));
  }, navigate, refreshAccounts, requestImport: () => openImport("finance") });
  const journal = mountGraphiteSessions(byId2("sessions"), { requestImport: () => openImport("session") });
  const importer = mountGraphiteImport({ navigate, onHistory: (batch) => {
    navigate("history", false, true);
    history.show(batch?.historyId);
  }, onShow: (batch) => {
    if (batch.kind === "session") {
      navigate("sessions", false, true);
      journal.showImported(batch.rows);
    } else {
      navigate("finance", false, true);
      finances.showLedger();
    }
  } });
  for (const id of ["diagnostics", "backups"]) byId2(id).insertAdjacentHTML("afterbegin", '<button class="g-back" data-open-page="settings">← Настройки</button>');
  document.querySelector(".g-footer small").textContent = "© " + (/* @__PURE__ */ new Date()).getFullYear() + " RentLedger";
  const dialog = document.createElement("dialog");
  dialog.className = "g-dialog";
  dialog.setAttribute("aria-labelledby", "g-dialog-title");
  document.body.append(dialog);
  const mobile = matchMedia("(max-width: 650px)");
  const compact2 = matchMedia("(max-width: 820px)");
  const panel = document.querySelector('[data-g-action="panel"]');
  function fold2(value) {
    shell.classList.toggle("g-fold", value);
    const label = value ? "Развернуть меню" : "Свернуть меню";
    panel.title = label;
    panel.setAttribute("aria-label", label);
    panel.setAttribute("aria-expanded", String(!value));
  }
  const syncFold = () => fold2(compact2.matches || read("folded") === "true");
  panel.addEventListener("click", () => {
    const collapsed = !shell.classList.contains("g-fold");
    fold2(collapsed);
    if (!compact2.matches) save("folded", String(collapsed));
  });
  compact2.addEventListener("change", syncFold);
  mobile.addEventListener("change", () => {
    if (dialog.open && !dialog.classList.contains("g-help")) dialog.close();
    syncFold();
  });
  syncFold();
  let current = "dashboard";
  const refreshAnalysis = () => analysis.refresh();
  const more = document.querySelector('[data-g-action="more"]');
  more.setAttribute("aria-haspopup", "dialog");
  function selectPage(id) {
    if (current === "finance" && id !== "finance") finances.leave();
    if (current === "sessions" && id !== "sessions") journal.leave();
    if (current === "history" && id !== "history") history.leave();
    if (current === "backups" && id !== "backups") backupView.leave();
    current = id;
    byId2("g-title").textContent = names2[id];
    byId2("g-title").toggleAttribute("data-home", id === "dashboard");
    if (id === "dashboard") byId2("dashboard").querySelector(".gh-period-slot").append(periodBar);
    else if (id === "analytics") analytics.querySelector(".ga-period-slot").append(periodBar);
    else if (id === "finance") finances.slot.append(periodBar);
    else main.before(periodBar);
    syncPeriod();
    periodBar.hidden = !["dashboard", "accounts", "analytics", "finance"].includes(id);
    const selected = !primary.includes(id);
    more.classList.toggle("active", selected);
    if (selected) more.setAttribute("aria-current", "page");
    else more.removeAttribute("aria-current");
    if (id === "analytics") refreshAnalysis();
    if (id === "backups" || id === "dashboard") backupView.refresh(id === "backups");
    if (id === "finance") finances.refresh();
    if (id === "history") history.open();
    if (id === "settings") {
      settingsView.refresh();
      backupView.refresh(false);
    }
  }
  const contents = {
    help: helpMarkup(),
    guide: helpMarkup(),
    terms: termsMarkup,
    privacy: privacyMarkup,
    consent: consentMarkup,
    more: '<div class="g-list">' + secondary.concat(["settings", "backups"]).map(pageButton).join("") + ('<a class="g-link" data-support-link href="https://yoomoney.ru/fundraise/1ME8QDJ4L19.261227" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" aria-label="Поддержать автора">' + icon7("support") + "<span>" + info.support + "</span></a>") + "</div>",
    import: ""
  };
  const labels2 = { ...info, privacy: "Политика конфиденциальности", consent: "Согласие на аналитику", more: "Ещё", import: "Импорт", guide: "Помощь" };
  function openImport(kind = "") {
    if (dialog.open) dialog.close();
    importer.open(kind);
  }
  function openPanel(id) {
    const content = contents[id];
    const isHelp = id === "help" || id === "guide";
    dialog.classList.toggle("g-help", isHelp);
    dialog.classList.toggle("g-legal", id === "privacy" || id === "consent" || id === "terms");
    dialog.innerHTML = '<div class="g-dialog-head"><h2 id="g-dialog-title">' + labels2[id] + "</h2>" + action2("close", "Закрыть", "close") + "</div>" + content;
    if (isHelp) bindHelp(dialog.querySelector(".hp-home"));
    dialog.scrollTop = 0;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector("button").focus();
  }
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) {
      const r = dialog.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
    }
  });
  document.addEventListener("click", (event) => {
    const button2 = event.target.closest("button");
    if (!button2) return;
    const { gAction: key2, importTo, page: page2 } = button2.dataset;
    if (dialog.contains(button2) && (importTo || page2)) {
      dialog.close();
      navigate(importTo || page2, !!importTo, true);
      return;
    }
    if (!key2) return;
    if (key2 === "close") dialog.close();
    else if (key2 === "import") openImport();
    else if (Object.hasOwn(contents, key2)) openPanel(key2);
  });
  return { names: names2, selectPage, openImport, backupView, syncSettings: settingsView.refresh, refresh: () => {
    setup.refresh();
    history.refresh();
    settingsView.refresh();
    if (current === "backups" || current === "dashboard" || current === "settings") backupView.refresh(current === "backups");
    syncPeriod();
    if (current === "analytics") refreshAnalysis();
    if (current === "finance") finances.refresh();
  } };
}

// app.js
installInteractionPolicy();
setStorageProblemHandler((message) => showToast(message, void 0, void 0, "error"));
setStorageConflictHandler(() => {
  showToast("Данные изменены в другой вкладке. Обновляем страницу.");
  scheduleStorageRefresh();
});
var storageWarnings = await withStorageLock(() => loadState());
var preferenceStorage;
try {
  preferenceStorage = localStorage;
} catch {
}
var preferences = createPreferences(preferenceStorage);
var metrica = createMetrica(preferenceStorage);
var pageKey = "rl-graphite-active-page";
var onboarding = createOnboarding(preferenceStorage, !!(state.sessions.length || state.finance.length || state.importLog.length || Object.keys(state.accountCosts).length || state.revision !== "0" || getLastBackupStamp() || storageWarnings.length));
var graphite = mountGraphite({
  navigate: navigateTo,
  refresh: renderAll,
  preferences,
  metrica,
  onboarding,
  chooseTheme: (theme) => applyTheme(theme, true),
  sessions: () => state.sessions,
  finance: () => state.finance,
  onRestored: refreshAfterRestore,
  chooseFile: () => document.getElementById("importBackupFile").click(),
  refreshAccounts: (name) => {
    if (expandAccount(name, "costs")) renderAccounts();
  }
});
var navButtons = document.querySelectorAll("[data-page]");
var sections = document.querySelectorAll("main .section");
var pageTitles = graphite.names;
var reduceMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
var systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
function applyTheme(theme, persist = false) {
  if (persist) preferences.setTheme(theme);
  const light = resolveTheme(preferences.theme, systemTheme.matches) === "light";
  document.documentElement.dataset.theme = light ? "light" : "dark";
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", light ? "#f3f4f6" : "#101112");
  const statusMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (statusMeta) statusMeta.setAttribute("content", light ? "default" : "black-translucent");
  graphite.syncSettings();
}
applyTheme(preferences.theme);
mountConsentBanner(document, metrica);
systemTheme.addEventListener("change", () => {
  if (preferences.theme === "system") applyTheme("system");
});
function navigateTo(page2, focusImport, focusHeading = false) {
  if (focusImport && ["sessions", "finance"].includes(page2)) {
    graphite.openImport(page2 === "sessions" ? "session" : "finance");
    return;
  }
  const target = document.getElementById(page2);
  if (!Object.hasOwn(pageTitles, page2) || !target) return;
  const previousPage = document.querySelector("main .section.active")?.id;
  if (previousPage && previousPage !== page2) {
    clearExpandedAccounts();
    if (previousPage === "accounts" || page2 === "accounts") renderAccounts();
  }
  navButtons.forEach((button2) => {
    const active = button2.dataset.page === page2;
    button2.classList.toggle("active", active);
    if (active) button2.setAttribute("aria-current", "page");
    else button2.removeAttribute("aria-current");
  });
  sections.forEach((section2) => section2.classList.toggle("active", section2.id === page2));
  document.title = page2 === "dashboard" ? "RentLedger — учёт сессий и финансов RentalGames" : (pageTitles[page2] || "Обзор") + " — RentLedger";
  try {
    localStorage.setItem(pageKey, page2);
  } catch (e) {
  }
  const periodControl = document.getElementById("globalPeriod");
  if (periodControl) periodControl.hidden = !["dashboard", "accounts", "analytics", "finance"].includes(page2);
  graphite.selectPage(page2);
  metrica.visit(page2);
  window.scrollTo({ top: 0, behavior: reduceMotion() ? "auto" : "smooth" });
  if (focusHeading) {
    const heading = document.getElementById("g-title");
    if (heading) {
      heading.setAttribute("tabindex", "-1");
      heading.focus({ preventScroll: true });
    }
  }
}
navButtons.forEach((button2) => button2.addEventListener("click", () => navigateTo(button2.dataset.page, false, true)));
function showSessionsForAccount(account) {
  scopeSessionsToAccount(account);
  renderSessions();
  navigateTo("sessions", false, true);
}
function showAccountFromSessions(account) {
  navigateTo("accounts", false, true);
  const canonical2 = expandAccount(account);
  if (canonical2) renderAccounts();
  const card2 = canonical2 && [...document.querySelectorAll("[data-account-card]")].find((el) => el.dataset.accountCard === canonical2);
  if (card2) {
    card2.setAttribute("tabindex", "-1");
    card2.focus({ preventScroll: true });
    card2.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "center" });
  }
}
document.addEventListener("click", (event) => {
  const sessionsButton = event.target.closest?.("[data-account-sessions]");
  if (sessionsButton) {
    showSessionsForAccount(sessionsButton.dataset.accountSessions);
    return;
  }
  const accountButton = event.target.closest?.("[data-account-link]");
  if (accountButton) showAccountFromSessions(accountButton.dataset.accountLink);
});
document.addEventListener("click", (event) => {
  const link = event.target.closest?.("[data-open-page]");
  if (link) {
    event.preventDefault();
    navigateTo(link.dataset.openPage, link.dataset.focusImport === "true", !!link.closest(".gh-home,.prefs,.g-back"));
  }
});
var initialPage = "dashboard";
document.getElementById("globalPeriod").value = preferences.period;
try {
  const saved = localStorage.getItem(pageKey) || localStorage.getItem("rg-analytics-active-page");
  if (saved && Object.hasOwn(pageTitles, saved)) initialPage = saved;
} catch {
}
navigateTo(initialPage, false, false);
async function readUtf8File(file) {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (error2) {
    throw new Error("Файл не в кодировке UTF-8. Сохраните его в UTF-8 и попробуйте снова.");
  }
}
document.getElementById("importBackupFile").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    checkBackupSize(file.size);
    let data;
    try {
      data = JSON.parse(await readUtf8File(file));
    } catch (error2) {
      throw new Error("Файл не является корректным JSON.");
    }
    graphite.backupView.preview(data, file.name);
  } catch (err) {
    graphite.backupView.fileError(err.message);
  } finally {
    e.target.value = "";
  }
});
function refreshAfterRestore() {
  clearExpandedAccounts();
  renderAll();
}
function renderAll() {
  renderDashboard();
  renderAccounts();
  renderSessions();
  renderDiagnostics();
  graphite.refresh();
}
document.addEventListener(DATA_CHANGED, renderAll);
var storageRefreshTimer;
window.addEventListener("storage", (event) => {
  if (!event || event.storageArea !== localStorage) return;
  if (event.key !== null && !ACCOUNT_STORAGE_KEYS.includes(event.key)) return;
  scheduleStorageRefresh();
});
function scheduleStorageRefresh() {
  clearTimeout(storageRefreshTimer);
  storageRefreshTimer = setTimeout(async () => {
    const warnings = await withStorageLock(() => loadState());
    renderAll();
    showToast(warnings.length ? warnings.join(" ") : "Данные обновлены из другой вкладки.");
  }, 80);
}
function downloadQuarantine(kind) {
  const entry = getQuarantineEntries()[kind];
  if (!entry) return;
  const blob = new Blob([JSON.stringify(entry, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url;
  a.download = "rg-analytics-quarantine-" + kind + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1e3);
  showToast("Карантин сохранён в файл.", void 0, void 0, "success");
}
document.getElementById("diagnosticsContent").addEventListener("click", (event) => {
  const button2 = event.target.closest("[data-quarantine-download]");
  if (button2) downloadQuarantine(button2.getAttribute("data-quarantine-download"));
});
var clearFinanceButton = document.getElementById("clearFinanceData");
var clearFinanceConfirm = document.getElementById("clearFinanceConfirm");
var clearFinanceYes = document.getElementById("clearFinanceYes");
var clearFinanceCancel = document.getElementById("clearFinanceCancel");
var clearFinanceCount = document.getElementById("clearFinanceCount");
var financeRevision = null;
var sessionsRevision = null;
var staleClear = "Данные изменились. Удаление отменено. Проверьте записи и подтвердите удаление заново.";
async function clearConfirmed(field, expectedRevision) {
  return withStorageLock(async () => {
    if (expectedRevision === null || state.revision !== expectedRevision || !await verifyRevision()) {
      showToast(staleClear, void 0, void 0, "warning");
      return false;
    }
    if (field === "sessions") {
      const issue = sessionMutationIssue(state.sessions, [], state.finance);
      if (issue) {
        showToast(issue, void 0, void 0, "warning");
        return false;
      }
    }
    return saveHistoryChange(field, [], { kind: "delete", expectedRevision });
  });
}
function hideClearFinanceConfirm() {
  financeRevision = null;
  if (clearFinanceConfirm.open) clearFinanceConfirm.close();
  clearFinanceConfirm.hidden = true;
  clearFinanceButton.hidden = false;
  clearFinanceYes.disabled = false;
  clearFinanceCancel.disabled = false;
  clearFinanceButton.setAttribute("aria-expanded", "false");
}
clearFinanceButton.addEventListener("click", () => {
  if (!state.finance.length) {
    showToast("Финансовых операций нет — удалять нечего", void 0, void 0, "warning");
    return;
  }
  financeRevision = state.revision;
  clearFinanceCount.textContent = state.finance.length.toLocaleString("ru-RU");
  clearFinanceButton.hidden = true;
  clearFinanceButton.setAttribute("aria-expanded", "true");
  clearFinanceConfirm.hidden = false;
  clearFinanceConfirm.showModal();
  clearFinanceCancel.focus();
});
clearFinanceCancel.addEventListener("click", () => {
  hideClearFinanceConfirm();
  clearFinanceButton.focus();
});
clearFinanceConfirm.addEventListener("cancel", (e) => {
  e.preventDefault();
  if (clearFinanceYes.disabled) return;
  hideClearFinanceConfirm();
  clearFinanceButton.focus();
});
clearFinanceYes.addEventListener("click", async () => {
  if (clearFinanceYes.disabled) return;
  clearFinanceYes.disabled = true;
  clearFinanceCancel.disabled = true;
  const saved = await clearConfirmed("finance", financeRevision);
  if (!saved) {
    emitDataChanged();
    hideClearFinanceConfirm();
    return;
  }
  hideClearFinanceConfirm();
  emitDataChanged();
  showToast("Финансовые данные удалены", "Отменить", async () => {
    const result = await applyHistoryAction(saved.id);
    emitDataChanged();
    showToast(result.error || "Финансовые данные восстановлены", void 0, void 0, result.error ? "warning" : "success");
  });
});
var clearSessionsButton = document.getElementById("clearSessions");
var clearSessionsConfirm = document.getElementById("clearSessionsConfirm");
var clearSessionsYes = document.getElementById("clearSessionsYes");
var clearSessionsCancel = document.getElementById("clearSessionsCancel");
function hideClearSessionsConfirm() {
  sessionsRevision = null;
  if (clearSessionsConfirm.open) clearSessionsConfirm.close();
  clearSessionsConfirm.hidden = true;
  clearSessionsButton.hidden = false;
  clearSessionsYes.disabled = false;
  clearSessionsCancel.disabled = false;
  clearSessionsButton.setAttribute("aria-expanded", "false");
}
clearSessionsButton.addEventListener("click", () => {
  if (!state.sessions.length) {
    showToast("Сессий нет — удалять нечего", void 0, void 0, "warning");
    return;
  }
  sessionsRevision = state.revision;
  clearSessionsButton.hidden = true;
  clearSessionsButton.setAttribute("aria-expanded", "true");
  clearSessionsConfirm.hidden = false;
  clearSessionsConfirm.showModal();
  clearSessionsCancel.focus();
});
clearSessionsCancel.addEventListener("click", () => {
  hideClearSessionsConfirm();
  clearSessionsButton.focus();
});
clearSessionsConfirm.addEventListener("cancel", (e) => {
  e.preventDefault();
  if (clearSessionsYes.disabled) return;
  hideClearSessionsConfirm();
  clearSessionsButton.focus();
});
clearSessionsYes.addEventListener("click", async () => {
  if (clearSessionsYes.disabled) return;
  clearSessionsYes.disabled = true;
  clearSessionsCancel.disabled = true;
  const saved = await clearConfirmed("sessions", sessionsRevision);
  if (!saved) {
    emitDataChanged();
    hideClearSessionsConfirm();
    return;
  }
  hideClearSessionsConfirm();
  emitDataChanged();
  showToast("Все сессии удалены", "Отменить", async () => {
    const result = await applyHistoryAction(saved.id);
    emitDataChanged();
    showToast(result.error || "Сессии восстановлены", void 0, void 0, result.error ? "warning" : "success");
  });
});
document.getElementById("globalPeriod").addEventListener("change", renderAll);
renderAll();
if (storageWarnings.length) setTimeout(() => showToast("Локальные данные: " + storageWarnings.join("; "), void 0, void 0, "warning"), 300);
