// Контроллер приложения: навигация, действия пользователя и оркестрация рендера.
// Представления не вызывают друг друга; после изменения данных они шлют DATA_CHANGED.
import core from './core.js?v=8';
import {
  state, loadState, saveSessions, saveFinance,
  replaceFromBackup, setStorageProblemHandler, setStorageConflictHandler,
  markBackupExported, getLastBackupStamp, ACCOUNT_STORAGE_KEYS, getQuarantineEntries, recordChange,
  withStorageLock, isStorageBlocked
} from './store.js?v=6';
import { pluralRu, showToast, setImportCollapsed, initImportCards } from './ui.js';
import { DATA_CHANGED, emitDataChanged } from './events.js';
import { renderDashboard } from './views/dashboard.js?v=8';
import { renderSessions, checkBulk, exportSessionsCsv, resetSessionsImportState, scopeSessionsToAccount } from './views/sessions.js?v=11';
import { renderAccounts, clearExpandedAccounts, expandAccount } from './views/accounts.js?v=9';
import { renderFinance, checkFinance, resetFinanceImportState } from './views/finance.js?v=10';
import { renderDiagnostics } from './views/diagnostics.js?v=7';

const { validateBackup } = core;

setStorageProblemHandler(message => showToast(message, undefined, undefined, 'error'));
setStorageConflictHandler(() => {
  showToast('Данные изменены в другой вкладке. Загружены актуальные данные.');
  loadState();
  emitDataChanged();
});
const storageWarnings = await withStorageLock(() => loadState());

// Навигация между разделами: вкладки в верхней панели (десктоп), нижняя панель (мобильные) и шестерёнка «Сервис».
const navButtons=document.querySelectorAll('[data-page]');
const sections=document.querySelectorAll('main .section');
const pageTitles={dashboard:'Обзор',accounts:'Аккаунты',sessions:'Сессии',finance:'Финансы',diagnostics:'Сервис'};
const reduceMotion=()=>window.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true;
const THEME_KEY='rg-analytics-theme';
function applyTheme(theme,persist=false){
 const light=theme==='light';
 document.documentElement.dataset.theme=light?'light':'dark';
 const toggle=document.getElementById('themeToggle');
 if(toggle){
  const label=light?'Включить тёмную тему':'Включить светлую тему';
  toggle.setAttribute('aria-label',label);toggle.setAttribute('title',label);
  const use=toggle.querySelector('use');if(use)use.setAttribute('href',light?'#i-moon':'#i-sun');
 }
 document.querySelectorAll('[data-theme-choice]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.themeChoice===(light?'light':'dark'))));
 const meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.setAttribute('content',light?'#f1f7f3':'#0a1118');
 if(persist){try{localStorage.setItem(THEME_KEY,light?'light':'dark');}catch(e){}}
}
applyTheme(document.documentElement.dataset.theme==='light'?'light':'dark');
function navigateTo(page,focusImport,focusHeading=false){
 const target=document.getElementById(page);if(!target)return;
 const previousPage=document.querySelector('main .section.active')?.id;
 if(previousPage&&previousPage!==page){clearExpandedAccounts();if(previousPage==='accounts'||page==='accounts')renderAccounts();}
 navButtons.forEach(button=>{const active=button.dataset.page===page;button.classList.toggle('active',active);if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');});
 sections.forEach(section=>section.classList.toggle('active',section.id===page));
 document.title=(pageTitles[page]||'Обзор')+' — RentLedger';
 try{localStorage.setItem('rg-analytics-active-page',page);}catch(e){}
 const periodControl=document.getElementById('globalPeriod');
 if(periodControl)periodControl.hidden=!(page==='dashboard'||page==='accounts');
 window.scrollTo({top:0,behavior:reduceMotion()?'auto':'smooth'});
 const importTarget=page==='sessions'?{card:'bulkImportCard',input:'bulkInput'}:page==='finance'?{card:'financeImportCard',input:'financeInput'}:null;
 if(focusImport&&importTarget){setImportCollapsed(importTarget.card,false);setTimeout(()=>{document.getElementById(importTarget.card)?.scrollIntoView({behavior:reduceMotion()?'auto':'smooth'});document.getElementById(importTarget.input)?.focus({preventScroll:true});},220);return;}
 if(focusHeading){const heading=target.querySelector('h1');if(heading){heading.setAttribute('tabindex','-1');heading.focus({preventScroll:true});}}
}
navButtons.forEach(button=>button.addEventListener('click',()=>navigateTo(button.dataset.page,false,true)));
document.querySelectorAll('[data-href]').forEach(button=>button.addEventListener('click',()=>{window.location.href=button.dataset.href;}));
document.getElementById('brandHome')?.addEventListener('click',()=>navigateTo('dashboard',false,true));

// UX-02: account ↔ sessions stays in context: the target filter/account is opened directly.
function showSessionsForAccount(account){
 scopeSessionsToAccount(account);
 renderSessions();navigateTo('sessions',false,true);
}
function showAccountFromSessions(account){
 navigateTo('accounts',false,true);
 const canonical=expandAccount(account);if(canonical)renderAccounts();
 const card=canonical&&[...document.querySelectorAll('[data-account-card]')].find(el=>el.dataset.accountCard===canonical);
 if(card){card.setAttribute('tabindex','-1');card.focus({preventScroll:true});card.scrollIntoView({behavior:reduceMotion()?'auto':'smooth',block:'center'});}
}
document.addEventListener('click',event=>{
 const sessionsButton=event.target.closest?.('[data-account-sessions]');
 if(sessionsButton){showSessionsForAccount(sessionsButton.dataset.accountSessions);return;}
 const accountButton=event.target.closest?.('[data-account-link]');
 if(accountButton)showAccountFromSessions(accountButton.dataset.accountLink);
});
document.querySelectorAll('[data-open-page]').forEach(link=>link.addEventListener('click',event=>{event.preventDefault();navigateTo(link.dataset.openPage,link.dataset.focusImport==='true');}));
document.getElementById('themeToggle')?.addEventListener('click',()=>applyTheme(document.documentElement.dataset.theme==='light'?'dark':'light',true));
document.querySelectorAll('[data-theme-choice]').forEach(button=>button.addEventListener('click',()=>applyTheme(button.dataset.themeChoice,true)));
let initialPage='dashboard';
try{
 const saved=localStorage.getItem('rg-analytics-active-page');if(saved&&pageTitles[saved])initialPage=saved;
 const p=localStorage.getItem('rg-analytics-period');if(['month','30d','year','all'].includes(p))document.getElementById('globalPeriod').value=p;
 const fp=localStorage.getItem('rg-analytics-finance-period');
 document.getElementById('financePeriod').value=['month','30d','year','all'].includes(fp)?fp:document.getElementById('globalPeriod').value;
}catch(e){}
navigateTo(initialPage,false,false);

function updateBackupStatus(){
 const el=document.getElementById('backupStatus');if(!el)return;
 try{
  const stamp=getLastBackupStamp();
  if(!stamp){el.textContent='Резервная копия не создана';return;}
  const date=new Date(stamp),valid=Number.isFinite(date.getTime()),stale=!valid||Date.now()-date.getTime()>30*86400000;
  el.textContent=valid?((stale?'Обновите копию · ':'Копия создана · ')+date.toLocaleDateString('ru-RU')):'Резервная копия не создана';
 }catch(e){el.textContent='Создайте резервную копию перед переносом';}
}
function updateShellStatus(){
 updateBackupStatus();
 const yes=state.sessions.length>0||state.finance.length>0,dot=document.getElementById('storageDot');
 dot?.classList.toggle('has-data',yes);
 const label=document.getElementById('storageStatus');if(label)label.textContent=yes?'Данные сохранены':'Ожидает импорта';
 const top=document.getElementById('topbarStatus');
 if(top)top.textContent=yes?state.sessions.length+' '+pluralRu(state.sessions.length,['сессия','сессии','сессий'])+' · '+state.finance.length+' '+pluralRu(state.finance.length,['операция','операции','операций']):'Локальное хранилище';
}

async function readUtf8File(file) {
  const bytes=await file.arrayBuffer();
  try { return new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
  catch(error) { throw new Error('Файл не в кодировке UTF-8. Сохраните его в UTF-8 и попробуйте снова.'); }
}
function downloadBackup() {
  if (isStorageBlocked()) { showToast('Резервная копия не создана: данные из хранилища прочитаны не полностью. Перезагрузите страницу.', undefined, undefined, 'error'); return; }
  const data = { format:'rg-analytics-backup', version:1, exportedAt:new Date().toISOString(), sessions:state.sessions, finance:state.finance, importLog:state.importLog, accountCosts:state.accountCosts };
  const blob = new Blob([JSON.stringify(data,null,2)], {type:'application/json'});
  const url = URL.createObjectURL(blob); const a=document.createElement('a'); a.href=url; a.download='rg-analytics-backup.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
  markBackupExported(); updateBackupStatus(); showToast('Резервная копия подготовлена', undefined, undefined, 'success');
}
document.getElementById('exportBackup').addEventListener('click', downloadBackup);
document.getElementById('importBackupButton').addEventListener('click',()=>document.getElementById('importBackupFile').click());
document.getElementById('importBackupFile').addEventListener('change', async e=>{
  const file=e.target.files[0];if(!file)return;
  try{
    if(file.size > 20*1024*1024) throw new Error('Файл больше 20 МБ — это не похоже на резервную копию приложения.');
    let data;
    try { data=JSON.parse(await readUtf8File(file)); }
    catch(error) { throw new Error('Файл не является корректным JSON.'); }
    const check=validateBackup(data);
    if(!check.ok) throw new Error('Проверка не пройдена: '+check.errors.slice(0,5).join(' '));
    const next=check.value;
    if(!confirm('Восстановить '+next.sessions.length+' сессий и '+next.finance.length+' финансовых операций? Текущие данные будут заменены.'))return;
    await withStorageLock(() => { replaceFromBackup(next, next.exportedAt); });
    resetSessionsImportState(); resetFinanceImportState(); clearExpandedAccounts();
    setImportCollapsed('bulkImportCard',next.sessions.length>0); setImportCollapsed('financeImportCard',next.finance.length>0);
    renderAll(); showToast('Резервная копия восстановлена', undefined, undefined, 'success');
  }catch(err){showToast('Не удалось восстановить данные: '+err.message, undefined, undefined, 'error');}finally{e.target.value='';}
});

// Единая точка обновления интерфейса после изменения данных.
function renderAll(){
  renderDashboard(); renderAccounts(); renderFinance(); renderSessions(); renderDiagnostics(); updateShellStatus();
}
document.addEventListener(DATA_CHANGED, renderAll);

let storageRefreshTimer;
window.addEventListener('storage', event => {
  if (!event || event.storageArea !== localStorage) return;
  if (event.key !== null && !ACCOUNT_STORAGE_KEYS.includes(event.key)) return;
  clearTimeout(storageRefreshTimer);
  storageRefreshTimer = setTimeout(async () => {
    await withStorageLock(() => loadState());
    renderAll();
    showToast('Данные обновлены из другой вкладки.');
  }, 80);
});

function downloadQuarantine(kind) {
  const entry = getQuarantineEntries()[kind];
  if (!entry) return;
  const blob = new Blob([JSON.stringify(entry, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = 'rg-analytics-quarantine-' + kind + '.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('Карантин сохранён в файл.', undefined, undefined, 'success');
}
document.getElementById('diagnosticsContent').addEventListener('click', event => {
  const button = event.target.closest('[data-quarantine-download]');
  if (button) downloadQuarantine(button.getAttribute('data-quarantine-download'));
});

// Обработчики импорта и фильтров.
document.getElementById('checkFinance').addEventListener('click',checkFinance);
document.getElementById('financeInput').addEventListener('input',()=>resetFinanceImportState('Текст изменён — проверьте данные повторно'));
document.getElementById('clearFinanceInput').addEventListener('click',()=>{document.getElementById('financeInput').value='';resetFinanceImportState();});
const clearFinanceButton=document.getElementById('clearFinanceData');
const clearFinanceConfirm=document.getElementById('clearFinanceConfirm');
const clearFinanceYes=document.getElementById('clearFinanceYes');
const clearFinanceCancel=document.getElementById('clearFinanceCancel');
const clearFinanceCount=document.getElementById('clearFinanceCount');
function hideClearFinanceConfirm(){
  clearFinanceConfirm.hidden=true;
  clearFinanceButton.hidden=false;
  clearFinanceButton.setAttribute('aria-expanded','false');
}
clearFinanceButton.addEventListener('click',()=>{
  if(!state.finance.length){showToast('Финансовых операций нет — удалять нечего', undefined, undefined, 'warning');return;}
  clearFinanceCount.textContent=state.finance.length.toLocaleString('ru-RU');
  clearFinanceButton.hidden=true;
  clearFinanceButton.setAttribute('aria-expanded','true');
  clearFinanceConfirm.hidden=false;
  clearFinanceCancel.focus();
});
clearFinanceCancel.addEventListener('click',()=>{hideClearFinanceConfirm();clearFinanceButton.focus();});
clearFinanceYes.addEventListener('click',async()=>{
  const previous=state.finance.slice();
  const saved=await withStorageLock(()=>{
    state.finance=[];
    if(!saveFinance())return false;
    recordChange('delete','Финансы',previous.length);
    return true;
  });
  if(!saved){emitDataChanged();hideClearFinanceConfirm();return;}
  hideClearFinanceConfirm();
  emitDataChanged();
  resetFinanceImportState('Финансовые данные удалены.');
  showToast('Финансовые данные удалены','Отменить',async()=>{
    const restored=await withStorageLock(()=>{
      state.finance=previous;
      if(!saveFinance())return false;
      recordChange('restore','Финансы',previous.length);
      return true;
    });
    if(restored){
      emitDataChanged();
      document.getElementById('financeStatus').textContent='Финансовые данные восстановлены.';
      showToast('Финансовые данные восстановлены', undefined, undefined, 'success');
    }else emitDataChanged();
  });
});
document.getElementById('bulkInput').addEventListener('input',()=>resetSessionsImportState('Текст изменён — проверьте данные повторно'));
document.getElementById('checkBulk').addEventListener('click', checkBulk);
document.getElementById('clearBulk').addEventListener('click', () => {
  document.getElementById('bulkInput').value = '';
  resetSessionsImportState();
});
const clearSessionsButton=document.getElementById('clearSessions');
const clearSessionsConfirm=document.getElementById('clearSessionsConfirm');
const clearSessionsYes=document.getElementById('clearSessionsYes');
const clearSessionsCancel=document.getElementById('clearSessionsCancel');
function hideClearSessionsConfirm(){
  clearSessionsConfirm.hidden=true;
  clearSessionsButton.hidden=false;
  clearSessionsButton.setAttribute('aria-expanded','false');
}
clearSessionsButton.addEventListener('click',()=>{
  if(!state.sessions.length){showToast('Сессий нет — удалять нечего', undefined, undefined, 'warning');return;}
  clearSessionsButton.hidden=true;
  clearSessionsButton.setAttribute('aria-expanded','true');
  clearSessionsConfirm.hidden=false;
  clearSessionsCancel.focus();
});
clearSessionsCancel.addEventListener('click',()=>{hideClearSessionsConfirm();clearSessionsButton.focus();});
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape')return;
  if(!clearSessionsConfirm.hidden){hideClearSessionsConfirm();clearSessionsButton.focus();}
  else if(!clearFinanceConfirm.hidden){hideClearFinanceConfirm();clearFinanceButton.focus();}
});
clearSessionsYes.addEventListener('click',async()=>{
  const previous=state.sessions.slice();
  const saved=await withStorageLock(()=>{
    state.sessions=[];
    if(!saveSessions())return false;
    recordChange('delete','Сессия',previous.length);
    return true;
  });
  if(!saved){emitDataChanged();hideClearSessionsConfirm();return;}
  hideClearSessionsConfirm();
  emitDataChanged();
  showToast('Все сессии удалены','Отменить',async()=>{
    const restored=await withStorageLock(()=>{
      state.sessions=previous;
      if(!saveSessions())return false;
      recordChange('restore','Сессия',previous.length);
      return true;
    });
    if(restored){emitDataChanged();showToast('Сессии восстановлены', undefined, undefined, 'success');}else emitDataChanged();
  });
});
document.getElementById('financeTrendGranularity')?.addEventListener('change',renderFinance);
const globalPeriodControl=document.getElementById('globalPeriod');
if(globalPeriodControl)globalPeriodControl.addEventListener('change',()=>{try{localStorage.setItem('rg-analytics-period',globalPeriodControl.value);}catch(e){}renderAll();});
const financePeriodControl=document.getElementById('financePeriod');
if(financePeriodControl)financePeriodControl.addEventListener('change',()=>{try{localStorage.setItem('rg-analytics-finance-period',financePeriodControl.value);}catch(e){}renderFinance();});
const dashboardMetricControl=document.getElementById('dashboardMetric');
if(dashboardMetricControl)dashboardMetricControl.addEventListener('change',renderDashboard);
['sessionSearch','sessionRange','sessionSort'].forEach(id=>document.getElementById(id)?.addEventListener(id==='sessionSearch'?'input':'change',renderSessions));
document.getElementById('exportSessionsCsv')?.addEventListener('click',exportSessionsCsv);
function bindImportFile(buttonId,inputId,textareaId){
 document.getElementById(buttonId).addEventListener('click',()=>document.getElementById(inputId).click());
 document.getElementById(inputId).addEventListener('change',async e=>{const file=e.target.files[0];if(!file)return;try{const area=document.getElementById(textareaId);area.value=await readUtf8File(file);area.dispatchEvent(new Event('input',{bubbles:true}));showToast('Файл загружен: '+file.name, undefined, undefined, 'success');}catch(err){showToast(err.message||'Не удалось прочитать файл', undefined, undefined, 'error');}finally{e.target.value='';}});
}
bindImportFile('sessionFileButton','sessionImportFile','bulkInput');
bindImportFile('financeFileButton','financeImportFile','financeInput');

initImportCards(state.sessions.length,state.finance.length);
renderAll();
if(storageWarnings.length) setTimeout(()=>showToast('Локальные данные: '+storageWarnings.join('; ')+'. Можно восстановить резервную копию.', undefined, undefined, 'warning'),300);
