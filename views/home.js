import core from '../core.js?v=12';
import { renderBalance } from './balance.js?v=5';
import { privateMode, money, escapeHtml } from '../ui.js?v=2';
import { buildHomeTrend, accountShare } from './dashboard-model.js?v=4';
import { mountHomeTrend } from './home-chart.js?v=3';

const byId=id=>document.getElementById(id);
const fmt=n=>n.toLocaleString('ru-RU',{maximumFractionDigits:1});
const chevron='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';

export function mountGraphiteHome(periodBar) {
  const home=byId('dashboard');
  home.classList.add('gh-home');
  home.setAttribute('aria-label','Главная');
  home.innerHTML=`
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
      <p class="sub gh-private-empty" hidden>Чтобы начать импорт, включите отображение финансовых показателей.</p>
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
  home.querySelector('.gh-period-slot').append(periodBar);
}

export function homeRankingHtml(model) {
  if(!model.topAccounts.length)return '<p class="gh-rank-empty">Нет сессий за выбранный период</p>';
  return model.topAccounts.map(x=>{
    const share=accountShare(x.value,model.income);
    const name=escapeHtml(x.name);
    return `<div class="gh-rank"><div class="gh-rank-main">
      <div><span title="${name}">${name}</span><div class="gh-track" aria-hidden="true"><i style="width:${share}%"></i></div></div>
      <strong>${money(x.value)}</strong></div><small>${fmt(share)} %</small></div>`;
  }).join('');
}

const homeDates=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric'});
function dateLabel(range) {
  if(!range)return '';
  // The model's upper bound is exclusive, including for the all-time range.
  const last=new Date(range.end.getTime()-1);
  return homeDates.formatRange(range.start,last);
}

export function renderGraphiteHome(model) {
  const hidden=privateMode(),show=model.hasData;
  for(const id of ['gHomeBalance','gHomeChartCard','gHomeMetrics','gHomeRankCard'])byId(id).hidden=!show;
  byId('gHomeEmpty').hidden=show;
  byId('gHomeEmpty').querySelector('.gh-private-empty').hidden=!hidden;
  byId('dashboard').classList.toggle('gh-no-data',!show);

  renderBalance('gHome',model.balance);
  byId('gHomeMinutes').textContent=hidden?'•••• мин':model.balance.balanceMinutes===null?'Нет данных о минутах':fmt(model.balance.balanceMinutes)+' мин';
  byId('gHomeMinutes').title=hidden||!model.balance.balanceAt?'':(model.balance.calculated?'Расчёт на ':'По данным на ')+core.formatDateTime(model.balance.balanceAt);
  byId('gHomeEarned').textContent=money(model.income);
  byId('gHomeAverage').textContent=hidden?'•••• ₽':model.average===null?'Нет данных':money(model.average);
  byId('gHomePayout').textContent=hidden?'•••• ₽':model.hasFinance?money(model.payouts.withdrawnNetRub):'Нет данных';
  byId('gHomePayout').title=hidden||!model.hasFinance?'':'После комиссии 3%';
  byId('gHomeDates').textContent=dateLabel(model.range);
  byId('gHomeSessions').textContent=hidden?'••••':fmt(model.sessions.length);
  byId('gHomeTotalMinutes').textContent=hidden?'••••':fmt(model.mins);
  const change=byId('gHomeChange');
  change.hidden=hidden||model.change===null;
  change.textContent=change.hidden?'':(model.change>0?'↗ ':model.change<0?'↘ ':'')+fmt(Math.abs(model.change))+' %';
  change.className='gh-change '+(model.change<0?'negative':model.change>0?'positive':'');
  byId('gHomeCompare').textContent=hidden?'Финансовые показатели скрыты':model.period.compare?
    (model.change===null?'Нет данных для сравнения':'Предыдущий период · '+money(model.prevIncome)):
    '';
  byId('gHomeCompare').hidden=!hidden&&!model.period.compare;
  const chart=byId('gHomeTrend');
  if(hidden){
    // Удаляем график, tooltip и aria-valuetext вместе с числами.
    chart.replaceChildren();chart.classList.add('gh-chart-empty');chart.textContent='График скрыт';
    byId('gHomeRanks').textContent='Рейтинг скрыт';
  } else {
    mountHomeTrend(chart,buildHomeTrend(model));
    byId('gHomeRanks').innerHTML=homeRankingHtml(model);
  }
}
