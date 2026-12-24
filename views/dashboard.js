import core from '../core.js?v=8';
import { state } from '../store.js?v=6';
import { money, usdMoney, escapeHtml, pluralRu, emptyState } from '../ui.js';
import { renderDashboardTrendSvg } from '../charts.js?v=3';
import { groupBy, displayMap, classifyFinanceOperation } from '../selectors.js?v=7';

const {
  RUB_PER_MINUTE, normalizeAccount, accountKey, normalizeGame, gameKey,
  parseDateTime, getPeriodRange, isInPeriod, isInPreviousPeriod, dayKey, monthKey
} = core;

export function renderDashboard(){
 const sessionsData=state.sessions, financeData=state.finance;
 const hasData=sessionsData.length>0||financeData.length>0;
 const onboarding=document.getElementById('dashboardOnboarding');
 if(onboarding)onboarding.hidden=hasData;
 document.querySelectorAll('#dashboard .dashboard-kpis, #dashboard > .content, #dashboard > .lower').forEach(el=>{el.hidden=!hasData;});
 if(!hasData)return;
 const accountDisplay=displayMap(sessionsData,x=>accountKey(x.account),x=>normalizeAccount(x.account));
 const gameDisplay=displayMap(sessionsData,x=>gameKey(x.game),x=>normalizeGame(x.game));
 const mode=document.getElementById('globalPeriod')?.value||'30d';
 const metricMode=document.getElementById('dashboardMetric')?.value||'income';
 const now=new Date();
 const period=getPeriodRange(mode,now);
 const validDate=x=>parseDateTime(x.startedAt);
 const sessions=mode==='all'?sessionsData.filter(x=>validDate(x)):sessionsData.filter(x=>isInPeriod(x.startedAt,period));
 const previous=period.compare?sessionsData.filter(x=>isInPreviousPeriod(x.startedAt,period)):[];
 const mins=sessions.reduce((s,x)=>s+Number(x.duration||0),0),income=mins*RUB_PER_MINUTE;
 const prevMins=previous.reduce((s,x)=>s+Number(x.duration||0),0),prevIncome=prevMins*RUB_PER_MINUTE;
 const periodFinance=financeData.filter(x=>isInPeriod(x.timestamp,period));
 const currentPayouts=periodFinance.filter(x=>classifyFinanceOperation(x).kind==='card');
 const currentPayoutSum=currentPayouts.reduce((s,x)=>s+Number(x.amount||0),0);
 const currentSteamUsd=periodFinance.reduce((s,x)=>{const operation=classifyFinanceOperation(x);return operation.kind==='steam'?s+operation.amount:s;},0);
 const k=document.querySelectorAll('#dashboard .dashboard-kpis .metric');
 if(k.length>=4){
  k[0].textContent=money(income);
  const payoutParts=[];if(currentPayouts.length)payoutParts.push(money(currentPayoutSum));if(currentSteamUsd)payoutParts.push(usdMoney(currentSteamUsd));
  k[1].textContent=payoutParts.length?payoutParts.join(' + '):(financeData.length?money(0):'Нет данных');
  k[2].textContent=mins.toLocaleString('ru-RU',{maximumFractionDigits:1});
  k[3].textContent=sessions.length.toLocaleString('ru-RU');
 }
 const delta=(id,current,prior)=>{
  const el=document.getElementById(id);if(!el)return;
  el.className='delta '+(!period.compare?'neutral':current>prior?'up':current<prior?'down':'neutral');
  if(!period.compare){el.textContent='Сравнение периодов отключено';return;}
  if(prior===0){el.textContent=current===0?'Без изменений':'Нет данных в предыдущем периоде';return;}
  const pct=(current-prior)/prior*100,sign=pct>0?'+':'';
  el.textContent=sign+pct.toLocaleString('ru-RU',{maximumFractionDigits:1})+'% к предыдущему периоду';
 };
 delta('incomeDelta',income,prevIncome);delta('minutesDelta',mins,prevMins);delta('sessionsDelta',sessions.length,previous.length);
 const dailyMode=mode==='30d'||mode==='month';
 const aggregate=list=>{const out=new Map();list.forEach(x=>{const d=validDate(x);if(!d)return;const id=dailyMode?dayKey(d):monthKey(d),v=out.get(id)||{income:0,minutes:0,sessions:0};v.minutes+=Number(x.duration||0);v.income+=Number(x.duration||0)*RUB_PER_MINUTE;v.sessions++;out.set(id,v);});return out;};
 const buckets=aggregate(sessions),priorBuckets=aggregate(previous),keys=[];
 if(dailyMode){for(let d=new Date(period.start);d<period.end;d.setDate(d.getDate()+1))keys.push(dayKey(d));}
 else if(mode==='year'){for(let i=0;i<12;i++){const d=new Date(period.start.getFullYear(),period.start.getMonth()+i,1);keys.push(monthKey(d));}}
 else {const ds=sessions.map(validDate).filter(Boolean);if(ds.length){const first=ds.reduce((a,b)=>a<b?a:b),last=ds.reduce((a,b)=>a>b?a:b),d=new Date(first.getFullYear(),first.getMonth(),1),end=new Date(last.getFullYear(),last.getMonth(),1);while(d<=end){keys.push(monthKey(d));d.setMonth(d.getMonth()+1);}}}
 const title=metricMode==='income'?'Начислено':metricMode==='minutes'?'Минуты':'Сессии',unit=metricMode==='income'?'₽':metricMode==='minutes'?'мин.':'сессий';
 const periodLabel=mode==='month'?'Текущий месяц':mode==='30d'?'Последние 30 дней':mode==='year'?'Последние 12 месяцев':'За всё время';
 document.getElementById('chartSubtitle').textContent=title+' · '+(dailyMode?'по дням':'по месяцам')+' · '+unit;
 document.getElementById('chartRangeSummary').textContent=periodLabel+' · '+sessions.length+' '+pluralRu(sessions.length,['сессия','сессии','сессий']);
 const data=keys.map(id=>({id,label:dailyMode?id.slice(8,10)+'.'+id.slice(5,7):id.slice(5,7)+'.'+id.slice(2,4),value:(buckets.get(id)||{income:0,minutes:0,sessions:0})[metricMode]}));
 const previousKeyAt=i=>{
  if(mode==='30d'){const d=new Date(period.previousStart);d.setDate(d.getDate()+i);return dayKey(d);}
  if(mode==='month'){const d=new Date(period.previousStart);d.setDate(d.getDate()+i);return d<period.previousEnd?dayKey(d):null;}
  if(mode==='year'){return monthKey(new Date(period.previousStart.getFullYear(),period.previousStart.getMonth()+i,1));}
  return null;
 };
 const priorValues=keys.map((id,i)=>{if(!period.compare)return 0;const pk=previousKeyAt(i);return pk?(priorBuckets.get(pk)||{income:0,minutes:0,sessions:0})[metricMode]:0;});
 const legend=document.getElementById('chartLegend'),chart=document.getElementById('dashboardChart');
 if(chart)chart.innerHTML=(sessions.length||previous.length)?renderDashboardTrendSvg(data,'Динамика: '+title,'dashboardFill',metricMode,period.compare?priorValues:null):'<div class="empty trend-empty">'+emptyState('Нет сессий за выбранный период','Измените период или импортируйте сессии.')+'</div>';
 if(chart){const svg=chart.querySelector('svg');if(svg)svg.setAttribute('aria-describedby','chartRangeSummary chartPeakSummary dashboardChartDescription');}
 const chartDescription=document.getElementById('dashboardChartDescription');
 if(chartDescription)chartDescription.textContent=(sessions.length||previous.length)?title+' по '+(dailyMode?'дням':'месяцам')+': '+data.map(d=>d.label+' — '+(metricMode==='income'?money(d.value):d.value.toLocaleString('ru-RU',{maximumFractionDigits:1})+' '+unit)).join('; '):'';
 if(legend)legend.innerHTML=(sessions.length||previous.length)?'<span class="legend-item"><i class="legend-swatch"></i>Текущий период</span>'+(period.compare?'<span class="legend-item"><i class="legend-swatch prior"></i>Предыдущий период</span>':''):'';
 const peak=data.reduce((a,b)=>b.value>a.value?b:a,{value:0});document.getElementById('chartPeakSummary').innerHTML=peak.value?'Пик: <strong>'+escapeHtml(peak.label)+' · '+(metricMode==='income'?money(peak.value):peak.value.toLocaleString('ru-RU',{maximumFractionDigits:1})+' '+unit)+'</strong>':'';
 const rank=(group,field)=>[...group].map(([name,rows])=>({name,value:rows.reduce((s,x)=>s+Number(x.duration||0),0)*(field==='income'?RUB_PER_MINUTE:1)})).sort((a,b)=>b.value-a.value).slice(0,5);
 const draw=(items,field)=>items.length?items.map(x=>'<div class="rank-row"><span class="rank-name" title="'+escapeHtml(x.name)+'">'+escapeHtml(x.name)+'</span><span class="rank-value">'+(field==='income'?money(x.value):x.value.toLocaleString('ru-RU',{maximumFractionDigits:1})+' мин.')+'</span><div class="rank-track"><span style="width:'+Math.max(3,x.value/Math.max(1,items[0].value)*100)+'%"></span></div></div>').join(''):'<div class="empty">'+emptyState('Нет данных за этот период','Измените период или импортируйте сессии.')+'</div>';
 const topAccountGroups=rank(groupBy(sessions,x=>accountKey(x.account)),'income').map(x=>({...x,name:accountDisplay.get(x.name)||x.name}));
 const topGameGroups=rank(groupBy(sessions,x=>gameKey(x.game)),'minutes').map(x=>({...x,name:gameDisplay.get(x.name)||x.name}));
 document.getElementById('topAccounts').innerHTML=draw(topAccountGroups,'income');document.getElementById('topGames').innerHTML=draw(topGameGroups,'minutes');
}
