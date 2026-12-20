import core from '../core.js';
import { state } from '../store.js';
import { money, escapeHtml } from '../ui.js';
import { renderAccountMonthlyChart } from '../charts.js';
import { buildAccountStats } from '../selectors.js';

const {
  RUB_PER_MINUTE, accountKey, normalizeGame, gameKey, parseDateTime, formatDateTime,
  getPeriodRange, isInPeriod, monthKey, buildMonthWindow
} = core;

const expandedAccounts = new Set();
export function renderAccounts() {
  const accountStats=buildAccountStats(state.sessions);
  const search = (document.getElementById('accountSearch')?.value || '').trim().toLocaleLowerCase('ru-RU');
  const sortMode = document.getElementById('accountSort')?.value || 'income';
  const periodMode=document.getElementById('globalPeriod')?.value||'30d';
  const period=getPeriodRange(periodMode,new Date());
  const periodRows=state.sessions.filter(row=>isInPeriod(row.startedAt,period));
  const allIncome=periodRows.reduce((sum,row)=>sum+Number(row.duration||0)*RUB_PER_MINUTE,0);
  const allTimeIncome=state.sessions.reduce((sum,row)=>sum+Number(row.duration||0)*RUB_PER_MINUTE,0);
  const gameDisplay=new Map(); for(const x of state.sessions){const k=gameKey(x.game);if(k&&!gameDisplay.has(k))gameDisplay.set(k,normalizeGame(x.game));}
  const accountRows = accountStats.map(([name, stats]) => {
    const key = accountKey(name);
    const rows = state.sessions.filter(item => accountKey(item.account) === key);
    const last = rows.slice().sort((a,b)=>b.startedAt.localeCompare(a.startedAt))[0];
    const gameMap = new Map();
    rows.forEach(row=>{
      const key=gameKey(row.game);
      const current=gameMap.get(key)||{name:gameDisplay.get(key)||normalizeGame(row.game)||'Без названия',count:0,minutes:0,income:0};
      current.count++;current.minutes+=Number(row.duration||0);current.income+=Number(row.duration||0)*RUB_PER_MINUTE;
      gameMap.set(key,current);
    });
    const games=[...gameMap.values()].sort((a,b)=>b.income-a.income);
    const income=Number(stats.income)||0, minutes=Number(stats.minutes)||0, count=Number(stats.count)||0;
    const periodAccountIncome=periodRows.filter(row=>accountKey(row.account)===key).reduce((sum,row)=>sum+Number(row.duration||0)*RUB_PER_MINUTE,0);
    return {name,...stats,income,minutes,count,lastAt:last?.startedAt||'',games,rows:rows.sort((a,b)=>b.startedAt.localeCompare(a.startedAt)),average:count?minutes/count:0,averageIncome:count?income/count:0,share:allIncome?periodAccountIncome/allIncome*100:0,shareAll:allTimeIncome?income/allTimeIncome*100:0};
  }).filter(item => item.name.toLocaleLowerCase('ru-RU').includes(search) || accountKey(item.name).includes(search) || item.games.some(game=>game.name.toLocaleLowerCase('ru-RU').includes(search)));
  accountRows.sort((a,b) => {
    if (sortMode === 'name') return a.name.localeCompare(b.name,'ru');
    if (sortMode === 'minutes') return b.minutes-a.minutes;
    if (sortMode === 'count') return b.count-a.count;
    if (sortMode === 'recent') return b.lastAt.localeCompare(a.lastAt);
    return b.income-a.income;
  });
  const countNode=document.getElementById('accountResultsCount');
  if(countNode)countNode.textContent=accountRows.length.toLocaleString('ru-RU');
  const holder=document.getElementById('accountsContent');
  if(!accountRows.length){
    holder.innerHTML='<div class="card empty">'+(accountStats.length?'По этому запросу аккаунты не найдены.':'Аккаунты появятся здесь после импорта сессий.')+'</div>';
    return;
  }
  holder.innerHTML='<div class="account-list">'+accountRows.map((item,accountIndex)=>{
    const expanded=expandedAccounts.has(item.name);
    const gameRows=item.games.slice(0,8).map(game=>'<div class="account-game-row"><span>'+escapeHtml(game.name)+'</span><strong>'+game.count.toLocaleString('ru-RU')+' сесс. · '+game.minutes.toLocaleString('ru-RU',{maximumFractionDigits:1})+' мин. · '+money(game.income)+'</strong></div>').join('');
    const monthTotals=new Map();
    item.rows.forEach(row=>{const d=parseDateTime(row.startedAt);if(d){const key=monthKey(d);monthTotals.set(key,(monthTotals.get(key)||0)+Number(row.duration||0)*RUB_PER_MINUTE);}});
    const monthKeys=[...monthTotals.keys()].sort();
    const monthlyTrend=buildMonthWindow(monthKeys).map(key=>{const [yy,mm]=key.split('-').map(Number);const d=new Date(yy,mm-1,1);return {label:d.toLocaleDateString('ru-RU',{month:'short',year:'2-digit'}),value:monthTotals.get(key)||0};});
    const monthlyChart=monthlyTrend.length?renderAccountMonthlyChart(monthlyTrend,'accountTrend'+accountIndex): '<div class="empty trend-empty">Недостаточно данных для помесячного графика.</div>';
    const detail=expanded?'<section class="account-detail"><div class="account-detail-head"><strong>Подробная статистика аккаунта</strong><span class="sub">За всё время</span></div><div class="account-detail-metrics"><div><small>Начислено за всё время</small><strong>'+money(item.income)+'</strong></div><div><small>Доля начислений</small><strong>'+item.shareAll.toLocaleString('ru-RU',{maximumFractionDigits:1})+'%</strong></div><div><small>Средняя продолжительность</small><strong>'+item.average.toLocaleString('ru-RU',{maximumFractionDigits:1})+' мин.</strong></div><div><small>Уникальных игр</small><strong>'+item.games.length.toLocaleString('ru-RU')+'</strong></div></div><div class="account-detail-section"><strong>Динамика начислений по месяцам</strong><div class="sub">Последние 12 месяцев с данными · начислено</div>'+monthlyChart+'</div><div class="account-detail-section"><strong>Статистика игр</strong>'+(gameRows||'<p class="sub">Нет данных об играх.</p>')+'</div><div class="account-detail-section"><strong>Последние сессии</strong><div class="tablewrap desktop-account-history" tabindex="0"><table class="session-table"><thead><tr><th>Дата и время</th><th>Игра</th><th>Мин.</th><th>Начислено</th></tr></thead><tbody>'+item.rows.slice(0,20).map(row=>'<tr><td>'+escapeHtml(formatDateTime(row.startedAt))+'</td><td>'+escapeHtml(row.game)+'</td><td>'+Number(row.duration).toLocaleString('ru-RU',{maximumFractionDigits:1})+'</td><td>'+money(Number(row.duration)*RUB_PER_MINUTE)+'</td></tr>').join('')+'</tbody></table></div><div class="mobile-account-history">'+item.rows.slice(0,20).map(row=>'<article class="mobile-record-card"><div class="mobile-record-date">'+escapeHtml(formatDateTime(row.startedAt))+'</div><div class="mobile-record-field"><span>Игра</span><strong>'+escapeHtml(row.game)+'</strong></div><div class="mobile-record-stats"><span><small>Минуты</small><strong>'+Number(row.duration).toLocaleString('ru-RU',{maximumFractionDigits:1})+'</strong></span><span><small>Начислено</small><strong>'+money(Number(row.duration)*RUB_PER_MINUTE)+'</strong></span></div></article>').join('')+'</div>'+(item.rows.length>20?'<div class="sub">Показаны последние 20 из '+item.rows.length+' записей.</div>':'')+'</div></section>':'';
    const shareLabel=periodMode==='all'?'Доля начислений · за всё время':'Доля начислений · за выбранный период';
    return '<article class="account-row premium-account-card'+(expanded?' expanded':'')+'"><div class="premium-account-head"><div class="account-identity"><h2>'+escapeHtml(item.name)+'</h2><span class="sub">Последняя сессия · '+(item.lastAt?escapeHtml(formatDateTime(item.lastAt)):'нет данных')+'</span></div></div><div class="premium-account-primary"><div class="premium-account-stat premium-income"><small>Начислено</small><strong>'+money(item.income)+'</strong></div><div class="premium-account-stat"><small>Сессии</small><strong>'+item.count.toLocaleString('ru-RU')+'</strong></div><div class="premium-account-stat"><small>Минуты</small><strong>'+item.minutes.toLocaleString('ru-RU',{maximumFractionDigits:1})+'</strong></div></div><div class="premium-account-secondary"><div><small>Среднее за сессию</small><strong>'+money(item.averageIncome)+'</strong></div><div><small>Средняя длительность</small><strong>'+item.average.toLocaleString('ru-RU',{maximumFractionDigits:1})+' мин.</strong></div></div><div class="premium-account-share"><div class="premium-share-track"><span style="width:'+Math.max(0,Math.min(100,item.share)).toFixed(2)+'%"></span></div><div class="premium-share-label"><span>'+shareLabel+'</span><strong>'+item.share.toLocaleString('ru-RU',{maximumFractionDigits:1})+'%</strong></div></div><button class="account-toggle premium-account-toggle" type="button" data-account-toggle="'+escapeHtml(item.name)+'" aria-expanded="'+String(expanded)+'">'+(expanded?'Скрыть':'Подробнее')+' <span aria-hidden="true">→</span></button>'+detail+'</article>';
  }).join('')+'</div>';
  holder.querySelectorAll('[data-account-toggle]').forEach(button=>button.addEventListener('click',()=>{
    const name=button.getAttribute('data-account-toggle');
    if(expandedAccounts.has(name))expandedAccounts.delete(name);else expandedAccounts.add(name);
    renderAccounts();
  }));
}
export function clearExpandedAccounts() { expandedAccounts.clear(); }
