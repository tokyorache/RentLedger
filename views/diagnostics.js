import core from '../core.js?v=5';
import { state, getQuarantineEntries } from '../store.js?v=3';
import { escapeHtml, emptyState } from '../ui.js';
import { APP_VERSION } from '../version.js';
import { groupBy, countFinanceDuplicates } from '../selectors.js?v=3';

const { sessionKey, financeRecordError } = core;

function changeLogEvent(x){
  const action=x.action||'import', count=Number(x.total)||0;
  if(action==='import'){
    if(x.type==='Сессия') return 'Импорт сессий';
    if(x.type==='Финансы') return 'Импорт финансовых операций';
    return 'Импорт: '+x.type;
  }
  const finance=x.type==='Финансы';
  const verb=action==='restore'?'Восстановление':'Удаление';
  const noun=finance?(count===1?'финансовой операции':'финансовых операций'):(count===1?'сессии':'сессий');
  return verb+' '+noun;
}

function changeLogResult(x){
  const action=x.action||'import', count=Number(x.total)||0;
  if(action==='import'){
    const added=Number(x.added)||0, duplicates=Number(x.duplicates)||0;
    return 'добавлено '+added.toLocaleString('ru-RU')+' из '+count.toLocaleString('ru-RU')+(duplicates?' · дубликаты '+duplicates.toLocaleString('ru-RU'):'');
  }
  return (action==='restore'?'возвращено ':'удалено ')+count.toLocaleString('ru-RU');
}

export function renderImportLog() {
  const holder = document.getElementById('importLogContent'); if (!holder) return;
  if (!state.importLog.length) { holder.className='empty'; holder.innerHTML=emptyState('Изменений пока нет','Импорт, удаление и восстановление записей появятся здесь.'); return; }
  const changes=state.importLog.map(x=>({
    when:x.importedAt?new Date(x.importedAt).toLocaleString('ru-RU'):'—',
    event:changeLogEvent(x), result:changeLogResult(x), errors:String(x.errors||0)
  }));
  holder.className='';
  holder.innerHTML='<div class="tablewrap change-log-desktop" tabindex="0"><table class="session-table"><thead><tr><th>Дата и время</th><th>Событие</th><th>Результат</th><th>Ошибки</th></tr></thead><tbody>'+changes.map(x=>'<tr><td>'+escapeHtml(x.when)+'</td><td>'+escapeHtml(x.event)+'</td><td>'+escapeHtml(x.result)+'</td><td>'+escapeHtml(x.errors)+'</td></tr>').join('')+'</tbody></table></div>'
    +'<div class="change-log-cards">'+changes.map(x=>'<article class="mobile-record-card"><div class="mobile-record-date">'+escapeHtml(x.when)+'</div><div class="mobile-record-field"><span>Событие</span><strong>'+escapeHtml(x.event)+'</strong></div><div class="mobile-record-field"><span>Результат</span><strong>'+escapeHtml(x.result)+'</strong></div><div class="mobile-record-field"><span>Ошибки</span><strong>'+escapeHtml(x.errors)+'</strong></div></article>').join('')+'</div>';
}

export function renderDiagnostics(){
  const dup=groupBy(state.sessions,sessionKey),dups=[...dup.values()].reduce((n,r)=>n+(r.length>1?r.length-1:0),0);
  const financeFieldsOk=state.finance.every(x=>!financeRecordError(x));
  let html='<div class="card"><div class="row"><span>Версия приложения</span><strong>'+escapeHtml(APP_VERSION)+'</strong></div><div class="row"><span>Импортированные сессии</span><strong>'+state.sessions.length+'</strong></div><div class="row"><span>Повторяющиеся сессии</span><strong class="'+(dups?'warning':'status-good')+'">'+dups+'</strong></div><div class="row"><span>Финансовые операции</span><strong>'+state.finance.length+'</strong></div><div class="row"><span>Дубликаты финансовых операций</span><strong>'+countFinanceDuplicates(state.finance)+'</strong></div><div class="row"><span>Проверка обязательных полей финансов</span><strong class="'+(financeFieldsOk?'status-good':'warning')+'">'+(financeFieldsOk?'Пройдена':'Есть проблемы')+'</strong></div></div>';
  if(state.storageWarnings.length) html+='<div class="card" style="margin-top:16px"><h2>Предупреждения хранилища</h2><ul>'+state.storageWarnings.map(w=>'<li class="warning">'+escapeHtml(w)+'</li>').join('')+'</ul></div>';
  const quarantine=getQuarantineEntries(), kinds=Object.keys(quarantine);
  if(kinds.length){
    const labels={sessions:'Сессии',finance:'Финансовые операции','import-log':'Журнал изменений','account-costs':'Стоимость игр'};
    html+='<div class="card" style="margin-top:16px"><h2>Карантин повреждённых данных</h2><div class="sub">Исходные данные сохранены до перезаписи. Скачайте файл, чтобы разобрать записи вручную.</div><div class="import-controls">'+kinds.map(kind=>'<button class="button" type="button" data-quarantine-download="'+escapeHtml(kind)+'">'+escapeHtml(labels[kind]||kind)+' · '+quarantine[kind].length+' сохран.</button>').join('')+'</div></div>';
  }
  document.getElementById('diagnosticsContent').innerHTML=html;
  renderImportLog();
}
