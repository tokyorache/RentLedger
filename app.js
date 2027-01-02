import {createMetrica,mountConsentBanner} from './metrica.js?v=2';
import {installInteractionPolicy} from './interaction.js?v=1';
import {createPreferences,resolveTheme} from './preferences.js?v=1';
import {checkBackupSize} from './views/backup-model.js?v=3';
import {applyHistoryAction} from './views/history-model.js?v=4';
// Контроллер приложения: навигация, действия пользователя и оркестрация рендера.
// Представления не вызывают друг друга; после изменения данных они шлют DATA_CHANGED.
import {
  state, loadState, saveHistoryChange, verifyRevision,
  setStorageProblemHandler, setStorageConflictHandler,
  ACCOUNT_STORAGE_KEYS, getQuarantineEntries, getLastBackupStamp, withStorageLock
} from './store.js?v=13';
import { showToast } from './ui.js?v=2';
import { DATA_CHANGED, emitDataChanged } from './events.js';
import { renderDashboard } from './views/dashboard.js?v=21';
import { renderSessions, scopeSessionsToAccount } from './views/sessions.js?v=20';
import { renderAccounts, clearExpandedAccounts, expandAccount } from './views/accounts.js?v=21';
import { mountGraphite } from './views/graphite.js?v=26';
import { sessionMutationIssue } from './views/finance-model.js?v=4';
import { createOnboarding } from './views/onboarding.js?v=2';
import { renderDiagnostics } from './views/diagnostics.js?v=152';

installInteractionPolicy();

setStorageProblemHandler(message => showToast(message, undefined, undefined, 'error'));
setStorageConflictHandler(() => {
  showToast('Данные изменены в другой вкладке. Обновляем страницу.');
  // The writer still holds the lock. Refresh after it is released.
  scheduleStorageRefresh();
});
const storageWarnings = await withStorageLock(() => loadState());

// Единственная оболочка приложения — Graphite. Старые URL продолжают открывать её.
let preferenceStorage;try{preferenceStorage=localStorage;}catch{}
const preferences=createPreferences(preferenceStorage);
const metrica=createMetrica(preferenceStorage);
const pageKey = 'rl-graphite-active-page';
const onboarding=createOnboarding(preferenceStorage,!!(state.sessions.length||state.finance.length||state.importLog.length||Object.keys(state.accountCosts).length||state.revision!=='0'||getLastBackupStamp()||storageWarnings.length));
const graphite = mountGraphite({
  navigate: navigateTo, refresh: renderAll, preferences, metrica, onboarding, chooseTheme:theme=>applyTheme(theme,true), sessions: () => state.sessions, finance: () => state.finance,
  onRestored: refreshAfterRestore, chooseFile:()=>document.getElementById('importBackupFile').click(),
  refreshAccounts: name => { if(expandAccount(name,'costs'))renderAccounts(); }
});
const navButtons=document.querySelectorAll('[data-page]');
const sections=document.querySelectorAll('main .section');
const pageTitles=graphite.names;
const reduceMotion=()=>window.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true;
const systemTheme=window.matchMedia('(prefers-color-scheme: dark)');
function applyTheme(theme,persist=false){
 if(persist)preferences.setTheme(theme);
 const light=resolveTheme(preferences.theme,systemTheme.matches)==='light';
 document.documentElement.dataset.theme=light?'light':'dark';
 const meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.setAttribute('content',light?'#f3f4f6':'#101112');
 const statusMeta=document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');if(statusMeta)statusMeta.setAttribute('content',light?'default':'black-translucent');
 graphite.syncSettings();
}
applyTheme(preferences.theme);
mountConsentBanner(document,metrica);
systemTheme.addEventListener('change',()=>{if(preferences.theme==='system')applyTheme('system');});
function navigateTo(page,focusImport,focusHeading=false){
 if(focusImport&&['sessions','finance'].includes(page)){graphite.openImport(page==='sessions'?'session':'finance');return;}
 const target=document.getElementById(page);if(!Object.hasOwn(pageTitles,page)||!target)return;
 const previousPage=document.querySelector('main .section.active')?.id;
 if(previousPage&&previousPage!==page){clearExpandedAccounts();if(previousPage==='accounts'||page==='accounts')renderAccounts();}
 navButtons.forEach(button=>{const active=button.dataset.page===page;button.classList.toggle('active',active);if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');});
 sections.forEach(section=>section.classList.toggle('active',section.id===page));
 document.title=page==='dashboard'?'RentLedger — учёт сессий и финансов RentalGames':(pageTitles[page]||'Обзор')+' — RentLedger';
 try{localStorage.setItem(pageKey,page);}catch(e){}
 const periodControl=document.getElementById('globalPeriod');
 if(periodControl)periodControl.hidden=!['dashboard','accounts','analytics','finance'].includes(page);
 graphite.selectPage(page);
 metrica.visit(page);
 window.scrollTo({top:0,behavior:reduceMotion()?'auto':'smooth'});
 if(focusHeading){const heading=document.getElementById('g-title');if(heading){heading.setAttribute('tabindex','-1');heading.focus({preventScroll:true});}}
}
navButtons.forEach(button=>button.addEventListener('click',()=>navigateTo(button.dataset.page,false,true)));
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
document.addEventListener('click',event=>{const link=event.target.closest?.('[data-open-page]');if(link){event.preventDefault();navigateTo(link.dataset.openPage,link.dataset.focusImport==='true',!!link.closest('.gh-home,.prefs,.g-back'));}});
let initialPage='dashboard';
document.getElementById('globalPeriod').value=preferences.period;
try {
 const saved=localStorage.getItem(pageKey) || localStorage.getItem('rg-analytics-active-page');
 if(saved&&Object.hasOwn(pageTitles,saved))initialPage=saved;
}catch{}
navigateTo(initialPage,false,false);

async function readUtf8File(file) {
  const bytes=await file.arrayBuffer();
  try { return new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
  catch(error) { throw new Error('Файл не в кодировке UTF-8. Сохраните его в UTF-8 и попробуйте снова.'); }
}
document.getElementById('importBackupFile').addEventListener('change', async e=>{
  const file=e.target.files[0];if(!file)return;
  try{
    checkBackupSize(file.size);
    let data;
    try { data=JSON.parse(await readUtf8File(file)); }
    catch(error) { throw new Error('Файл не является корректным JSON.'); }
    graphite.backupView.preview(data,file.name);
  }catch(err){graphite.backupView.fileError(err.message);}finally{e.target.value='';}
});

function refreshAfterRestore(){
 clearExpandedAccounts();
 renderAll();
}
// Единая точка обновления интерфейса после изменения данных.
function renderAll(){
  renderDashboard(); renderAccounts(); renderSessions(); renderDiagnostics(); graphite.refresh();
}
document.addEventListener(DATA_CHANGED, renderAll);

let storageRefreshTimer;
window.addEventListener('storage', event => {
  if (!event || event.storageArea !== localStorage) return;
  if (event.key !== null && !ACCOUNT_STORAGE_KEYS.includes(event.key)) return;
  scheduleStorageRefresh();
});
function scheduleStorageRefresh() {
  clearTimeout(storageRefreshTimer);
  storageRefreshTimer = setTimeout(async () => {
    const warnings = await withStorageLock(() => loadState());
    renderAll();
    showToast(warnings.length ? warnings.join(' ') : 'Данные обновлены из другой вкладки.');
  }, 80);
}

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
const clearFinanceButton=document.getElementById('clearFinanceData');
const clearFinanceConfirm=document.getElementById('clearFinanceConfirm');
const clearFinanceYes=document.getElementById('clearFinanceYes');
const clearFinanceCancel=document.getElementById('clearFinanceCancel');
const clearFinanceCount=document.getElementById('clearFinanceCount');
let financeRevision=null, sessionsRevision=null;
const staleClear='Данные изменились. Удаление отменено. Проверьте записи и подтвердите удаление заново.';
async function clearConfirmed(field,expectedRevision){
  return withStorageLock(async()=>{
    if(expectedRevision===null||state.revision!==expectedRevision||!await verifyRevision()){
      showToast(staleClear,undefined,undefined,'warning');
      return false;
    }
    if(field==='sessions'){
      const issue=sessionMutationIssue(state.sessions,[],state.finance);
      if(issue){showToast(issue,undefined,undefined,'warning');return false;}
    }
    return saveHistoryChange(field,[],{kind:'delete',expectedRevision});
  });
}
function hideClearFinanceConfirm(){
  financeRevision=null;
  if(clearFinanceConfirm.open)clearFinanceConfirm.close();
  clearFinanceConfirm.hidden=true;
  clearFinanceButton.hidden=false;
  clearFinanceYes.disabled=false;
  clearFinanceCancel.disabled=false;
  clearFinanceButton.setAttribute('aria-expanded','false');
}
clearFinanceButton.addEventListener('click',()=>{
  if(!state.finance.length){showToast('Финансовых операций нет — удалять нечего', undefined, undefined, 'warning');return;}
  financeRevision=state.revision;
  clearFinanceCount.textContent=state.finance.length.toLocaleString('ru-RU');
  clearFinanceButton.hidden=true;
  clearFinanceButton.setAttribute('aria-expanded','true');
  clearFinanceConfirm.hidden=false;
  clearFinanceConfirm.showModal();
  clearFinanceCancel.focus();
});
clearFinanceCancel.addEventListener('click',()=>{hideClearFinanceConfirm();clearFinanceButton.focus();});
clearFinanceConfirm.addEventListener('cancel',e=>{e.preventDefault();if(clearFinanceYes.disabled)return;hideClearFinanceConfirm();clearFinanceButton.focus();});
clearFinanceYes.addEventListener('click',async()=>{
  if(clearFinanceYes.disabled)return;
  clearFinanceYes.disabled=true;
  clearFinanceCancel.disabled=true;
  const saved=await clearConfirmed('finance',financeRevision);
  if(!saved){emitDataChanged();hideClearFinanceConfirm();return;}
  hideClearFinanceConfirm();
  emitDataChanged();
  showToast('Финансовые данные удалены','Отменить',async()=>{
    const result=await applyHistoryAction(saved.id);
    emitDataChanged();
    showToast(result.error||'Финансовые данные восстановлены',undefined,undefined,result.error?'warning':'success');
  });
});
const clearSessionsButton=document.getElementById('clearSessions');
const clearSessionsConfirm=document.getElementById('clearSessionsConfirm');
const clearSessionsYes=document.getElementById('clearSessionsYes');
const clearSessionsCancel=document.getElementById('clearSessionsCancel');
function hideClearSessionsConfirm(){
  sessionsRevision=null;
  if(clearSessionsConfirm.open)clearSessionsConfirm.close();
  clearSessionsConfirm.hidden=true;
  clearSessionsButton.hidden=false;
  clearSessionsYes.disabled=false;
  clearSessionsCancel.disabled=false;
  clearSessionsButton.setAttribute('aria-expanded','false');
}
clearSessionsButton.addEventListener('click',()=>{
  if(!state.sessions.length){showToast('Сессий нет — удалять нечего', undefined, undefined, 'warning');return;}
  sessionsRevision=state.revision;
  clearSessionsButton.hidden=true;
  clearSessionsButton.setAttribute('aria-expanded','true');
  clearSessionsConfirm.hidden=false;
  clearSessionsConfirm.showModal();
  clearSessionsCancel.focus();
});
clearSessionsCancel.addEventListener('click',()=>{hideClearSessionsConfirm();clearSessionsButton.focus();});
clearSessionsConfirm.addEventListener('cancel',e=>{e.preventDefault();if(clearSessionsYes.disabled)return;hideClearSessionsConfirm();clearSessionsButton.focus();});
clearSessionsYes.addEventListener('click',async()=>{
  if(clearSessionsYes.disabled)return;
  clearSessionsYes.disabled=true;
  clearSessionsCancel.disabled=true;
  const saved=await clearConfirmed('sessions',sessionsRevision);
  if(!saved){emitDataChanged();hideClearSessionsConfirm();return;}
  hideClearSessionsConfirm();
  emitDataChanged();
  showToast('Все сессии удалены','Отменить',async()=>{
    const result=await applyHistoryAction(saved.id);
    emitDataChanged();showToast(result.error||'Сессии восстановлены',undefined,undefined,result.error?'warning':'success');

  });
});
document.getElementById('globalPeriod').addEventListener('change',renderAll);

renderAll();
if(storageWarnings.length) setTimeout(()=>showToast('Локальные данные: '+storageWarnings.join('; '), undefined, undefined, 'warning'),300);
