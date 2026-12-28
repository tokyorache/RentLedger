import core from '../core.js?v=12';
import {buildAnalytics,contributionPage,contributionValue,contributionDelta,grainOptions,defaultGrain,buildAnalyticsTrend,incomeShares} from './comparison.js?v=5';
import {escapeHtml,money,privateMode} from '../ui.js?v=2';
import {mountAnalyticsTrend,number,rangeLabel} from './analytics-chart.js?v=2';

const fmt=number;
const signed=(value,format)=>{const formatted=format(Math.abs(value));return (formatted===format(0)?'':value>0?'+':value<0?'−':'')+formatted;};
const tone=(delta,hidden)=>hidden||delta===0?'neutral':delta>0?'positive':'negative';
const direction=(compare,hidden)=>compare?(hidden?'Изменение числа сессий':'Изменение начислений'):(hidden?'Количество сессий':'Начисления за период');
const percent=n=>fmt(n)+'%';
const groupLabels={game:'игры',account:'аккаунты'};
const sortLabels={impact:'По величине изменения',up:'Сначала рост',down:'Сначала снижение',amount:'По начислениям',sessions:'По сессиям',az:'По названию'};
const grainLabels={day:'По дням',week:'По 7 дням',month:'По месяцам',year:'По годам'};
const grainNames={day:'день',week:'7 дней',month:'месяц',year:'год'};
const arrow='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
const option=(key,name)=>'<option value="'+escapeHtml(key)+'">'+escapeHtml(name)+'</option>';

function explain(now,before,compare,hidden){
  if(!compare)return 'Сравнение недоступно для периода «Всё».';
  if(!now.count&&!before.count)return 'За оба периода нет записей по выбранным фильтрам.';
  if(!now.count)return 'В текущем периоде нет записей по выбранным фильтрам.';
  if(!before.count)return 'В предыдущем периоде нет записей по выбранным фильтрам.';
  const n=now.count-before.count,avg=now.average-before.average;
  const sessions=n===0?'Число сессий не изменилось':'Сессий стало на '+fmt(Math.abs(n))+(n>0?' больше':' меньше');
  if(hidden)return sessions+'.';
  return sessions+(n*avg<0?', но ':', ')+(Math.abs(avg)<.05?'среднее число минут не изменилось':'в среднем на сессию '+fmt(Math.abs(avg))+' мин '+(avg>0?'больше':'меньше'))+'.';
}

export function comparisonSummary(model,hidden){
  const {now,before,period}=model,compare=period.compare;
  const value=stat=>contributionValue(stat,hidden),format=hidden?fmt:money;
  const a=value(now),b=value(before),delta=a-b;
  return '<strong class="ga-'+tone(delta,hidden)+'">'+(compare?signed(delta,format):format(a))+'</strong>'+
    (compare&&b?'<b class="ga-'+tone(delta,hidden)+'">'+signed(delta/b*100,percent)+'</b>':'')+
    (compare?'<span>'+format(b)+' → '+format(a)+'</span>':'');
}
export function contributionRowsHtml(model,cut,page,hidden){
  const compare=model.period.compare,format=hidden?fmt:money,total=contributionValue(model.now,hidden);
  const amplitude=model.groups[cut].reduce((max,item)=>Math.max(max,Math.abs(contributionDelta(item,hidden))),1e-10);
  const detail=(label,old,current)=>'<div><span>'+label+'</span><b>'+(compare?old+' → ':'')+current+'</b></div>';
  const duration=stat=>stat.average===null?'—':fmt(stat.average)+' мин';
  if(!page.visible.length)return '<p class="ga-empty-list">'+(page.total?'Нет совпадений':'Нет записей по выбранным фильтрам')+'</p>';
  return '<div class="ga-cols"><span>'+(cut==='game'?'Игра':'Аккаунт')+'</span><span>'+(compare?'Пред. период':'')+'</span><span>Текущий период</span><span>'+(compare?'Изменение':'Доля')+'</span></div>'+
    page.visible.map(item=>{
      const a=item.active,b=item.prior,delta=contributionDelta(item,hidden),v=contributionValue(a,hidden);
      const share=total>0?v/total*100:0,w=compare?50*Math.abs(delta)/amplitude:share;
      const left=compare?(delta<0?50-w:50):0;
      return '<details class="ga-item"><summary><span class="ga-name">'+escapeHtml(item.name)+'</span><span class="ga-old">'+(compare?format(contributionValue(b,hidden)):'')+'</span><span class="ga-now">'+format(v)+'</span>'+
        '<span class="ga-change ga-'+tone(compare?delta:0,hidden)+'"><i class="'+(compare?'ga-axis':'ga-share-track')+'" aria-hidden="true"><em style="left:'+left+'%;width:'+w+'%"></em></i><b>'+(compare?signed(delta,format):percent(share))+'</b></span></summary>'+
        '<div class="ga-extra">'+(hidden?'':detail('Начисления',money(b.income),money(a.income)))+
        detail('Сессии',fmt(b.count),fmt(a.count))+(hidden?'':detail('В среднем за сессию',duration(b),duration(a))+detail('Всего минут',fmt(b.minutes),fmt(a.minutes)))+
        '<button type="button" class="ga-button ga-focus" data-ga-focus="'+escapeHtml(item.key)+'">'+(hidden?'Отфильтровать':'Показать на графике')+'</button></div></details>';
    }).join('');
}
export function mountGraphiteAnalytics(root,{sessions,period}){
  root.classList.add('ga-analytics');
  root.innerHTML=`
    <div class="ga-tools"><div class="ga-period-slot"></div><div class="ga-filters">
      <select aria-label="Аккаунт" data-ga-filter="account"><option value="">Все аккаунты</option></select>
      <select aria-label="Игра" data-ga-filter="game"><option value="">Все игры</option></select>
      <button class="ga-button ga-reset" type="button" hidden>Сбросить фильтры</button>
    </div></div>
    <section class="card ga-comparison" aria-labelledby="ga-comparison-title">
      <div class="ga-heading"><h2 id="ga-comparison-title"></h2><span class="ga-dates"></span></div>
      <div class="ga-summary" aria-live="polite"></div><p class="ga-explain"></p><p class="ga-rounding" hidden>Из-за округления разница отображаемых сумм может отличаться на копейку.</p>
      <div class="ga-controls"><h2 class="ga-contribution-title">Вклад в изменение</h2>
        <div class="ga-segments" role="group" aria-label="Сравнить по"><button type="button" data-ga-cut="game">Игры</button><button type="button" data-ga-cut="account">Аккаунты</button></div>
      </div>
      <div class="ga-library-top" hidden><span class="ga-library-caption"></span><button type="button" class="ga-button ga-library-toggle" aria-expanded="false" aria-controls="ga-library-search"></button></div>
      <div id="ga-library-search" class="ga-library-search" hidden>
        <input type="search" aria-label="Поиск по названию" placeholder="Найти игру" autocomplete="off" class="ga-query">
        <select aria-label="Сортировка" class="ga-sort"></select>
        <div class="ga-pager"><span class="ga-count" aria-live="polite"></span><button class="ga-button ga-prev" type="button" aria-label="Предыдущая страница">${arrow}</button><button class="ga-button ga-next" type="button" aria-label="Следующая страница">${arrow}</button></div>
      </div>
      <div class="ga-list"></div>
      <button type="button" class="ga-button ga-rest" hidden><span></span><b></b>${arrow}</button>
    </section>
    <section class="card ga-panel" aria-label="График">
      <div class="ga-tabs" role="group" aria-label="Показатель">
        <button type="button" data-ga-mode="income">Начисления</button><button type="button" data-ga-mode="minutes">Длительность</button><button type="button" data-ga-mode="share">Доли дохода</button>
      </div>
      <div class="ga-chart-head"><div class="ga-total" aria-live="polite"></div>
        <select aria-label="Детализация" class="ga-grain"></select>
        <select aria-label="Группировка дохода" class="ga-group" hidden><option value="account">По аккаунтам</option><option value="game">По играм</option></select>
      </div>
      <div class="ga-key"></div><div class="ga-trend"></div>
      <div class="ga-donut" hidden><div class="ga-ring"><svg viewBox="0 0 200 200" aria-hidden="true"></svg><div><strong></strong><span></span></div></div><div class="ga-legend" role="group" aria-label="Выбрать долю"></div></div>
      <div class="ga-empty" hidden></div>
    </section>
    <details class="ga-stats"><summary>Все показатели за период</summary><div class="ga-stats-grid"></div></details>
    <p class="ga-note">Минуты взяты из отчёта RentalGames; повышенный тариф уже учтён в их количестве.</p>`;
  const q=selector=>root.querySelector(selector),qa=selector=>[...root.querySelectorAll(selector)];
  const settings={account:'',game:'',cut:'game',mode:'income',group:'account',grain:null,expanded:false,query:'',sort:'impact',page:0};
  let model,hidden=false,lastMode,lastHidden,trend,chartWidth=0;
  const pressed=(selector,key)=>qa(selector).forEach(button=>button.setAttribute('aria-pressed',String(Object.values(button.dataset)[0]===key)));
  const syncOptions=(select,html,value)=>{if(select.innerHTML!==html)select.innerHTML=html;select.value=value;};
  function resetLibrary(){settings.expanded=false;settings.query='';settings.page=0;settings.sort='impact';q('.ga-query').value='';}
  function refresh(){
    const mode=period(),privacy=privateMode();
    if(mode!==lastMode||privacy!==lastHidden){resetLibrary();if(mode!==lastMode)settings.grain=null;lastMode=mode;lastHidden=privacy;}
    hidden=privacy;
    model=buildAnalytics(sessions(),mode,settings);
    // Восстановление/удаление может удалить ранее выбранный фильтр.
    let invalid=false;
    for(const cut of ['account','game']){
      if(settings[cut]&&!model.options[cut].some(item=>item.key===settings[cut])){settings[cut]='';invalid=true;}
      syncOptions(q('[data-ga-filter="'+cut+'"]'),option('',cut==='account'?'Все аккаунты':'Все игры')+
        model.options[cut].map(item=>option(item.key,item.name)).join(''),settings[cut]);
    }
    if(invalid){resetLibrary();model=buildAnalytics(sessions(),mode,settings);}
    q('.ga-reset').hidden=!settings.account&&!settings.game;
    if(!grainOptions(model).includes(settings.grain))settings.grain=defaultGrain(model);
    q('#ga-comparison-title').textContent=direction(model.period.compare,hidden);
    q('.ga-dates').textContent=(model.period.compare?rangeLabel(model.priorRange)+' → ':'')+rangeLabel(model.range);
    q('.ga-summary').innerHTML=comparisonSummary(model,hidden);
    q('.ga-explain').textContent=explain(model.now,model.before,model.period.compare,hidden);
    const cents=value=>Math.round(value*100);
    q('.ga-rounding').hidden=hidden||!model.period.compare||cents(model.now.income-model.before.income)===cents(model.now.income)-cents(model.before.income);
    renderLibrary();renderChart();
  }
  function renderLibrary(){
    const compare=model.period.compare,cut=settings.cut,items=model.groups[cut],large=items.length>5;
    if(!large)settings.expanded=false;
    const page=contributionPage(items,{...settings,compare,hidden});
    settings.page=page.page;settings.sort=page.sort;
    q('.ga-contribution-title').textContent=compare?'Вклад в изменение':'За период';
    pressed('[data-ga-cut]',cut);
    q('.ga-library-top').hidden=!large;q('.ga-library-search').hidden=!settings.expanded;
    q('.ga-library-caption').textContent=settings.expanded?'Все '+groupLabels[cut]+' · '+items.length:compare?'5 крупнейших изменений':hidden?'Топ-5 по сессиям':'Топ-5 по начислениям';
    q('.ga-library-toggle').textContent=settings.expanded?'Свернуть':'Все '+groupLabels[cut]+' · '+items.length;
    q('.ga-library-toggle').setAttribute('aria-expanded',String(settings.expanded));
    q('.ga-query').placeholder=cut==='game'?'Найти игру':'Найти аккаунт';
    syncOptions(q('.ga-sort'),page.allowed.map(key=>option(key,sortLabels[key])).join(''),settings.sort);
    q('.ga-count').textContent=page.matched?(page.page*page.size+1)+'–'+(page.page*page.size+page.visible.length)+' из '+page.matched:'Нет совпадений';
    q('.ga-prev').disabled=page.page===0;q('.ga-next').disabled=page.page===page.lastPage;
    q('.ga-list').innerHTML=contributionRowsHtml(model,cut,page,hidden);
    const rest=q('.ga-rest');rest.hidden=!large||settings.expanded;
    rest.querySelector('span').textContent='Остальные ('+(items.length-page.visible.length)+')';
    rest.querySelector('b').textContent=compare?signed(page.remainder,hidden?fmt:money):(hidden?fmt:money)(page.remainder);
    if(settings[cut])qa('[data-ga-focus]').forEach(button=>{if(button.dataset.gaFocus===settings[cut])button.textContent='Снять фильтр';});
  }
  function drawRing(){
    const parts=incomeShares(model,settings.group),ring=q('.ga-ring svg'),legend=q('.ga-legend');let start=0;
    ring.innerHTML=parts.map((p,i)=>{
      const length=p.share*100,gap=parts.length===1?0:Math.min(.6,length*.15);
      const arc='<circle cx="100" cy="100" r="80" fill="none" stroke="var(--text)" stroke-opacity="'+(1-.145*i)+'" stroke-width="23" pathLength="100" stroke-dasharray="'+Math.max(0,length-gap)+' '+(100-length+gap)+'" stroke-dashoffset="'+(-start-gap/2)+'" transform="rotate(-90 100 100)"/>';
      start+=length;return arc;
    }).join('');
    legend.innerHTML=parts.map((p,i)=>'<button type="button" data-ga-segment="'+i+'"><i style="opacity:'+(1-.145*i)+'" aria-hidden="true"></i><span>'+escapeHtml(p.name)+'</span><b>'+money(p.income)+'</b><small>'+percent(p.share*100)+'</small></button>').join('');
    function select(i){
      const p=parts[i];if(!p)return;
      q('.ga-ring strong').textContent=percent(p.share*100);q('.ga-ring span').textContent=p.name;
      [...legend.children].forEach((button,j)=>button.setAttribute('aria-pressed',String(i===j)));
      [...ring.children].forEach((arc,j)=>arc.setAttribute('stroke-width',i===j?'30':'23'));
    }
    [...legend.children].forEach((button,i)=>button.onclick=()=>select(i));
    [...ring.children].forEach((arc,i)=>arc.addEventListener('click',()=>select(i)));
    select(0);
  }
  function drawTrend(){
    const holder=q('.ga-trend');
    if(holder.hidden||!root.classList.contains('active'))return;
    if(holder.clientWidth>0){chartWidth=holder.clientWidth;mountAnalyticsTrend(holder,trend,settings.mode);}
  }
  function renderChart(){
    const share=settings.mode==='share',minutes=settings.mode==='minutes',compare=model.period.compare,empty=!model.now.count&&!model.before.count;
    root.dataset.gaMode=settings.mode;pressed('[data-ga-mode]',settings.mode);
    syncOptions(q('.ga-grain'),grainOptions(model).map(key=>option(key,grainLabels[key])).join(''),settings.grain);
    q('.ga-grain').hidden=share;q('.ga-group').hidden=!share;q('.ga-group').value=settings.group;
    trend=buildAnalyticsTrend(model,settings.grain);
    q('.ga-total').textContent=hidden?'••••':minutes?fmt(model.now.minutes)+' мин':money(model.now.income);
    const blocked=hidden||empty||share&&!model.now.count;
    q('.ga-key').hidden=blocked||share||!compare;
    q('.ga-key').innerHTML=q('.ga-key').hidden?'':'<span>'+escapeHtml(rangeLabel(model.range))+'</span><span>'+escapeHtml(rangeLabel(model.priorRange))+'</span>';
    q('.ga-trend').hidden=blocked||share;q('.ga-donut').hidden=blocked||!share;q('.ga-empty').hidden=!blocked;
    q('.ga-empty').textContent=hidden?'Финансовые показатели скрыты':empty?'Нет записей по выбранным фильтрам':'Нет начислений в текущем периоде';
    q('.ga-trend').replaceChildren();q('.ga-ring svg').replaceChildren();q('.ga-legend').replaceChildren();
    q('.ga-ring strong').textContent='';q('.ga-ring span').textContent='';
    if(!blocked){if(share)drawRing();else drawTrend();}
    const now=model.now,n=trend.current.length,mean=n?now.income/n:null,maxIncome=trend.current.reduce((max,p)=>Math.max(max,p.income),0);
    const maxCount=trend.current.reduce((max,p)=>Math.max(max,p.count),0),grain=grainNames[trend.grain];
    const cash=v=>hidden?'•••• ₽':v===null?'—':money(v);
    const time=v=>hidden?'••••':v===null?'—':fmt(v)+' мин';
    const stat=(title,total,pairs)=>'<article class="card"><h2>'+title+'</h2><strong>'+total+'</strong><dl>'+pairs.map(([label,value])=>'<div><dt>'+label+'</dt><dd>'+value+'</dd></div>').join('')+'</dl></article>';
    q('.ga-stats-grid').innerHTML=stat('Начисления',cash(now.income),[['В среднем за '+grain,cash(mean)],['Макс. за '+grain,cash(maxIncome)]])+
      stat('Сессии',fmt(now.count),[['В среднем за '+grain,n?fmt(now.count/n):'—'],['Макс. за '+grain,fmt(maxCount)]])+
      stat('Длительность',time(now.minutes),[['В среднем за сессию',time(now.average)],['Самая долгая сессия',time(now.count?now.maxMinutes:null)]])+
      stat('Аккаунты и игры',fmt(now.accounts)+' акк.',[['Уникальных игр',fmt(now.games)],['Дней с сессиями',fmt(now.activeDays)+' из '+fmt(model.days)]]);
  }
  qa('[data-ga-filter]').forEach(select=>select.addEventListener('change',()=>{settings[select.dataset.gaFilter]=select.value;resetLibrary();refresh();}));
  q('.ga-reset').addEventListener('click',()=>{settings.account=settings.game='';resetLibrary();refresh();});
  qa('[data-ga-cut]').forEach(button=>button.onclick=()=>{settings.cut=button.dataset.gaCut;resetLibrary();renderLibrary();});
  function toggleLibrary(){settings.expanded=!settings.expanded;settings.page=0;settings.query='';q('.ga-query').value='';renderLibrary();}
  q('.ga-library-toggle').onclick=toggleLibrary;
  q('.ga-rest').onclick=()=>{toggleLibrary();q('.ga-query').focus();};
  q('.ga-query').oninput=event=>{settings.query=event.target.value;settings.page=0;renderLibrary();};
  q('.ga-sort').onchange=event=>{settings.sort=event.target.value;settings.page=0;renderLibrary();};
  q('.ga-prev').onclick=()=>{settings.page--;renderLibrary();};
  q('.ga-next').onclick=()=>{settings.page++;renderLibrary();};
  q('.ga-list').addEventListener('click',event=>{
    const button=event.target.closest('[data-ga-focus]');if(!button)return;
    const cut=settings.cut;settings[cut]=settings[cut]===button.dataset.gaFocus?'':button.dataset.gaFocus;
    settings.mode='income';resetLibrary();refresh();
    if(!hidden){const tab=q('[data-ga-mode="income"]');tab.focus({preventScroll:true});q('.ga-panel').scrollIntoView({block:'nearest'});}else q('[data-ga-filter="'+cut+'"]').focus();
  });
  qa('[data-ga-mode]').forEach(button=>button.onclick=()=>{settings.mode=button.dataset.gaMode;renderChart();});
  q('.ga-grain').onchange=event=>{settings.grain=event.target.value;renderChart();};
  q('.ga-group').onchange=event=>{settings.group=event.target.value;renderChart();};
  new ResizeObserver(()=>{if(model&&!q('.ga-trend').hidden&&q('.ga-trend').clientWidth!==chartWidth)drawTrend();}).observe(q('.ga-panel'));
  function scopeAccount(name){settings.account=core.accountKey(name);settings.game='';settings.mode='income';settings.cut='game';resetLibrary();}
  return {refresh,scopeAccount};
}
