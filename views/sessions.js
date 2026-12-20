import core from '../core.js';
import { state, saveSessions, recordImport } from '../store.js';
import { money, escapeHtml, pluralRu, showToast, setImportCollapsed } from '../ui.js';
import { emitDataChanged } from '../events.js';

const { RUB_PER_MINUTE, parseDateTime, formatDateTime, parseBulk, sessionKey, classifyBatch } = core;

export function getVisibleSessions(){
 const query=(document.getElementById('sessionSearch')?.value||'').trim().toLocaleLowerCase('ru-RU'),range=document.getElementById('sessionRange')?.value||'all',sort=document.getElementById('sessionSort')?.value||'new',now=new Date();
 const floor=range==='30d'?new Date(now.getFullYear(),now.getMonth(),now.getDate()-29):range==='90d'?new Date(now.getFullYear(),now.getMonth(),now.getDate()-89):null;
 return state.sessions.filter(x=>{const hay=[x.account,x.game].join(' ').toLocaleLowerCase('ru-RU'),d=parseDateTime(x.startedAt);return(!query||hay.includes(query))&&(!floor||(d&&d>=floor));}).sort((a,b)=>{
  if(sort==='duration')return Number(b.duration)-Number(a.duration);
  if(sort==='account')return String(a.account).localeCompare(String(b.account),'ru');
  if(sort==='game')return String(a.game).localeCompare(String(b.game),'ru');
  return String(b.startedAt||'').localeCompare(String(a.startedAt||''));
 });
}
export function renderSessions(){
 const minutes=state.sessions.reduce((s,x)=>s+Number(x.duration||0),0);
 document.getElementById('sessionCount').textContent=state.sessions.length.toLocaleString('ru-RU');
 document.getElementById('sessionMinutes').textContent=minutes.toLocaleString('ru-RU',{maximumFractionDigits:1});
 document.getElementById('sessionIncome').textContent=money(minutes*RUB_PER_MINUTE);
 const rows=getVisibleSessions(),holder=document.getElementById('sessionsTable'),summary=document.getElementById('sessionResultsSummary');
 const query=(document.getElementById('sessionSearch')?.value||'').trim(),range=document.getElementById('sessionRange')?.value||'all';
 if(summary)summary.textContent=query||range!=='all'?'Показано '+rows.length+' из '+state.sessions.length+' сессий':state.sessions.length.toLocaleString('ru-RU')+' сессий';
 if(!rows.length){holder.className='empty';holder.textContent=state.sessions.length?'По выбранным условиям сессии не найдены.':'Пока нет сессий. Вставьте список выше и нажмите «Проверить данные».';return;}
 holder.className='session-results';
 holder.innerHTML='<div class="tablewrap desktop-session-table" tabindex="0"><table class="session-table"><thead><tr><th>Дата и время</th><th>Аккаунт</th><th>Игра</th><th>Минуты</th><th>Начислено</th><th></th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+escapeHtml(formatDateTime(x.startedAt))+'</td><td>'+escapeHtml(x.account)+'</td><td>'+escapeHtml(x.game)+'</td><td>'+Number(x.duration).toLocaleString('ru-RU',{maximumFractionDigits:1})+'</td><td>'+money(Number(x.duration)*RUB_PER_MINUTE)+'</td><td><button class="delete-session" data-delete="'+escapeHtml(x.id)+'" type="button">Удалить</button></td></tr>').join('')+'</tbody></table></div><div class="mobile-session-cards">'+rows.map(x=>'<article class="mobile-record-card"><div class="mobile-record-date">'+escapeHtml(formatDateTime(x.startedAt))+'</div><div class="mobile-record-field"><span>Аккаунт</span><strong>'+escapeHtml(x.account)+'</strong></div><div class="mobile-record-field"><span>Игра</span><strong>'+escapeHtml(x.game)+'</strong></div><div class="mobile-record-stats"><span><small>Минуты</small><strong>'+Number(x.duration).toLocaleString('ru-RU',{maximumFractionDigits:1})+'</strong></span><span><small>Начислено</small><strong>'+money(Number(x.duration)*RUB_PER_MINUTE)+'</strong></span><button class="delete-session" data-delete="'+escapeHtml(x.id)+'" type="button">Удалить</button></div></article>').join('')+'</div>';
 holder.querySelectorAll('[data-delete]').forEach(btn=>btn.addEventListener('click',()=>{const removed=state.sessions.find(x=>String(x.id)===btn.dataset.delete);if(!removed)return;state.sessions=state.sessions.filter(x=>String(x.id)!==btn.dataset.delete);if(!saveSessions()){emitDataChanged();return;}emitDataChanged();showToast('Сессия удалена','Отменить',()=>{state.sessions.push(removed);if(saveSessions()){emitDataChanged();showToast('Сессия восстановлена');}else emitDataChanged();});}));
}
export function csvCell(value) {
  let text = String(value ?? '');
  if (/^\s*[=+\-@]/.test(text) || /^[\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}
export function exportSessionsCsv(){
 const visible=getVisibleSessions();if(!visible.length){showToast('Нет сессий для экспорта');return;}
 const q=csvCell;
 const rows=[['Дата и время','Аккаунт','Игра','Минуты','Начислено, ₽'],...visible.map(x=>[x.startedAt,x.account,x.game,x.duration,(Number(x.duration)*RUB_PER_MINUTE).toFixed(2).replace('.',',')])];
 const blob=new Blob(['\uFEFF'+rows.map(row=>row.map(q).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download='rg-rentals.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);showToast('CSV-файл подготовлен');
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
  status.textContent = `Распознано: ${parsedBatch.length} · Новых: ${newCount} · Возможных дубликатов: ${duplicateCount} · Ошибок: ${result.errors.length}`;
  let output = '';
  if (result.errors.length) output += '<div class="error"><strong>Ошибки проверки</strong><ul>' + result.errors.map(error => `<li>${escapeHtml(error)}</li>`).join('') + '</ul></div>';
  if (duplicateCount) output += '<p class="warning"><strong>Найдены возможные дубликаты.</strong> Они не будут импортированы автоматически. Проверьте записи и отдельно выберите, добавлять ли их повторно.</p>';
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
    if(result.errors.length)output+='<p class="warning">Строки с ошибками будут пропущены. Импортируются только корректные записи.</p>';
    output+='<div class="import-controls"><label style="display:flex;gap:8px;align-items:center;color:var(--text);font-size:13px"><input id="includeDuplicates" type="checkbox"> Импортировать также возможные дубликаты</label><button class="button button-primary" id="confirmBulk" type="button"></button></div>';
  }else if(result.errors.length)output+='<p class="sub">Исправьте строки с ошибками и проверьте данные повторно.</p>';
  preview.innerHTML = output;
  preview.style.display = 'block';
  const confirmButton = document.getElementById('confirmBulk');
  if (confirmButton){
    const checkbox=document.getElementById('includeDuplicates');
    const updateLabel=()=>{const n=checkbox.checked?parsedBatch.length:newCount;confirmButton.disabled=n===0;confirmButton.textContent=n===0?'Новых записей нет':'Импортировать '+n+' '+pluralRu(n,['запись','записи','записей']);};
    checkbox.addEventListener('change',updateLabel);updateLabel();
    confirmButton.addEventListener('click', () => {
      if(document.getElementById('bulkInput').value!==checkedBulkText){ alert('Исходный текст изменился после проверки. Проверьте данные повторно.'); return; }
      const includeDuplicates = checkbox.checked;
      const known = new Set(state.sessions.map(sessionKey));
      const batchKeys = new Set();
      const toAdd = parsedBatch.filter(item => {
        const key = sessionKey(item);
        const duplicate = known.has(key) || batchKeys.has(key);
        batchKeys.add(key);
        return includeDuplicates || !duplicate;
      });
      if(!toAdd.length){ status.textContent='Новых сессий нет — импортировать нечего.'; return; }
      toAdd.forEach(item => state.sessions.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), ...item }));
      if(!saveSessions()){ status.textContent='Не удалось сохранить сессии.'; emitDataChanged(); return; }
      if(!recordImport('Сессия',parsedBatch.length+result.errors.length,toAdd.length,duplicateCount,result.errors.length)){ resetSessionsImportState('Сессии сохранены, но журнал импорта записать не удалось. Повторный импорт не нужен.'); emitDataChanged(); return; }
      status.textContent = 'Импорт завершён: добавлено '+toAdd.length+'; строк с ошибками пропущено: '+result.errors.length+'.';
      preview.innerHTML = `<p class="status-good"><strong>Импорт завершён.</strong> Добавлено записей: ${toAdd.length}.</p>`;
      document.getElementById('bulkInput').value = '';
      parsedBatch = []; checkedBulkText=null;
      showToast('Импорт сессий: добавлено '+toAdd.length+' '+pluralRu(toAdd.length,['сессия','сессии','сессий'])+(result.errors.length?', пропущено строк: '+result.errors.length:'')+'.');
      setImportCollapsed('bulkImportCard',true);
      emitDataChanged();
    });
  }
}

export function resetSessionsImportState(message = 'Данные пока не проверены') {
  parsedBatch = [];
  checkedBulkText = null;
  const preview = document.getElementById('bulkPreview'); if (preview) preview.style.display = 'none';
  const status = document.getElementById('bulkStatus'); if (status) status.textContent = message;
}
