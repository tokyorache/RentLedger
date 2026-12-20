import core from '../core.js';
import { state } from '../store.js';
import { money, escapeHtml } from '../ui.js';

const { RUB_PER_MINUTE, normalizeAccount, accountKey, formatDateTime } = core;

export function renderHistory() {
  const target=document.getElementById('historyFeed');
  if(!target) return;
  const accountSelect=document.getElementById('historyAccount');
  const currentAccount=accountSelect?.value||'all';
  const accountDisplay=new Map(); for(const x of state.sessions){const k=accountKey(x.account);if(k&&!accountDisplay.has(k))accountDisplay.set(k,normalizeAccount(x.account));}
  const accounts=[...accountDisplay.values()].sort((a,b)=>a.localeCompare(b,'ru'));
  const options='<option value="all">Все аккаунты</option>'+accounts.map(x=>'<option value="'+escapeHtml(x)+'">'+escapeHtml(x)+'</option>').join('');
  if(accountSelect && accountSelect.dataset.options!==options){
    accountSelect.innerHTML=options; accountSelect.dataset.options=options;
    if(accounts.includes(currentAccount)) accountSelect.value=currentAccount;
  }
  const query=(document.getElementById('historySearch')?.value||'').trim().toLocaleLowerCase('ru-RU');
  const type=document.getElementById('historyType')?.value||'all';
  const account=accountSelect?.value||'all';
  const from=document.getElementById('historyFrom')?.value||'';
  const to=document.getElementById('historyTo')?.value||'';
  const sort=document.getElementById('historySort')?.value||'new';
  const records=[
    ...state.sessions.map(x=>({kind:'session',date:x.startedAt,account:normalizeAccount(x.account)||'',game:x.game||'',description:'Сессия · '+(x.game||''),minutes:Number(x.duration)||0,amount:(Number(x.duration)||0)*RUB_PER_MINUTE,source:x})),
    ...state.finance.map(x=>({kind:'finance',date:x.timestamp||'',account:'',game:'',description:x.description||'Финансовая операция',minutes:null,amount:x.amount,source:x}))
  ].filter(x=>{
    if(type!=='all'&&x.kind!==type)return false;
    if(account!=='all'&&accountKey(x.account)!==accountKey(account))return false;
    const day=String(x.date).slice(0,10);
    if(from&&day<from)return false;
    if(to&&day>to)return false;
    const hay=[x.date,x.account,x.game,x.description,formatDateTime(x.date)].join(' ').toLocaleLowerCase('ru-RU');
    return !query||hay.includes(query);
  }).sort((a,b)=>sort==='old'?a.date.localeCompare(b.date):b.date.localeCompare(a.date));
  const count=document.getElementById('historyCount');
  const breakdown=document.getElementById('historyBreakdown');
  if(count)count.textContent=records.length.toLocaleString('ru-RU')+' записей';
  if(breakdown)breakdown.textContent=records.filter(x=>x.kind==='session').length+' сессий · '+records.filter(x=>x.kind==='finance').length+' финансовых операций';
  if(!records.length){target.innerHTML='<div class="empty">По выбранным фильтрам записей нет.</div>';return;}
  const historyRows=records.map(x=>{
    if(x.kind==='session')return '<tr><td>'+escapeHtml(formatDateTime(x.date))+'</td><td><span class="history-type">Сессия</span></td><td>'+escapeHtml(x.account)+'</td><td>'+escapeHtml(x.game)+'</td><td>'+x.minutes.toLocaleString('ru-RU',{maximumFractionDigits:1})+'</td><td>'+money(x.amount)+'</td></tr>';
    const f=x.source;
    return '<tr><td>'+escapeHtml(formatDateTime(x.date))+'</td><td><span class="history-type">Финансы</span></td><td>'+escapeHtml(x.description)+'</td><td>—</td><td>'+escapeHtml(f.quantityRaw||'—')+'</td><td>'+escapeHtml(f.amountRaw||'—')+'</td></tr>';
  }).join('');
  const historyCards=records.map(x=>{
    const finance=x.kind==='finance',f=x.source;
    return '<article class="mobile-record-card"><div class="mobile-record-date">'+escapeHtml(formatDateTime(x.date))+'</div><div class="mobile-record-field"><span>Тип</span><strong>'+(finance?'Финансовая операция':'Сессия')+'</strong></div><div class="mobile-record-field"><span>'+(finance?'Операция':'Аккаунт')+'</span><strong>'+escapeHtml(finance?x.description:x.account)+'</strong></div>'+(finance?'':'<div class="mobile-record-field"><span>Игра</span><strong>'+escapeHtml(x.game)+'</strong></div>')+'<div class="mobile-record-stats"><span><small>'+(finance?'Количество':'Минуты')+'</small><strong>'+escapeHtml(finance?(f.quantityRaw||'—'):x.minutes.toLocaleString('ru-RU',{maximumFractionDigits:1}))+'</strong></span><span><small>'+(finance?'Сумма':'Доход')+'</small><strong>'+escapeHtml(finance?(f.amountRaw||'—'):money(x.amount))+'</strong></span></div></article>';
  }).join('');
  target.innerHTML='<div class="tablewrap desktop-history-table" tabindex="0"><table class="session-table"><thead><tr><th>Дата и время</th><th>Тип</th><th>Аккаунт / операция</th><th>Игра</th><th>Минуты</th><th>Сумма / доход</th></tr></thead><tbody>'+historyRows+'</tbody></table></div><div class="mobile-history-cards">'+historyCards+'</div>';
}