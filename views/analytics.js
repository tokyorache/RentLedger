import core from '../core.js?v=12';
import {activityStats,buildAnalytics,contributionPage,contributionValue,contributionDelta,grainOptions,defaultGrain,buildAnalyticsTrend,incomeShares} from './comparison.js?v=5';
import {escapeHtml,money} from '../ui.js?v=2';
import {mountAnalyticsTrend,number,rangeLabel} from './analytics-chart.js?v=2';

const fmt=number;
const signed=(value,format)=>{const formatted=format(Math.abs(value));return (formatted===format(0)?'':value>0?'+':value<0?'−':'')+formatted;};
const tone=(delta)=>delta===0?'neutral':delta>0?'positive':'negative';
const direction=(compare)=>compare?('Изменение начислений'):('Начисления за период');
const percent=n=>fmt(n)+'%';
const groupLabels={game:'игры',account:'аккаунты'};
const sortLabels={impact:'По величине изменения',up:'Сначала рост',down:'Сначала снижение',amount:'По начислениям',sessions:'По сессиям',az:'По названию'};
const grainLabels={day:'По дням',week:'По 7 дням',month:'По месяцам',year:'По годам'};
const arrow='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
const option=(key,name)=>'<option value="'+escapeHtml(key)+'">'+escapeHtml(name)+'</option>';

const comparable=model=>model.period.compare&&model.before.count>0;
const column=(label,value,detail,style='neutral')=>
  '<div><span>'+label+'</span><strong class="ga-'+style+'">'+value+'</strong><span>'+detail+'</span></div>';

export function comparisonSummary(model){
  const {now,before,period,range,priorRange}=model;
  const format=money,a=contributionValue(now),b=contributionValue(before);
  if(!comparable(model)){
    const note=!now.count?'Нет записей по выбранным фильтрам':period.compare?'В предыдущем периоде нет записей':'';
    return (now.count?'<strong>'+format(a)+'</strong>':'')+'<span>'+rangeLabel(range)+'</span>'+(note?'<span>'+note+'</span>':'');
  }
  const delta=a-b,style=tone(format(Math.abs(delta))===format(0)?0:delta);
  return '<strong class="ga-'+style+'">'+signed(delta,format)+'</strong>'+
    (b?'<b class="ga-'+style+'">'+signed(delta/b*100,percent)+'</b>':'')+
    '<div class="ga-pair">'+column('Предыдущий период',format(b),rangeLabel(priorRange))+
    column('Текущий период',format(a),rangeLabel(range))+'</div>'+
    (!now.count?'<span>В текущем периоде нет записей</span>':'');
}
function changes({now,before}){
  const count=now.count-before.count,avg=now.count?now.average-before.average:null;
  return '<h3>Что изменилось</h3><div class="ga-pair">'+
    column('Сессии',signed(count,fmt),fmt(before.count)+' → '+fmt(now.count),tone(count,false))+
    column('В среднем за сессию',avg===null?'—':signed(avg,fmt)+' мин',
      fmt(before.average)+' → '+(avg===null?'—':fmt(now.average)+' мин'),tone(avg===null||fmt(Math.abs(avg))==='0'?0:avg,false))+'</div>';
}
export function activityHtml(model){
  const {now,days}=model,{buckets,best,peak,mean}=activityStats(model);
  const metric=(value,label)=>'<div><strong>'+value+'</strong><span>'+label+'</span></div>';
  const row=(label,value)=>'<div><dt>'+label+'</dt><dd>'+value+'</dd></div>';
  const dates=buckets.length?[buckets[0].start,...(buckets.length>3?[buckets[Math.floor(buckets.length/2)].start]:[]),...(days>1?[new Date(+model.range.end-1)]:[])]:[];
  const label=b=>rangeLabel(b)+' · Сессии '+fmt(b.count)+(' · '+fmt(b.minutes)+' мин · '+money(b.income));
  return '<h3>Активность</h3><div class="ga-metrics">'+
    metric(fmt(now.activeDays)+'<small> / '+fmt(days)+'</small>','Активные дни')+metric(fmt(now.games),'Игры')+metric(fmt(now.accounts),'Аккаунты')+'</div>'+
    '<div class="ga-calendar">'+buckets.map(b=>'<button type="button" class="'+(b.count?'ga-recorded':'')+'" aria-label="'+label(b)+'"></button>').join('')+'</div>'+
    '<div class="ga-scale">'+dates.map(start=>'<span>'+rangeLabel({start,end:new Date(+start+1)})+'</span>').join('')+'</div>'+
    '<div class="ga-readout" role="status">Светлые деления — есть записи. Пробелы в истории не означают простой.</div>'+
    '<h3>Показатели периода</h3><dl>'+
    (row('Лучший день'+(best?'<small>'+rangeLabel(best)+'</small>':''),best?money(best.income):'—'))+
    row('Сессий в среднем за день',mean===null?'—':fmt(mean))+row('Макс. сессий за день',fmt(peak))+
    (row('Макс. минут за сессию',now.count?fmt(now.maxMinutes)+' мин':'—'))+'</dl>';
}
export function contributionRowsHtml(model,cut,page){
  const compare=comparable(model),format=money,total=contributionValue(model.now);
  const amplitude=model.groups[cut].reduce((max,item)=>Math.max(max,Math.abs(contributionDelta(item))),1e-10);
  const detail=(label,old,current)=>'<div><span>'+label+'</span><b>'+(compare?old+' → ':'')+current+'</b></div>';
  const duration=stat=>stat.average===null?'—':fmt(stat.average)+' мин';
  if(!page.visible.length)return '<p class="ga-empty-list">'+(page.total?'Нет совпадений':'Нет записей по выбранным фильтрам')+'</p>';
  return '<div class="ga-cols"><span>'+(cut==='game'?'Игра':'Аккаунт')+'</span><span>'+(compare?'Изменение':'Начислено')+'</span></div>'+
    page.visible.map(item=>{
      const a=item.active,b=item.prior,delta=contributionDelta(item),v=contributionValue(a);
      const share=total>0?v/total*100:0,w=compare?50*Math.abs(delta)/amplitude:share;
      const left=compare?(delta<0?50-w:50):0;
      return '<details class="ga-item"><summary><span class="ga-name">'+escapeHtml(item.name)+'</span><span class="ga-change ga-'+tone(compare&&format(Math.abs(delta))!==format(0)?delta:0)+'"><i class="'+(compare?'ga-axis':'ga-share-track')+'" aria-hidden="true"><em style="left:'+left+'%;width:'+w+'%"></em></i><b>'+(compare?signed(delta,format):format(v))+'</b></span></summary>'+
        '<div class="ga-extra">'+(detail('Начисления',money(b.income),money(a.income)))+
        detail('Сессии',fmt(b.count),fmt(a.count))+(detail('В среднем за сессию',duration(b),duration(a))+detail('Всего минут',fmt(b.minutes),fmt(a.minutes)))+
        '<button type="button" class="ga-button ga-focus" data-ga-focus="'+escapeHtml(item.key)+'">'+('Показать на графике')+'</button></div></details>';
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
          <label class="ga-grain-label"><span aria-hidden="true"></span>${arrow}<select aria-label="Детализация" class="ga-grain"></select></label>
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
        <div class="ga-pager"><span class="ga-count" aria-live="polite"></span><button class="ga-button ga-prev" type="button" aria-label="Предыдущая страница">${arrow}</button><button class="ga-button ga-next" type="button" aria-label="Следующая страница">${arrow}</button></div>
      </div>
      <div class="ga-list"></div>
      <button type="button" class="ga-button ga-rest" hidden><span></span><b></b>${arrow}</button>
    </section>
    </div>
    <details class="card ga-stats"><summary>Расширенная статистика${arrow}</summary>
      <div class="ga-dates"></div>
      <div class="ga-stats-grid"><div class="ga-activity"></div>
      <div class="ga-distribution"><h3>Доход по играм</h3><p class="ga-note">Доля в начислениях за период</p>
      <div class="ga-donut" hidden><div class="ga-ring"><svg viewBox="0 0 200 200" aria-hidden="true"></svg><div><strong></strong><span></span></div></div><div class="ga-legend" role="group" aria-label="Выбрать долю"></div></div>
      </div></div>
    </details>`;
  const q=selector=>root.querySelector(selector),qa=selector=>[...root.querySelectorAll(selector)];
  const settings={account:'',game:'',cut:'game',mode:'income',grain:null,expanded:false,query:'',sort:'impact',page:0};
  let model,lastMode,trend,chartWidth=0;
  const pressed=(selector,key)=>qa(selector).forEach(button=>button.setAttribute('aria-pressed',String(Object.values(button.dataset)[0]===key)));
  const syncOptions=(select,html,value)=>{if(select.innerHTML!==html)select.innerHTML=html;select.value=value;};
  function resetLibrary(){settings.expanded=false;settings.query='';settings.page=0;settings.sort='impact';q('.ga-query').value='';}
  function refresh(){
    const mode=period();
    if(mode!==lastMode){resetLibrary();if(mode!==lastMode)settings.grain=null;lastMode=mode;}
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
    q('#ga-comparison-title').textContent=direction(comparable(model));
    q('.ga-dates').textContent=rangeLabel(model.range);
    q('.ga-summary').innerHTML=comparisonSummary(model);
    q('.ga-changes').hidden=!comparable(model);
    q('.ga-changes').innerHTML=comparable(model)?changes(model):'';
    q('.ga-activity').innerHTML=activityHtml(model);
    drawRing();
    const cents=value=>Math.round(value*100);
    q('.ga-rounding').hidden=!model.period.compare||cents(model.now.income-model.before.income)===cents(model.now.income)-cents(model.before.income);
    renderLibrary();renderChart();
  }
  function renderLibrary(){
    const compare=comparable(model),cut=settings.cut,items=model.groups[cut],large=items.length>5;
    if(!large)settings.expanded=false;
    const page=contributionPage(items,{...settings,compare});
    settings.page=page.page;settings.sort=page.sort;
    q('.ga-contribution-title').textContent=compare?'Вклад в изменение':'Рейтинг по начислениям';
    pressed('[data-ga-cut]',cut);
    q('.ga-library-top').hidden=!large;q('.ga-library-search').hidden=!settings.expanded;
    q('.ga-library-caption').textContent=settings.expanded?'Все '+groupLabels[cut]+' · '+items.length:compare?'5 крупнейших изменений':'Топ-5 по начислениям';
    q('.ga-library-toggle').textContent=settings.expanded?'Свернуть':'Все '+groupLabels[cut]+' · '+items.length;
    q('.ga-library-toggle').insertAdjacentHTML('beforeend',arrow);
    q('.ga-library-toggle').setAttribute('aria-expanded',String(settings.expanded));
    q('.ga-query').placeholder=cut==='game'?'Найти игру':'Найти аккаунт';
    syncOptions(q('.ga-sort'),page.allowed.map(key=>option(key,sortLabels[key])).join(''),settings.sort);
    q('.ga-count').textContent=page.matched?(page.page*page.size+1)+'–'+(page.page*page.size+page.visible.length)+' из '+page.matched:'Нет совпадений';
    q('.ga-prev').disabled=page.page===0;q('.ga-next').disabled=page.page===page.lastPage;
    q('.ga-list').innerHTML=contributionRowsHtml(model,cut,page);
    const rest=q('.ga-rest');rest.hidden=!large||settings.expanded;
    rest.querySelector('span').textContent='Остальные ('+(items.length-page.visible.length)+')';
    rest.querySelector('b').textContent=compare?signed(page.remainder,money):(money)(page.remainder);
    if(settings[cut])qa('[data-ga-focus]').forEach(button=>{if(button.dataset.gaFocus===settings[cut])button.textContent='Снять фильтр';});
  }
  function drawRing(){
    const parts=incomeShares(model,'game'),ring=q('.ga-ring svg'),legend=q('.ga-legend');let start=0;
    q('.ga-distribution').hidden=!parts.length;
    q('.ga-donut').hidden=!parts.length;
    q('.ga-ring strong').textContent=q('.ga-ring span').textContent='';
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
    const blocked=!model.now.count&&!model.before.count;
    q('.ga-panel').hidden=q('.ga-trend').hidden=blocked;
    q('.ga-trend').replaceChildren();
    q('.ga-key').replaceChildren();
    if(blocked)return;
    pressed('[data-ga-mode]',settings.mode);
    syncOptions(q('.ga-grain'),grainOptions(model).map(key=>option(key,grainLabels[key])).join(''),settings.grain);
    q('.ga-grain-label span').textContent=grainLabels[settings.grain];
    trend=buildAnalyticsTrend(model,settings.grain);
    if(!comparable(model))trend.previous=[];
    const key=(range,title)=>{
      const month=range.start.toLocaleDateString('ru-RU',{month:'long'});
      return '<span>'+(model.period.mode==='month'?month[0].toUpperCase()+month.slice(1):title)+'</span>';
    };
    q('.ga-key').innerHTML=comparable(model)?key(model.range,'Текущий период')+key(model.priorRange,'Предыдущий период'):'';
    drawTrend();
  }
  function showActivity(event){
    const button=event.target.closest('.ga-calendar button');
    if(!button)return;
    qa('.ga-calendar button').forEach(b=>b.classList.toggle('ga-selected',b===button));
    q('.ga-readout').textContent=button.getAttribute('aria-label');
  }
  for(const type of ['pointerover','focusin','click'])q('.ga-activity').addEventListener(type,showActivity);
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
    const tab=q('[data-ga-mode="income"]');tab.focus({preventScroll:true});q('.ga-panel').scrollIntoView({block:'nearest'});
  });
  qa('[data-ga-mode]').forEach(button=>button.onclick=()=>{settings.mode=button.dataset.gaMode;renderChart();});
  q('.ga-grain').onchange=event=>{settings.grain=event.target.value;renderChart();};
  new ResizeObserver(()=>{if(model&&!q('.ga-trend').hidden&&q('.ga-trend').clientWidth!==chartWidth)drawTrend();}).observe(q('.ga-panel'));
  function scopeAccount(name){settings.account=core.accountKey(name);settings.game='';settings.mode='income';settings.cut='game';resetLibrary();}
  return {refresh,scopeAccount};
}
