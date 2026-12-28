import core from '../core.js?v=12';
import { renderBalance } from './balance.js?v=5';
import { privateMode, money, escapeHtml } from '../ui.js?v=2';
import { buildHomeTrend, accountShare } from './dashboard-model.js?v=4';
import { mountHomeTrend } from './home-chart.js?v=2';

const byId=id=>document.getElementById(id);
const fmt=n=>n.toLocaleString('ru-RU',{maximumFractionDigits:1});
const arrow='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 18 18 6M8 6h10v10"/></svg>';
const chevron='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';

export function mountGraphiteHome(periodBar) {
  const home=byId('dashboard');
  home.classList.add('gh-home');
  home.setAttribute('aria-label','Главная');
  home.innerHTML=`
    <div class="gh-overview">
      <section id="gHomeBalance" class="gh-balance" aria-label="Текущий баланс" hidden>
        <div class="gh-balance-label">Текущий баланс</div>
        <div class="gh-balance-value" id="gHomeBalanceNow">—</div>
        <div class="gh-balance-meta"><strong id="gHomeMinutes"></strong><span id="gHomeBalanceDate"></span></div>
        <p id="gHomeBalanceEstimate" class="gh-estimate"></p>
      </section>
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
      <div class="gh-card-head">
        <div>
          <h2 id="gHomeChartTitle">Начислено</h2>
          <div class="gh-earned-row"><strong id="gHomeEarned" class="gh-earned">—</strong><span id="gHomeChange" class="gh-change" hidden></span></div>
        </div>
        <button class="gh-icon-button" type="button" data-open-page="analytics" aria-label="Открыть аналитику">${arrow}</button>
      </div>
      <div id="gHomeCompare" class="gh-caption"></div>
      <div id="gHomeTrend" class="gh-chart"></div>
    </section>
    <section class="gh-metrics" id="gHomeMetrics" hidden aria-label="Показатели за период">
      <div class="card gh-tile"><span>В среднем за день</span><strong id="gHomeAverage">—</strong></div>
      <div class="card gh-tile"><span>Выведено на карту</span><strong id="gHomePayout">—</strong><small id="gHomePayoutHint"></small></div>
      <div class="card gh-tile"><span>Сессии</span><strong id="gHomeSessions">—</strong></div>
      <div class="card gh-tile"><span>Минуты</span><strong id="gHomeTotalMinutes">—</strong></div>
    </section>
    <section class="card gh-card gh-ranking" id="gHomeRankCard" hidden aria-labelledby="gHomeRankTitle">
      <h2 id="gHomeRankTitle">Топ аккаунтов</h2>
      <p class="gh-caption">По начислениям за период</p>
      <div class="gh-ranks" id="gHomeRanks"></div>
      <button class="gh-all" type="button" data-open-page="accounts">Все аккаунты ${chevron}</button>
    </section>`;
  home.querySelector('.gh-period-slot').append(periodBar);
}

export function homeRankingHtml(model) {
  if(!model.topAccounts.length)return '<p class="gh-rank-empty">Нет сессий за выбранный период</p>';
  return model.topAccounts.map(x=>{
    const share=accountShare(x.value,model.income);
    return '<div class="gh-rank"><div class="gh-rank-main"><span title="'+escapeHtml(x.name)+'">'+escapeHtml(x.name)+'</span><strong>'+money(x.value)+'</strong></div>'+
      '<div class="gh-rank-detail"><div class="gh-track" aria-hidden="true"><i style="width:'+share+'%"></i></div><span>'+share.toLocaleString('ru-RU',{maximumFractionDigits:0})+'%</span></div></div>';
  }).join('');
}

function rangeLabel(start,end) {
  const last=new Date(end.getTime()-1);
  const format=d=>d.toLocaleDateString('ru-RU',{day:'numeric',month:'short',...(start.getFullYear()!==last.getFullYear()?{year:'2-digit'}:{})});
  return core.dayKey(start)===core.dayKey(last)?format(start):format(start)+' – '+format(last);
}

export function renderGraphiteHome(model) {
  const hidden=privateMode(),show=model.hasData;
  for(const id of ['gHomeBalance','gHomeChartCard','gHomeMetrics','gHomeRankCard'])byId(id).hidden=!show;
  byId('gHomeEmpty').hidden=show;
  byId('gHomeEmpty').querySelector('.gh-private-empty').hidden=!hidden;
  byId('dashboard').classList.toggle('gh-no-data',!show);

  renderBalance('gHome',model.balance);
  byId('gHomeMinutes').textContent=hidden?'•••• мин':model.balance.balanceMinutes===null?'Нет данных о минутах':fmt(model.balance.balanceMinutes)+' мин';
  byId('gHomeBalanceDate').textContent=hidden||!model.balance.balanceAt?'':(model.balance.calculated?'Расчёт на ':'По данным на ')+core.formatDateTime(model.balance.balanceAt);
  byId('gHomeEarned').textContent=money(model.income);
  byId('gHomeAverage').textContent=hidden?'•••• ₽':model.average===null?'Нет данных':money(model.average);
  byId('gHomePayout').textContent=hidden?'•••• ₽':model.hasFinance?money(model.payouts.withdrawnNetRub):'Нет данных';
  byId('gHomePayoutHint').textContent=hidden||!model.hasFinance?'':'После комиссии 3%';
  byId('gHomeSessions').textContent=hidden?'••••':fmt(model.sessions.length);
  byId('gHomeTotalMinutes').textContent=hidden?'••••':fmt(model.mins);
  const change=byId('gHomeChange');
  change.hidden=hidden||model.change===null;
  change.textContent=change.hidden?'':(model.change>0?'+':'')+fmt(model.change)+'%';
  change.className='gh-change '+(model.change<0?'negative':model.change>0?'positive':'');
  byId('gHomeCompare').textContent=hidden?'Финансовые показатели скрыты':model.period.compare?
    (model.change===null?'Нет данных для сравнения':'За '+rangeLabel(model.period.previousStart,model.period.previousEnd)+' · '+money(model.prevIncome)):
    'За весь доступный период';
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
