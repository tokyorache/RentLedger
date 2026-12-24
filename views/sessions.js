import core from '../core.js?v=8';
import { state, saveSessions, recordImport, recordChange, withStorageLock, isStorageBlocked } from '../store.js?v=6';
import { money, escapeHtml, pluralRu, showToast, setImportCollapsed, importStatsText, importNotice, emptyState } from '../ui.js';
import { emitDataChanged } from '../events.js';

const { RUB_PER_MINUTE, accountKey, parseDateTime, formatDateTime, parseBulk, sessionKey, classifyBatch, monthKey } = core;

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

function monthPageSize(){return typeof window!=='undefined'&&window.matchMedia('(max-width:680px)').matches?30:60;}
const openMonths = new Set();
const monthLimits = new Map();
let monthGroups = new Map();
let accountScope=null;
let accountScopeName='';

const sessionDeleteLabel=x=>'Удалить сессию '+formatDateTime(x.startedAt)+(x.game?', '+x.game:'');

function accountLink(account){ return '<button class="link-button account-link" type="button" data-account-link="'+escapeHtml(account)+'" aria-label="Открыть аккаунт '+escapeHtml(account)+'">'+escapeHtml(account)+'</button>'; }

function sessionRowsHtml(rows){
 const tableRows = rows.map(x=>{
  const minutes = Number(x.duration).toLocaleString('ru-RU',{maximumFractionDigits:1});
  const amount = money(Number(x.duration)*RUB_PER_MINUTE);
  return '<tr><td>'+escapeHtml(formatDateTime(x.startedAt))+'</td><td>'+accountLink(x.account)+'</td><td>'+escapeHtml(x.game)+'</td><td>'+minutes+'</td><td>'+amount+'</td><td><button class="delete-session" data-delete="'+escapeHtml(x.id)+'" type="button" aria-label="'+escapeHtml(sessionDeleteLabel(x))+'">Удалить</button></td></tr>';
 }).join('');
 const cards = rows.map(x=>{
  const minutes = Number(x.duration).toLocaleString('ru-RU',{maximumFractionDigits:1});
  const amount = money(Number(x.duration)*RUB_PER_MINUTE);
  return '<article class="mobile-record-card"><div class="mobile-record-date">'+escapeHtml(formatDateTime(x.startedAt))+'</div><div class="mobile-record-field"><span>Аккаунт</span>'+accountLink(x.account)+'</div><div class="mobile-record-field"><span>Игра</span><strong>'+escapeHtml(x.game)+'</strong></div><div class="mobile-record-stats"><span><small>Минуты</small><strong>'+minutes+'</strong></span><span><small>Начислено</small><strong>'+amount+'</strong></span><button class="delete-session" data-delete="'+escapeHtml(x.id)+'" type="button" aria-label="'+escapeHtml(sessionDeleteLabel(x))+'">Удалить</button></div></article>';
 }).join('');
 return '<div class="tablewrap desktop-session-table" tabindex="0"><table class="session-table"><thead><tr><th>Дата и время</th><th>Аккаунт</th><th>Игра</th><th>Минуты</th><th title="10% комиссия при переносе возвращается при выводе на карту">Начислено</th><th><span class="sr-only">Действия</span></th></tr></thead><tbody>'+tableRows+'</tbody></table></div><div class="mobile-session-cards">'+cards+'</div>';
}

function monthBodyHtml(group){
 const pageSize=monthPageSize();
 const limit = Math.min(group.sessions.length, monthLimits.get(group.key)||pageSize);
 const hidden = group.sessions.length-limit;
 const more = hidden>0 ? '<div class="session-month-more"><span class="sub">Показано '+limit.toLocaleString('ru-RU')+' из '+group.sessions.length.toLocaleString('ru-RU')+'</span><button class="button" data-month-more="'+group.key+'" type="button">Показать ещё '+Math.min(pageSize,hidden).toLocaleString('ru-RU')+'</button></div>' : '';
 return sessionRowsHtml(group.sessions.slice(0,limit))+more;
}

function renderMonthBody(details,group){
 const body = details?.querySelector('.session-month-body');
 if(body&&group) body.innerHTML=monthBodyHtml(group);
}

async function onSessionListClick(event){
 const target = event.target;
 if(!(target instanceof Element)) return;
 const more = target.closest('[data-month-more]');
 if(more){
  const key=more.dataset.monthMore;
  const pageSize=monthPageSize();
  monthLimits.set(key,(monthLimits.get(key)||pageSize)+pageSize);
  const details=more.closest('details.session-month');
  const group=monthGroups.get(key);
  if(details&&group) renderMonthBody(details,group);
  return;
 }
 const btn=target.closest('[data-delete]');
 if(!btn) return;
 const removedIndex=state.sessions.findIndex(x=>String(x.id)===btn.dataset.delete);
 if(removedIndex<0)return;
 const removed=state.sessions[removedIndex];
 const saved=await withStorageLock(()=>{
  state.sessions=state.sessions.filter(x=>String(x.id)!==btn.dataset.delete);
  if(!saveSessions())return false;
  recordChange('delete','Сессия',1);
  return true;
 });
 if(!saved){emitDataChanged();return;}
 emitDataChanged();
 showToast('Сессия удалена','Отменить',async()=>{const restored=await withStorageLock(()=>{state.sessions.splice(Math.min(removedIndex,state.sessions.length),0,removed);if(!saveSessions())return false;recordChange('restore','Сессия',1);return true;});if(restored){emitDataChanged();showToast('Сессия восстановлена', undefined, undefined, 'success');}else emitDataChanged();});
}

function onSessionListToggle(event){
 const details=event.target;
 if(!(details instanceof HTMLDetailsElement)||!details.classList.contains('session-month')) return;
 const key=details.dataset.month;
 if(details.open){
  openMonths.add(key);
  const group=monthGroups.get(key);
  if(group) renderMonthBody(details,group);
 } else {
  openMonths.delete(key);
 }
}

function bindSessionListEvents(holder){
 if(holder.dataset.sessionListBound) return;
 holder.dataset.sessionListBound='1';
 holder.addEventListener('click',onSessionListClick);
 holder.addEventListener('toggle',onSessionListToggle,true);
}


export function sessionsForExactAccount(rows, account) {
 const key=accountKey(account);
 return (rows||[]).filter(row=>accountKey(row.account)===key);
}
function getVisibleSessions(){
 const query=(document.getElementById('sessionSearch')?.value||'').trim().toLocaleLowerCase('ru-RU'),range=document.getElementById('sessionRange')?.value||'all',sort=document.getElementById('sessionSort')?.value||'new',now=new Date();
 const floor=range==='30d'?new Date(now.getFullYear(),now.getMonth(),now.getDate()-29):range==='90d'?new Date(now.getFullYear(),now.getMonth(),now.getDate()-89):null;
 const source=accountScope?sessionsForExactAccount(state.sessions,accountScope):state.sessions;
 return source.filter(x=>{const hay=[x.account,x.game].join(' ').toLocaleLowerCase('ru-RU'),d=parseDateTime(x.startedAt);return(!query||hay.includes(query))&&(!floor||(d&&d>=floor));}).sort((a,b)=>{
  if(sort==='duration')return Number(b.duration)-Number(a.duration);
  if(sort==='account')return String(a.account).localeCompare(String(b.account),'ru');
  if(sort==='game')return String(a.game).localeCompare(String(b.game),'ru');
  return String(b.startedAt||'').localeCompare(String(a.startedAt||''));
 });
}
export function scopeSessionsToAccount(account){
 accountScope=accountKey(account);accountScopeName=String(account||accountScope);
 const search=document.getElementById('sessionSearch');if(search)search.value='';
 const range=document.getElementById('sessionRange');if(range)range.value='all';
}
export function clearAccountScope(){accountScope=null;accountScopeName='';}
export function renderSessions(){
 const rows=getVisibleSessions();
 const minutes=rows.reduce((s,x)=>s+Number(x.duration||0),0);
 document.getElementById('sessionCount').textContent=rows.length.toLocaleString('ru-RU');
 document.getElementById('sessionMinutes').textContent=minutes.toLocaleString('ru-RU',{maximumFractionDigits:1});
 document.getElementById('sessionIncome').textContent=money(minutes*RUB_PER_MINUTE);
 const clearButton=document.getElementById('clearSessions'),clearCount=document.getElementById('clearSessionsCount');
 if(clearButton)clearButton.disabled=state.sessions.length===0;
 if(clearCount)clearCount.textContent=state.sessions.length.toLocaleString('ru-RU');
 const holder=document.getElementById('sessionsTable'),summary=document.getElementById('sessionResultsSummary');
 const query=(document.getElementById('sessionSearch')?.value||'').trim(),range=document.getElementById('sessionRange')?.value||'all';
 const groups=groupSessionsByMonth(rows);
 monthGroups=new Map(groups.map(group=>[group.key,group]));
 if(summary){
  const base=query||range!=='all'||accountScope?'Показано '+rows.length.toLocaleString('ru-RU')+' из '+state.sessions.length.toLocaleString('ru-RU')+' сессий':state.sessions.length.toLocaleString('ru-RU')+' сессий';
  summary.textContent=base+(groups.length?' · '+groups.length+' '+pluralRu(groups.length,['месяц','месяца','месяцев']):'');
 }
 const scopeNode=document.getElementById('sessionAccountScope');
 if(scopeNode){
  scopeNode.hidden=!accountScope;scopeNode.innerHTML=accountScope?'Точный фильтр по аккаунту: '+escapeHtml(accountScopeName)+' · <button class="link-button" type="button" data-clear-account-scope>Сбросить</button>':'';
  if(accountScope)scopeNode.onclick=event=>{if(event.target.closest('[data-clear-account-scope]')){clearAccountScope();renderSessions();}};
 }
 if(!rows.length){
  holder.className='empty';
  holder.innerHTML=state.sessions.length?emptyState('Сессии не найдены','Измените условия поиска или выберите другой период.'):emptyState('Пока нет сессий','Вставьте список выше и нажмите «Проверить данные».');
  openMonths.clear();
  return;
 }
 for(const key of [...openMonths]) if(!monthGroups.has(key)) openMonths.delete(key);
 if(openMonths.size===0){
  if(rows.length<=monthPageSize()) for(const group of groups) openMonths.add(group.key);
  else openMonths.add(groups[0].key);
 }
 holder.className='session-results';
 holder.innerHTML=groups.map(group=>{
  const isOpen=openMonths.has(group.key);
  const meta=group.sessions.length.toLocaleString('ru-RU')+' '+pluralRu(group.sessions.length,['сессия','сессии','сессий'])+' · '+group.minutes.toLocaleString('ru-RU',{maximumFractionDigits:1})+' мин · '+money(group.minutes*RUB_PER_MINUTE);
  return '<details class="session-month" data-month="'+group.key+'"'+(isOpen?' open':'')+'><summary><span class="session-month-heading"><span class="session-month-name">'+escapeHtml(group.label)+'</span><span class="session-month-meta">'+meta+'</span></span><span class="session-month-chevron" aria-hidden="true"></span></summary><div class="session-month-body">'+(isOpen?monthBodyHtml(group):'')+'</div></details>';
 }).join('');
 bindSessionListEvents(holder);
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
export function exportSessionsCsv(){
 if(isStorageBlocked()){showToast('CSV не создан: данные из хранилища прочитаны не полностью. Перезагрузите страницу.', undefined, undefined, 'error');return;}
 const visible=getVisibleSessions();if(!visible.length){showToast('Нет сессий для экспорта', undefined, undefined, 'warning');return;}
 const blob=new Blob([buildSessionsCsv(visible)],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download='rg-rentals.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);showToast('CSV-файл подготовлен', undefined, undefined, 'success');
}
let parsedBatch = [];
let checkedBulkText=null;
export function checkBulk() {
  const sourceText=document.getElementById('bulkInput').value;
  const result = parseBulk(sourceText);
  parsedBatch = result.records; checkedBulkText=sourceText;
  const existing = new Set(state.sessions.map(sessionKey));
  const cls=classifyBatch(parsedBatch,sessionKey,existing);
  const newCount=cls.newCount, duplicateCount=cls.duplicateCount, duplicateFlags=cls.duplicateFlags;
  const preview = document.getElementById('bulkPreview');
  const status = document.getElementById('bulkStatus');
  if (result.blocked) {
    parsedBatch = []; checkedBulkText = null;
    status.textContent = 'Отчёт неполный — импорт остановлен';
    preview.innerHTML = importNotice('error','Отчёт неполный','<p>В отчёте есть двойное время: он захватил только часть сессии. Сформируйте отчёт за период, который включает сессии целиком — тогда в колонке «Время» будет просто полное число минут.</p><ul>' + result.errors.map(error => '<li>' + escapeHtml(error) + '</li>').join('') + '</ul>');
    preview.style.display = 'block';
    preview.scrollIntoView?.({block:'nearest'});
    return;
  }
  status.textContent = importStatsText({recognized:parsedBatch.length,fresh:newCount,duplicates:duplicateCount,errors:result.errors.length});
  let output = '';
  if (result.errors.length) output += importNotice('error','Ошибки проверки','<ul>' + result.errors.map(error => `<li>${escapeHtml(error)}</li>`).join('') + '</ul>');
  if (duplicateCount) output += importNotice('warning','Возможные дубликаты','<p>Они не будут импортированы, если не включить параметр ниже.</p>');
  if (parsedBatch.length) {
    output += '<div class="sub">Предпросмотр распознанных записей</div><div class="tablewrap" tabindex="0"><table class="preview-table"><thead><tr><th>Дата и время</th><th>Аккаунт</th><th>Игра</th><th>Мин.</th><th>Статус</th></tr></thead><tbody>';
    output += parsedBatch.slice(0, 100).map((item,i) => {
      const duplicate = duplicateFlags[i];
      return `<tr><td>${escapeHtml(item.startedAt)}</td><td>${escapeHtml(item.account)}</td><td>${escapeHtml(item.game)}</td><td>${item.duration}</td><td class="${duplicate ? 'warning' : 'status-good'}">${duplicate ? 'Возможно, дубликат' : 'Новая запись'}</td></tr>`;
    }).join('');
    output += '</tbody></table></div>';
    if (parsedBatch.length > 100) output += `<p class="sub">Показаны первые 100 из ${parsedBatch.length} записей.</p>`;
  }
  if(parsedBatch.length){
    if(result.errors.length)output+=importNotice('warning','Строки с ошибками','<p>Они будут пропущены. Импортируются только корректные записи.</p>');
    output+='<div class="import-controls"><label style="display:flex;gap:8px;align-items:center;color:var(--color-text);font-size:var(--font-md)"><input id="includeDuplicates" type="checkbox"> Импортировать также возможные дубликаты</label><button class="button button-primary" id="confirmBulk" type="button"></button></div>';
  }else if(result.errors.length)output+='<p class="sub">Исправьте строки с ошибками и проверьте данные повторно.</p>';
  preview.innerHTML = output;
  preview.style.display = 'block';
  preview.scrollIntoView?.({block:'nearest'});
  const confirmButton = document.getElementById('confirmBulk');
  if (confirmButton){
    const checkbox=document.getElementById('includeDuplicates');
    const updateLabel=()=>{const n=checkbox.checked?parsedBatch.length:newCount;confirmButton.disabled=n===0;confirmButton.textContent=n===0?'Новых записей нет':'Импортировать '+n+' '+pluralRu(n,['запись','записи','записей']);};
    checkbox.addEventListener('change',updateLabel);updateLabel();
    confirmButton.addEventListener('click', () => withStorageLock(() => {
      if(document.getElementById('bulkInput').value!==checkedBulkText){ showToast('Текст изменился после проверки — проверьте данные повторно.', undefined, undefined, 'warning'); return; }
      const includeDuplicates = checkbox.checked;
      const known = new Set(state.sessions.map(sessionKey));
      const batchKeys = new Set();
      const toAdd = parsedBatch.filter(item => {
        const key = sessionKey(item);
        const duplicate = known.has(key) || batchKeys.has(key);
        batchKeys.add(key);
        return includeDuplicates || !duplicate;
      });
      if(!toAdd.length){ status.textContent='Новых записей нет — импортировать нечего.'; return; }
      toAdd.forEach(item => state.sessions.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), ...item }));
      if(!saveSessions()){ status.textContent='Не удалось сохранить сессии.'; emitDataChanged(); return; }
      if(!recordImport('Сессия',parsedBatch.length+result.errors.length,toAdd.length,duplicateCount,result.errors.length)){ resetSessionsImportState('Сессии сохранены, но журнал изменений записать не удалось. Повторный импорт не нужен.'); emitDataChanged(); return; }
      status.textContent = 'Импорт завершён: добавлено '+toAdd.length+'; строк с ошибками пропущено: '+result.errors.length+'.';
      preview.innerHTML = importNotice('success','Импорт завершён','<p>Добавлено записей: '+toAdd.length+'. Строк с ошибками пропущено: '+result.errors.length+'.</p>');
      document.getElementById('bulkInput').value = '';
      parsedBatch = []; checkedBulkText=null;
      showToast('Импорт завершён: добавлено '+toAdd.length+'; строк с ошибками пропущено: '+result.errors.length+'.', undefined, undefined, 'success');
      setImportCollapsed('bulkImportCard',true);
      emitDataChanged();
    }));
  }
}

export function resetSessionsImportState(message = 'Данные пока не проверены') {
  parsedBatch = [];
  checkedBulkText = null;
  const preview = document.getElementById('bulkPreview'); if (preview) preview.style.display = 'none';
  const status = document.getElementById('bulkStatus'); if (status) status.textContent = message;
}
