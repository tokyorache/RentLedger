// Производные данные и агрегации. Никакого DOM и записи состояния.
import core from './core.js?v=12';

const { RUB_PER_MINUTE, accountKey, gameKey, normalizeAccount, financeKey, timestampKey, accountTopupUsd } = core;
const TRANSFER_FEE = 0.10;

export function groupBy(list, keyFn) {
  const map = new Map();
  list.forEach(item => { const key = keyFn(item); if (!map.has(key)) map.set(key, []); map.get(key).push(item); });
  return map;
}

export function displayMap(list, keyFn, displayFn) {
  const map = new Map();
  for (const item of list) {
    const key = keyFn(item);
    if (key && !map.has(key)) map.set(key, displayFn(item));
  }
  return map;
}

export function buildAccountStats(sessions) {
  const accounts = groupBy(sessions, x => accountKey(x.account));
  const accountDisplay = displayMap(sessions, x => accountKey(x.account), x => normalizeAccount(x.account));
  return [...accounts].map(([key, rows]) => {
    const minutes = rows.reduce((s, x) => s + Number(x.duration || 0), 0);
    const games = new Set(rows.map(x => gameKey(x.game))).size;
    return [accountDisplay.get(key) || normalizeAccount(rows[0]?.account || key), {
      count: rows.length, minutes, income: minutes * RUB_PER_MINUTE, games
    }];
  }).sort((a, b) => b[1].minutes - a[1].minutes);
}

export function countFinanceDuplicates(finance) {
  const counts = groupBy(finance, financeKey);
  return [...counts.values()].reduce((n, rows) => n + Math.max(0, rows.length - 1), 0);
}


/**
 * Optional actual payback for one account, based on all-time sessions.
 * accountCost wins for account-level payback; otherwise the sum of entered game costs is used.
 */
export function buildAccountPayback(allGames, costData = {}) {
  const games = (allGames || []).map(game => {
    const key = game.key || gameKey(game.name);
    const costNumber = Number(core.ownValue(costData?.games,key));
    const cost = Number.isFinite(costNumber) && costNumber > 0 ? costNumber : null;
    const income = Number(game.income) || 0;
    return {
      ...game, key, cost, income,
      percent: cost === null ? null : income / cost * 100,
      remaining: cost === null ? null : Math.max(cost - income, 0)
    };
  });
  const gameCostTotal = games.reduce((sum, game) => sum + (game.cost ?? 0), 0);
  const covered = games.filter(game => game.cost !== null).length;
  const rawAccountCost = costData?.accountCost;
  const accountCostNumber = rawAccountCost === null || rawAccountCost === undefined || rawAccountCost === '' ? NaN : Number(rawAccountCost);
  const accountCost = Number.isFinite(accountCostNumber) && accountCostNumber >= 0 ? accountCostNumber : null;
  const costSource = accountCost !== null ? 'account' : (gameCostTotal > 0 ? 'games' : null);
  const counted = costSource === 'account' ? games : games.filter(game => game.cost !== null);
  const earned = counted.reduce((sum, game) => sum + game.income, 0);
  const allEarned = games.reduce((sum, game) => sum + game.income, 0);
  const cost = costSource === 'account' ? accountCost : (costSource === 'games' ? gameCostTotal : null);
  const percent = cost === null || cost === 0 ? null : earned / cost * 100;
  return {
    games, accountCost, gameCostTotal, cost, costSource, earned, allEarned, percent,
    remaining: cost === null ? null : Math.max(cost - earned, 0),
    covered, total: games.length,
    partial: costSource === 'games' && covered < games.length,
    fully: cost !== null && earned >= cost
  };
}


/** USD paid out to a Steam balance. Both wording variants are withdrawals, not top-ups. */
export function steamWithdrawalUsd(row) {
  const description = String(row?.description || '');
  const fromDescription = accountTopupUsd(description);
  if (fromDescription) return fromDescription;
  if (!/пополнение\s+(?:баланса\s+)?steam/i.test(description)) return null;
  const amounts = [...description.matchAll(/(?:\$\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*\$)/g)]
    .map(match => Number(String(match[1] || match[2]).replace(',', '.'))).filter(Number.isFinite);
  if (amounts.length) return amounts.reduce((sum, amount) => sum + amount, 0);
  if (/\$|usd/i.test(String(row?.amountRaw || ''))) {
    const amount = Number(row?.amount);
    if (Number.isFinite(amount) && amount > 0) return amount;
  }
  return null;
}

function amountCurrency(raw) {
  const text = String(raw ?? '').replace(/\s/g, '').toLowerCase();
  if (!text || text === '-') return null;
  if (text.includes('$') || text.includes('usd') || text.includes('долл')) return 'USD';
  if (text.includes('₽') || text.includes('руб') || text.includes('rub')) return 'RUB';
  return '';
}

/**
 * One row is one financial operation. A Steam phrase takes precedence over the
 * generic payout wording; a card payout with a dollar amount is ambiguous and
 * must not silently become 10 ₽.
 */
// The three RG balance fields are minutes. A payout amount has its own currency.
// Keep the original row intact, including in old JSON and IndexedDB ledgers.
export function financeIssue(row) {
  if(!row)return '';
  const d=String(row.description||'').trim(), raw=String(row.amountRaw||'');
  const q=numeric(row.quantity),a=numeric(row.amount),b=numeric(row.balanceBefore),z=numeric(row.balanceAfter);
  const delta=b===null||z===null?null:z-b;
  const transfer=/^перенос\s+времени\.?$/i.test(d),refund=/^(возврат|возвращение)\s+комиссии\.?$/i.test(d);
  const fee=/^(удержание|списание)\s+комиссии\.?$/i.test(d),steam=/пополнение\s+(?:аккаунта|(?:баланса\s+)?steam)/i.test(d);
  const card=/заявка\s+обработана/i.test(d)&&!steam;
  const usd=amountCurrency(raw)==='USD';
  if((fee||refund||transfer||d===SNAPSHOT)&&a!==null)
    return 'Сверьте единицы. В этой операции укажите количество минут без денежной суммы.';
  if(steam&&a!==null&&!usd&&!steamWithdrawalUsd({...row,amountRaw:''}))
    return 'Укажите сумму пополнения Steam в долларах.';
  if([row.balanceBeforeRaw,row.quantityRaw,row.balanceAfterRaw].some(v=>/₽|руб|rub|\$|usd|долл/i.test(v||''))||
     /мин|min/i.test(raw)||usd&&(!steam||/₽|руб|rub/i.test(raw)))
    return 'Проверьте единицы. В балансах и количестве нужны минуты, для выплаты на карту — рубли, для Steam — доллары.';
  if((card&&(a===null||a<=0))||(steam&&(!steamWithdrawalUsd(row)||a!==null&&a<=0))||
     (transfer||refund)&&(q!==null&&q<=0||delta!==null&&delta<0)||
     (steam||fee||card)&&delta>0||isManual(row)&&q<0||d===SNAPSHOT&&q<0)
    return 'Сверьте знак, сумму и направление операции с отчётом RG.';
  return '';
}

export function classifyFinanceOperation(row) {
  if(financeIssue(row))return {kind:'ambiguous',amount:null};
  const amount = Number(row?.amount);
  const usd = steamWithdrawalUsd(row);
  if (usd !== null && usd > 0) return { kind: 'steam', amount: usd };
  const description = String(row?.description || '').replace(/\s+/g, ' ').trim();
  if (/^заявка\s+обработана\.?$/i.test(description) && Number.isFinite(amount) && amount > 0) {
    if (amountCurrency(row?.amountRaw) === 'USD') return { kind: 'ambiguous', amount: null };
    return { kind: 'card', amount: toKopecks(amount) / 100 };
  }
  if (/заявка\s+обработана/i.test(description) || /пополнение\s+(?:аккаунта|(?:баланса\s+)?steam)/i.test(description)) {
    return { kind: 'ambiguous', amount: null };
  }
  return { kind: 'other', amount: null };
}

// Сдвигаем десятичную точку до округления: 1.005 * 100 в IEEE 754 меньше 100.5.
// Для неотрицательных выплат ровно половина копейки округляется вверх.
function toKopecks(rub) {
  const [digits, exponent = '0'] = String(rub).split('e');
  return Math.round(Number(digits + 'e' + (Number(exponent) + 2)));
}

// Удержание округляется отдельно по каждой заявке. В исходных строках RG
// остаётся сумма до комиссии, возврат 10% к ней повторно не применяется.
export function cardPayout(grossRub) {
  if (!Number.isFinite(grossRub) || grossRub < 0) return null;
  const grossKop = toKopecks(grossRub);
  const feeKop = Math.round(grossKop * 3 / 100);
  return { feeKop, netKop: grossKop - feeKop };
}

export const MANUAL_PREFIX='gf-manual-';
export const SNAPSHOT='Снимок минут (сверка).';
const numeric=v=>v!=null&&String(v).trim()!==''&&Number.isFinite(Number(v))?Number(v):null;
export const minuteQty=r=>numeric(r.quantity)===null||financeIssue(r)?null:Math.abs(Number(r.quantity));
export const isManual=r=>String(r.id||'').startsWith(MANUAL_PREFIX);
export function financeKind(row){
  if(row.description===SNAPSHOT)return financeIssue(row)?'ambiguous':'snapshot';
  const op=classifyFinanceOperation(row);
  if(op.kind!=='other')return op.kind;
  const d=String(row.description||'').trim();
  if(/^перенос\s+времени\.?$/i.test(d))return 'transfer';
  if(/^(?:возврат|возвращение)\s+комиссии\.?$/i.test(d))return 'refund';
  if(/^(?:удержание|списание)\s+комиссии\.?$/i.test(d))return 'fee';
  return 'other';
}

// Accrued owner minutes and main-account minutes are two separate wallets.
// A real balanceAfter is never inferred from an amount or overwritten by a
// processed payout (RG can already have debited it at the request stage).
export function buildFinanceLedger(sessions,finance){
  const events=[];
  for(const s of sessions){const date=timestampKey(s.startedAt),value=numeric(s.duration);if(date&&value>0)events.push({date,kind:'earned',value});}
  for(const row of finance){const date=timestampKey(row.timestamp);if(date)events.push({date,kind:financeKind(row),row});}
  // Compare fixed-width report labels. Local Date can skip or reorder them at DST.
  // At equal times accrue sessions first, then keep the original journal order.
  events.sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:Number(!!a.row)-Number(!!b.row));
  let minutes=sessions.length||finance.some(r=>isManual(r)&&!financeIssue(r)&&financeKind(r)!=='snapshot')?0:null;
  const firstOp=events.find(e=>e.row&&e.kind!=='snapshot'&&!financeIssue(e.row));
  let main=firstOp&&!isManual(firstOp.row)?null:(minutes===null?null:0),actualAt=null,actualMinutes=null,snapshot=null,mainAt=null,mainCalculated=false;
  const rows=[],daily=new Map(),issues=[],invalid=[];
  const note=(event,text,manual=false)=>{issues.push({id:event.row?.id,message:text});(event.warnings??=[]).push(text);if(manual)invalid.push({id:event.row.id,message:text});};
  const settle=(e,value)=>{if(minutes===null||minutes+value<-1e-7){note(e,'Недостаточно подтверждённых накопленных минут.',isManual(e.row||{}));return false;}minutes=Math.max(0,minutes+value);return true;};
  const unknownMain=()=>{main=null;mainAt=null;mainCalculated=false;};
  let earnedDay=null;
  const flushEarned=()=>{if(earnedDay){rows.push(earnedDay);earnedDay=null;}};
  for(const e of events){
    const day=e.date.slice(0,10);
    if(e.kind==='earned'){
      if(minutes!==null)minutes+=e.value;
      // Coalesce consecutive accruals on a date; never move them across operations.
      if(earnedDay?.day!==day)flushEarned();
      if(!earnedDay)earnedDay={kind:'earned',date:e.date,day,quantity:0,count:0,minutes,main};
      earnedDay.date=e.date;earnedDay.quantity+=e.value;earnedDay.count++;earnedDay.minutes=minutes;earnedDay.main=main;
      daily.set(day,{date:e.date,value:minutes});continue;
    }
    flushEarned();
    const r=e.row,manual=isManual(r),q=minuteQty(r),before=numeric(r.balanceBefore),after=numeric(r.balanceAfter);
    const issue=financeIssue(r);
    if(issue){
      note(e,'Требуется сверка. '+issue);
      rows.push({...e,manual,quantity:null,amount:null,beforeMinutes:minutes,beforeMain:main,minutes,main,invalid:false});
      continue;
    }
    if(e.kind==='snapshot'){
      if(q!==null)snapshot={value:q,date:e.date,expected:minutes,id:r.id};
      continue;
    }
    const op=classifyFinanceOperation(r),entry={...e,manual,quantity:q,amount:op.amount,beforeMinutes:minutes,beforeMain:main};
    if(manual){
      if(e.kind==='transfer'){
        if(minutes===null||minutes<1000)note(e,'Для перевода необходимо не менее 1 000 накопленных минут.',true);
        else if(q!==null&&Math.abs(q-minutes)>1e-7){
          note(e,'Количество минут в проведённом переводе отличается от начислений. Сверьте перевод с RG.',true);
          minutes=null;unknownMain();
        }
        else{entry.quantity=minutes;entry.feeMinutes=minutes*.1;entry.creditMinutes=minutes*.9;main=main===null?null:main+entry.creditMinutes;if(main!==null){mainAt=r.timestamp;mainCalculated=true;}minutes=0;}
      }else if(e.kind==='card'){
        // The user enters the gross processed amount with the transfer fee
        // refund already included. The wallet debit excludes that refund.
        const debit=op.amount*.9/RUB_PER_MINUTE;
        if(main===null||Math.round(main*RUB_PER_MINUTE/.9*100)<Math.round(op.amount*100))note(e,'На счёте RG недостаточно подтверждённых средств для выплаты.',true);
        else {main=Math.max(0,main-debit);mainAt=r.timestamp;mainCalculated=true;}
      }else if(e.kind==='steam'||e.kind==='fee'){
        if(q===null||q<=0)note(e,'Не указано количество списанных минут.',true);else settle(e,-q);
      }else if(e.kind==='refund'){
        if(q===null||q<=0)note(e,'Не указано количество возвращённых минут.',true);
        else if(minutes===null)note(e,'Накопленный остаток не известен.',true);else minutes+=q;
      }
    }else{
      if(e.kind==='transfer'){
        const credit=q??(before!==null&&after!==null&&after>=before?after-before:null);
        entry.creditMinutes=credit;entry.quantity=credit===null?null:credit/.9;entry.feeMinutes=credit===null?null:credit/.9-credit;
        if(minutes!==null&&credit!==null&&Math.abs(minutes*.9-credit)>.02)note(e,'Перенос не совпадает с начислениями из доступных сессий; использован отчёт RG.');
        minutes=0; // RG transfers all accumulated minutes.
        if(credit===null)note(e,'Сумма переноса неизвестна. Сверьте зачисление и остаток с отчётом RG.');
        if(after===null&&credit===null)unknownMain();
        if(after===null&&credit!==null){main=before!==null?before+credit:main===null?null:main+credit;if(main!==null){mainAt=r.timestamp;mainCalculated=true;}}
      }else if(['steam','fee','refund'].includes(e.kind)&&after===null){
        // Without balance columns RG does not identify which wallet was used.
        note(e,'Источник списания или возврата не подтверждён балансом RG.');
        minutes=null;unknownMain();
      }else if(e.kind==='ambiguous')note(e,'Не удалось однозначно определить валюту или вид выплаты.');
      if(after!==null){main=after;actualAt=r.timestamp;actualMinutes=after;mainAt=r.timestamp;mainCalculated=false;}
      // A completed payout without balanceAfter can follow a recorded debit.
      if(e.kind==='card'&&after===null)note(e,'В заявке нет нового остатка; последний баланс RG сохранён.');
    }
    if(e.kind==='card'&&op.amount!==null){const p=cardPayout(op.amount);entry.net=p.netKop/100;entry.feeRub=p.feeKop/100;}
    entry.minutes=minutes;entry.main=main;entry.warnings=e.warnings||[];entry.invalid=manual&&invalid.at(-1)?.id===r.id;
    rows.push(entry);daily.set(day,{date:e.date,value:minutes});
  }
  flushEarned();
  // Validate on full history first. A period may omit the funding operation.
  const disputed=new Set(invalid.map(x=>x.id));
  const confirmed=finance.filter(r=>!disputed.has(r.id));
  return {confirmed,minutes,main,mainRub:main===null?null:main*RUB_PER_MINUTE,mainGrossRub:main===null?null:main*RUB_PER_MINUTE/.9,
    actualAt,actualMinutes,mainAt,mainCalculated,snapshot,rows,daily:[...daily.values()],issues,invalid};
}

// При одинаковом времени последняя запись в исходном массиве имеет приоритет.
function latest(rows) {
  let result = null, last = '';
  for (const row of rows) {
    const time = timestampKey(row.timestamp) ?? '';
    if (time >= last) {
      last = time;
      result = row;
    }
  }
  return result;
}

// Всегда передаётся полный журнал, даже если на экране выбран короткий период.
export function buildBalance(finance) {
  const latestEvent = latest(finance.filter(row => !financeIssue(row)&&(numeric(row.balanceAfter)!==null ||
    (!isManual(row) && ['transfer','steam','fee','refund'].includes(financeKind(row))))));
  const last = numeric(latestEvent?.balanceAfter)!==null ? latestEvent : null;
  const balanceMinutes = last ? Number(last.balanceAfter) : null;
  const balanceRub = last ? balanceMinutes * RUB_PER_MINUTE / (1 - TRANSFER_FEE) : null;
  const payout = cardPayout(balanceRub);
  return {
    balanceMinutes, balanceRub,
    balanceAt: last?.timestamp || null,
    balanceFeeRub: payout ? payout.feeKop / 100 : null,
    balanceNetRub: payout ? payout.netKop / 100 : null,
  };
}

export function buildPayoutSummary(rows) {
  let withdrawnSteamUsd = 0, withdrawnCardCount = 0;
  let feeKop = 0, netKop = 0, ambiguousCount = 0;
  const withdrawals = [];
  for (const row of rows) {
    const op = classifyFinanceOperation(row);
    if (op.kind === 'card') {
      const payout = cardPayout(op.amount);
      withdrawnCardCount++;
      feeKop += payout.feeKop;
      netKop += payout.netKop;
    } else if (op.kind === 'steam') {
      withdrawnSteamUsd += op.amount;
    } else {
      if (op.kind === 'ambiguous') ambiguousCount++;
      continue;
    }
    withdrawals.push(row);
  }
  return {
    withdrawnRub: (feeKop + netKop) / 100, withdrawnCardCount, withdrawnSteamUsd, ambiguousCount,
    withdrawnFeeRub: feeKop / 100,
    withdrawnNetRub: netKop / 100,
    withdrawnCount: withdrawals.length,
    withdrawnSteamCount: withdrawals.length - withdrawnCardCount,
    lastWithdrawalAt: latest(withdrawals)?.timestamp || null,
  };
}

export function buildFinanceSummary(sessions = [], finance = []) {
  const sessionRows = Array.isArray(sessions) ? sessions : [];
  const financeRows = Array.isArray(finance) ? finance : [];
  const confirmed = financeRows.some(isManual) ? buildFinanceLedger(sessionRows,financeRows).confirmed : financeRows;
  const earnedMinutes = sessionRows.reduce((sum, row) => {
    const minutes = Number(row?.duration);
    return sum + (Number.isFinite(minutes) && minutes > 0 ? minutes : 0);
  }, 0);
  return {
    earnedMinutes,
    earnedRub: earnedMinutes * RUB_PER_MINUTE,
    sessionCount: sessionRows.length,
    ...buildPayoutSummary(confirmed),
    ...buildBalance(financeRows),
    operationsCount: financeRows.length,
  };
}
