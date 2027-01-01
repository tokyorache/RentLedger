import core from '../core.js?v=12';
import { state, getQuarantineEntries } from '../store.js?v=13';
import { escapeHtml, emptyState } from '../ui.js';
import { APP_VERSION } from '../version.js?v=13';
import { groupBy, countFinanceDuplicates } from '../selectors.js?v=11';

const SHELL_GENERATION = 'v148';
const { sessionKey, financeRecordError } = core;

export function renderDiagnostics(){
  const dup=groupBy(state.sessions,sessionKey),dups=[...dup.values()].reduce((n,r)=>n+(r.length>1?r.length-1:0),0);
  const financeFieldsOk=state.finance.every(x=>!financeRecordError(x));
  let html='<div class="card"><div class="row"><span>Версия приложения</span><strong>'+escapeHtml(APP_VERSION)+' · Оболочка '+SHELL_GENERATION+'</strong></div><div class="row"><span>Импортированные сессии</span><strong>'+state.sessions.length+'</strong></div><div class="row"><span>Повторяющиеся сессии</span><strong class="'+(dups?'warning':'status-good')+'">'+dups+'</strong></div><div class="row"><span>Финансовые операции</span><strong>'+state.finance.length+'</strong></div><div class="row"><span>Дубликаты финансовых операций</span><strong>'+countFinanceDuplicates(state.finance)+'</strong></div><div class="row"><span>Проверка обязательных полей финансов</span><strong class="'+(financeFieldsOk?'status-good':'warning')+'">'+(financeFieldsOk?'Пройдена':'Есть проблемы')+'</strong></div></div>';
  if(state.storageWarnings.length) html+='<div class="card" style="margin-top:16px"><h2>Предупреждения хранилища</h2><ul>'+state.storageWarnings.map(w=>'<li class="warning">'+escapeHtml(w)+'</li>').join('')+'</ul></div>';
  const quarantine=getQuarantineEntries(), kinds=Object.keys(quarantine);
  if(kinds.length){
    const labels={sessions:'Сессии',finance:'Финансовые операции','import-log':'Журнал изменений','account-costs':'Стоимость игр'};
    html+='<div class="card" style="margin-top:16px"><h2>Карантин повреждённых данных</h2><div class="sub">Исходные данные сохранены до перезаписи. Скачайте файл, чтобы разобрать записи вручную.</div><div class="import-controls">'+kinds.map(kind=>'<button class="button" type="button" data-quarantine-download="'+escapeHtml(kind)+'">'+escapeHtml(labels[kind]||kind)+' · '+quarantine[kind].length+' сохран.</button>').join('')+'</div></div>';
  }
  html+='<div class="card" style="margin-top:16px"><h2>Офлайн-режим</h2><div class="row"><span>Service Worker</span><strong id="pwaStatus" role="status">Проверка…</strong></div><div class="import-controls"><button class="button" id="pwaCheck" type="button">Проверить обновление</button></div><div class="sub" id="pwaUpdateNote"></div></div>';
  document.getElementById('diagnosticsContent').innerHTML=html;
  bindPwaDiagnostics(document.getElementById('pwaStatus'),document.getElementById('pwaUpdateNote'),document.getElementById('pwaCheck'));
}

// Не обещаем офлайн-доступ, пока страница действительно не контролируется SW.
export function bindPwaDiagnostics(status,note,button,checkNow=false){
  const sw=typeof navigator==='undefined'?null:navigator.serviceWorker;
  if(!sw){status.textContent='Недоступен';note.textContent='Откройте приложение в поддерживаемом браузере по HTTPS.';button.disabled=true;return;}
  async function refresh(check=false){
    try{
      const registration=await sw.getRegistration();
      if(!registration){status.textContent='Не зарегистрирован';note.textContent='Для офлайн-запуска нужна успешная установка. Проверьте подключение и перезагрузите страницу.';return;}
      if(check) await registration.update();
      status.textContent=sw.controller?.state==='activated'?'Активен':registration.installing?'Устанавливается':'Ожидает активации';
      note.textContent=registration.waiting?'Обновление готово. Завершите редактирование, закройте все окна RentLedger и откройте приложение снова.':registration.installing?'Загружается новая версия. Повторите проверку после установки.':checkNow&&check&&!registration.waiting&&sw.controller?'Проверка завершена. Обновлений не найдено.':sw.controller?'Страница контролируется Service Worker.':'Откройте приложение повторно после установки.';
    }catch(error){status.textContent=sw.controller?'Активен':'Не удалось проверить';note.textContent='Проверка обновления не удалась. Проверьте подключение.';}
  }
  button.onclick=async()=>{button.disabled=true;try{await refresh(true);}finally{button.disabled=false;}};
  if(checkNow)button.onclick();else refresh();
}
