import core from '../core.js?v=12';
import {state,isStorageBlocked} from '../store.js?v=13';
import {showToast} from '../ui.js?v=2';
const {RUB_PER_MINUTE,accountKey,parseDateTime,monthKey}=core;

const MONTH_NAMES = ['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];

export function sessionMonthLabel(key){
 if(key==='no-date') return 'Без даты';
 const [year,month] = String(key).split('-').map(Number);
 if(!year||!month||month<1||month>12) return 'Без даты';
 const name = MONTH_NAMES[month-1];
 return name.charAt(0).toUpperCase()+name.slice(1)+' '+year;
}

export function groupSessionsByMonth(rows){
 const byMonth = new Map();
 for(const row of rows){
  const date = parseDateTime(row.startedAt);
  const key = date ? monthKey(date) : 'no-date';
  let group = byMonth.get(key);
  if(!group){ group = {key,label:sessionMonthLabel(key),sessions:[],minutes:0}; byMonth.set(key,group); }
  group.sessions.push(row);
  group.minutes += Number(row.duration||0);
 }
 return [...byMonth.values()].sort((a,b)=>{
  if(a.key==='no-date') return b.key==='no-date'?0:1;
  if(b.key==='no-date') return -1;
  return b.key.localeCompare(a.key);
 });
}

export function sessionsForExactAccount(rows, account) {
 const key=accountKey(account);
 return (rows||[]).filter(row=>accountKey(row.account)===key);
}
let accountScope=null,accountScopeName='',graphiteSessionView=null;
export function registerGraphiteSessionView(view){graphiteSessionView=view;}
export function scopeSessionsToAccount(account){
 accountScope=accountKey(account);accountScopeName=String(account||accountScope);
 graphiteSessionView?.resetQuery();
}
export function clearAccountScope(){accountScope=null;accountScopeName='';}
export function renderSessions(){
 document.getElementById('clearSessions').disabled=state.sessions.length===0;
 document.getElementById('clearSessionsCount').textContent=state.sessions.length.toLocaleString('ru-RU');
 graphiteSessionView.render(accountScope,accountScopeName);
}

export function csvCell(value) {
  let text = String(value ?? '');
  if (/^\s*'/.test(text)) text = "'" + text;
  if (/^\s*[=+\-@]/.test(text) || /^[\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}
export function buildSessionsCsv(rows) {
  const q = csvCell;
  const table = [['RentLedger CSV','version=1','formula-guard=apostrophe'],['Дата и время','Аккаунт','Игра','Минуты','Начислено, ₽'], ...rows.map(x => [x.startedAt, x.account, x.game, x.duration, (Number(x.duration) * RUB_PER_MINUTE).toFixed(2).replace('.', ',')])];
  return '\uFEFF' + table.map(row => row.map(q).join(';')).join('\r\n');
}
export function exportSessionsCsv(rows){
 if(isStorageBlocked()){showToast('CSV не создан: данные из хранилища прочитаны не полностью. Перезагрузите страницу.', undefined, undefined, 'error');return;}
 const visible=Array.isArray(rows)?rows:state.sessions;if(!visible.length){showToast('Нет сессий для экспорта', undefined, undefined, 'warning');return;}
 const blob=new Blob([buildSessionsCsv(visible)],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download='rg-rentals.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);showToast('CSV-файл подготовлен', undefined, undefined, 'success');
}
let parsedBatch = [];
let checkedBulkText=null;
