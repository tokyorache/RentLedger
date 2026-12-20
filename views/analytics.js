import core from '../core.js';
import { state } from '../store.js';
import { money, escapeHtml } from '../ui.js';
import { renderTrendSvg } from '../charts.js';
import { groupBy } from '../selectors.js';

const {
  RUB_PER_MINUTE, normalizeAccount, accountKey, normalizeGame, gameKey,
  parseDateTime, getPeriodRange, isInPeriod, dayKey, monthKey
} = core;

export function renderAnalytics() {
  const target = document.getElementById('analyticsContent');
  if (!target) return;
  const mode = document.getElementById('globalPeriod')?.value || '30d';
  const period = getPeriodRange(mode, new Date());
  const rows = state.sessions.filter(item => isInPeriod(item.startedAt, period));
  const dailyMode = mode === '30d' || mode === 'month';
  const minutes = rows.reduce((sum,x)=>sum+Number(x.duration||0),0);
  const income = minutes*RUB_PER_MINUTE;
  const average = rows.length ? minutes/rows.length : 0;
  const averageIncome = rows.length ? income/rows.length : 0;
  const summarize = (keyFn) => {
    const groups=groupBy(rows,keyFn);
    return [...groups].map(([name,list])=>{
      const mins=list.reduce((sum,x)=>sum+Number(x.duration||0),0);
      const revenue=mins*RUB_PER_MINUTE;
      return {name,count:list.length,minutes:mins,income:revenue,avgIncome:revenue/list.length,share:income?revenue/income*100:0,avgMinutes:mins/list.length};
    });
  };
  const accountDisplay=new Map(); for(const x of state.sessions){const k=accountKey(x.account);if(!accountDisplay.has(k))accountDisplay.set(k,normalizeAccount(x.account));}
  const gameDisplay=new Map(); for(const x of state.sessions){const k=gameKey(x.game);if(!gameDisplay.has(k))gameDisplay.set(k,normalizeGame(x.game));}
  const accountRows=summarize(x=>accountKey(x.account)).map(x=>({...x,name:accountDisplay.get(x.name)||x.name})).sort((a,b)=>b.income-a.income);
  const gameRows=summarize(x=>gameKey(x.game)).map(x=>({...x,name:gameDisplay.get(x.name)||x.name})).sort((a,b)=>b.income-a.income);
  const comboRows=summarize(x=>accountKey(x.account)+'|||'+gameKey(x.game)).sort((a,b)=>b.income-a.income).slice(0,10);
  const bucket = new Map();
  const bucketKey = d => dailyMode ? dayKey(d) : monthKey(d);
  rows.forEach(item=>{
    const d=parseDateTime(item.startedAt); if(!d) return;
    const key=bucketKey(d);
    bucket.set(key,(bucket.get(key)||0)+Number(item.duration||0)*RUB_PER_MINUTE);
  });
  let keys=[];
  if(dailyMode){for(let d=new Date(period.start);d<period.end;d.setDate(d.getDate()+1))keys.push(dayKey(d));}
  else if(mode==='year'){for(let i=0;i<12;i++)keys.push(monthKey(new Date(period.start.getFullYear(),period.start.getMonth()+i,1)));}
  else if(rows.length){const dts=rows.map(x=>parseDateTime(x.startedAt)).filter(Boolean).sort((a,b)=>a-b);let d=new Date(dts[0].getFullYear(),dts[0].getMonth(),1),end=new Date(dts[dts.length-1].getFullYear(),dts[dts.length-1].getMonth(),1);while(d<=end){keys.push(monthKey(d));d.setMonth(d.getMonth()+1);}}
  const trend=renderTrendSvg(keys.map(key=>({label:dailyMode?key.slice(8,10)+'.'+key.slice(5,7):key.slice(5,7)+'.'+key.slice(2,4),value:bucket.get(key)||0})),'Динамика расчётного дохода','analyticsFill','income');
  const renderRankTable=(list,kind)=>{
    if(!list.length) return '<div class="empty">Нет данных за выбранный период</div>';
    const maxIncome=Math.max(1,...list.map(x=>x.income));
    const label=kind==='account'?'Аккаунт':'Игра';
    return '<div class="tablewrap" tabindex="0"><table class="analytics-table"><thead><tr><th>#</th><th>'+label+'</th><th>Сессии</th><th>Минуты</th><th>Доход</th><th>Средний доход</th><th>Доля</th></tr></thead><tbody>'+list.map((x,i)=>'<tr><td class="analytics-rank">'+(i+1)+'</td><td><strong>'+escapeHtml(x.name||'—')+'</strong><div class="analytics-barline"><span style="width:'+(x.income/maxIncome*100)+'%"></span></div></td><td>'+x.count.toLocaleString('ru-RU')+'</td><td>'+x.minutes.toLocaleString('ru-RU',{maximumFractionDigits:1})+'</td><td>'+money(x.income)+'</td><td>'+money(x.avgIncome)+'</td><td>'+x.share.toLocaleString('ru-RU',{maximumFractionDigits:1})+'%</td></tr>').join('')+'</tbody></table></div>';
  };
  const comboTable=comboRows.length?'<div class="tablewrap" tabindex="0"><table class="analytics-table"><thead><tr><th>#</th><th>Аккаунт</th><th>Игра</th><th>Сессии</th><th>Минуты</th><th>Доход</th></tr></thead><tbody>'+comboRows.map((x,i)=>{const parts=x.name.split('|||');const an=accountDisplay.get(parts[0])||parts[0],gn=gameDisplay.get(parts[1])||parts[1];return '<tr><td class="analytics-rank">'+(i+1)+'</td><td>'+escapeHtml(an)+'</td><td>'+escapeHtml(gn)+'</td><td>'+x.count.toLocaleString('ru-RU')+'</td><td>'+x.minutes.toLocaleString('ru-RU',{maximumFractionDigits:1})+'</td><td>'+money(x.income)+'</td></tr>';}).join('')+'</tbody></table></div>':'<div class="empty">Нет данных</div>';
  target.innerHTML='<div class="analytics-kpis"><div class="card"><div class="metric-label">Расчётный доход</div><div class="metric">'+money(income)+'</div><div class="hint">По сессиям за период</div></div><div class="card"><div class="metric-label">Средний доход с сессии</div><div class="metric">'+money(averageIncome)+'</div><div class="hint">На одну сессию</div></div><div class="card"><div class="metric-label">Всего сессий</div><div class="metric">'+rows.length.toLocaleString('ru-RU')+'</div><div class="hint">За выбранный период</div></div><div class="card"><div class="metric-label">Средняя длительность</div><div class="metric">'+average.toLocaleString('ru-RU',{maximumFractionDigits:1})+' мин.</div><div class="hint">На одну сессию</div></div></div><div class="card"><h2>Динамика расчётного дохода</h2><div class="sub">'+(dailyMode?'По дням':'По месяцам')+' · ₽</div>'+trend+'</div><div class="analytics-layout"><div class="card"><h2>Доходность аккаунтов</h2><div class="sub">Рейтинг по суммарному доходу; доля — от общего дохода периода</div>'+renderRankTable(accountRows,'account')+'</div><div class="card"><h2>Доходность игр</h2><div class="sub">Рейтинг по суммарному доходу; средний доход — на одну сессию</div>'+renderRankTable(gameRows,'game')+'</div></div><div class="card" style="margin-top:16px"><h2>Самые доходные сочетания «аккаунт + игра»</h2><div class="sub">Топ-10 сочетаний по суммарному расчётному доходу за выбранный период</div>'+comboTable+'</div><p class="sub" style="margin-top:12px">Доход рассчитан по тарифу 3,50 ₽/час. Это выручка по сессиям, а не чистая прибыль: расходы и себестоимость в импортируемых данных не учитываются. Финансовые выплаты и баланс RG в эти показатели не включены.</p>';
}