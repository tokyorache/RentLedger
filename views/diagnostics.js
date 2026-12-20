import core from '../core.js';
import { state } from '../store.js';
import { escapeHtml } from '../ui.js';
import { groupBy, countFinanceDuplicates } from '../selectors.js';

const { sessionKey, financeRecordError } = core;

export function renderImportLog() {
  const holder = document.getElementById('importLogContent'); if (!holder) return;
  if (!state.importLog.length) { holder.className='empty'; holder.textContent='Импортов пока нет.'; return; }
  holder.className='tablewrap';
  holder.innerHTML='<table class="session-table"><thead><tr><th>Дата и время</th><th>Тип</th><th>Распознано</th><th>Добавлено</th><th>Дубликаты</th><th>Ошибки</th></tr></thead><tbody>'+state.importLog.map(x=>'<tr><td>'+escapeHtml(x.importedAt?new Date(x.importedAt).toLocaleString('ru-RU'):'—')+'</td><td>'+escapeHtml(x.type)+'</td><td>'+escapeHtml(String(x.total))+'</td><td>'+escapeHtml(String(x.added))+'</td><td>'+escapeHtml(String(x.duplicates))+'</td><td>'+escapeHtml(String(x.errors||0))+'</td></tr>').join('')+'</tbody></table>';
}

export function renderDiagnostics(){
  const dup=groupBy(state.sessions,sessionKey),dups=[...dup.values()].reduce((n,r)=>n+(r.length>1?r.length-1:0),0);
  const financeFieldsOk=state.finance.every(x=>!financeRecordError(x));
  document.getElementById('diagnosticsContent').innerHTML='<div class="card"><div class="row"><span>Импортированные сессии</span><strong>'+state.sessions.length+'</strong></div><div class="row"><span>Повторяющиеся сессии</span><strong class="'+(dups?'warning':'status-good')+'">'+dups+'</strong></div><div class="row"><span>Финансовые операции</span><strong>'+state.finance.length+'</strong></div><div class="row"><span>Дубликаты финансовых операций</span><strong>'+countFinanceDuplicates(state.finance)+'</strong></div><div class="row"><span>Проверка обязательных полей финансов</span><strong class="'+(financeFieldsOk?'status-good':'warning')+'">'+(financeFieldsOk?'Пройдена':'Есть проблемы')+'</strong></div></div>';
  renderImportLog();
}
