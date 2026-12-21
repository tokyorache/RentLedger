import core from '../core.js';
import { state, getQuarantineEntries } from '../store.js';
import { escapeHtml } from '../ui.js';
import { APP_VERSION } from '../version.js';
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
  let html='<div class="card"><div class="row"><span>Версия приложения</span><strong>'+escapeHtml(APP_VERSION)+'</strong></div><div class="row"><span>Импортированные сессии</span><strong>'+state.sessions.length+'</strong></div><div class="row"><span>Повторяющиеся сессии</span><strong class="'+(dups?'warning':'status-good')+'">'+dups+'</strong></div><div class="row"><span>Финансовые операции</span><strong>'+state.finance.length+'</strong></div><div class="row"><span>Дубликаты финансовых операций</span><strong>'+countFinanceDuplicates(state.finance)+'</strong></div><div class="row"><span>Проверка обязательных полей финансов</span><strong class="'+(financeFieldsOk?'status-good':'warning')+'">'+(financeFieldsOk?'Пройдена':'Есть проблемы')+'</strong></div></div>';
  if(state.storageWarnings.length) html+='<div class="card" style="margin-top:16px"><h2>Предупреждения хранилища</h2><ul>'+state.storageWarnings.map(w=>'<li class="warning">'+escapeHtml(w)+'</li>').join('')+'</ul></div>';
  const quarantine=getQuarantineEntries(), kinds=Object.keys(quarantine);
  if(kinds.length){
    const labels={sessions:'Сессии',finance:'Финансовые операции','import-log':'Журнал импорта'};
    html+='<div class="card" style="margin-top:16px"><h2>Карантин повреждённых данных</h2><div class="sub">Исходные данные сохранены до перезаписи. Скачайте файл, чтобы разобрать записи вручную.</div><div class="import-controls">'+kinds.map(kind=>'<button class="button" type="button" data-quarantine-download="'+escapeHtml(kind)+'">'+escapeHtml(labels[kind]||kind)+' · '+quarantine[kind].length+' сохран.</button>').join('')+'</div></div>';
  }
  document.getElementById('diagnosticsContent').innerHTML=html;
  renderImportLog();
}
