// Общие расчёты для обычной главной и режима Graphite. DOM и хранилище сюда не входят.
import core from '../core.js?v=12';
import { groupBy, displayMap, buildFinanceLedger, buildPayoutSummary } from '../selectors.js?v=11';

import {graphiteBalance,inFinancePeriod} from './finance-model.js?v=4';

const { RUB_PER_MINUTE, normalizeAccount, accountKey, normalizeGame, gameKey,
  parseDateTime, getPeriodRange, isInPeriod, isInPreviousPeriod, dayKey, monthKey } = core;
const sumMinutes = rows => rows.reduce((sum,row)=>sum+Number(row.duration||0),0);
const midnight = d => new Date(d.getFullYear(),d.getMonth(),d.getDate());
// Разница гражданских дат: переход на летнее время не сокращает сутки при расчёте среднего.
const calendarDays = (start,end) => Math.round((Date.UTC(end.getFullYear(),end.getMonth(),end.getDate())-
  Date.UTC(start.getFullYear(),start.getMonth(),start.getDate()))/86400000);

export function availableRange(sessions,finance) {
  let first=null,last=null;
  function collect(value) {
    const d=parseDateTime(value); if(!d)return;
    if(!first||d<first)first=d;
    if(!last||d>last)last=d;
  }
  sessions.forEach(row=>collect(row.startedAt));
  finance.forEach(row=>collect(row.timestamp));
  return first?{start:midnight(first),end:new Date(last.getFullYear(),last.getMonth(),last.getDate()+1)}:null;
}
function ranked(rows,all,key,normalize,multiplier) {
  const nameMap=displayMap(all,key,normalize);
  return [...groupBy(rows,key)].map(([name,group])=>({name:nameMap.get(name)||name,value:sumMinutes(group)*multiplier}))
    .sort((a,b)=>b.value-a.value||a.name.localeCompare(b.name,'ru')).slice(0,5);
}
export function buildDashboardModel(sessionsData, financeData, mode, today=new Date()) {
  const book=buildFinanceLedger(sessionsData,financeData);
  const period=getPeriodRange(mode,today);
  const sessions=sessionsData.filter(x=>isInPeriod(x.startedAt,period));
  const previous=period.compare?sessionsData.filter(x=>isInPreviousPeriod(x.startedAt,period)):[];
  const mins=sumMinutes(sessions), prevMins=sumMinutes(previous);
  const income=mins*RUB_PER_MINUTE, prevIncome=prevMins*RUB_PER_MINUTE;
  const range=period.start?{start:period.start,end:period.end}:availableRange(sessionsData,financeData);
  const days=range?calendarDays(range.start,range.end):0;
  return {period, range, days, sessions, previous, mins, prevMins, income, prevIncome,
    average:days>0?income/days:null, change:period.compare&&prevIncome>0?(income-prevIncome)/prevIncome*100:null,
    hasData:sessionsData.length>0||financeData.length>0, hasFinance:financeData.length>0,
    balance:graphiteBalance(sessionsData,financeData,book),
    payouts:buildPayoutSummary(book.confirmed.filter(x=>inFinancePeriod(x.timestamp,period))),
    topAccounts:ranked(sessions,sessionsData,x=>accountKey(x.account),x=>normalizeAccount(x.account),RUB_PER_MINUTE),
    topGames:ranked(sessions,sessionsData,x=>gameKey(x.game),x=>normalizeGame(x.game),1)};
}

// Для коротких периодов доступны точные дневные точки. Историю свыше 90 дней
// группируем по месяцам, а более 10 лет — по годам, чтобы не перегрузить график.
export function buildHomeTrend(model) {
  const { period, range, days, sessions }=model;
  const unit=period.mode==='year'?'month':period.mode==='all'?(days<=90?'day':days>3653?'year':'month'):'day';
  if(!range || !sessions.length)return {unit, points:[]};
  const key=d=>unit==='day'?dayKey(d):unit==='month'?monthKey(d):String(d.getFullYear());
  const totals=new Map();
  for(const row of sessions) {
    const d=parseDateTime(row.startedAt); if(!d)continue;
    const k=key(d);
    totals.set(k,(totals.get(k)||0)+Number(row.duration||0));
  }
  const start=range.start;
  const cursor=unit==='day'?new Date(start):unit==='month'?new Date(start.getFullYear(),start.getMonth(),1):new Date(start.getFullYear(),0,1);
  const points=[];
  while(cursor<range.end) {
    const id=key(cursor);
    const label=cursor.toLocaleDateString('ru-RU',unit==='day'?{day:'numeric',month:'short'}:unit==='month'?{month:'short',year:'2-digit'}:{year:'numeric'});
    const detail=cursor.toLocaleDateString('ru-RU',unit==='day'?{day:'numeric',month:'long',year:'numeric'}:unit==='month'?{month:'long',year:'numeric'}:{year:'numeric'});
    points.push({id,label,detail,value:(totals.get(id)||0)*RUB_PER_MINUTE});
    if(unit==='day')cursor.setDate(cursor.getDate()+1);
    else if(unit==='month')cursor.setMonth(cursor.getMonth()+1);
    else cursor.setFullYear(cursor.getFullYear()+1);
  }
  return {unit, points};
}

export function accountShare(value,total) {
  return total>0?Math.max(0,Math.min(100,value/total*100)):0;
}
