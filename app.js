// Контроллер приложения: навигация, действия пользователя и оркестрация рендера.
// Представления не вызывают друг друга; после изменения данных они шлют DATA_CHANGED.
import core from './core.js';
import {
  state, loadState, saveSessions, saveFinance,
  replaceFromBackup, setStorageProblemHandler, setStorageConflictHandler,
  markBackupExported, getLastBackupStamp, ACCOUNT_STORAGE_KEYS, getQuarantineEntries
} from './store.js';
import { pluralRu, showToast, setImportCollapsed, initImportCards } from './ui.js';
import { DATA_CHANGED, emitDataChanged } from './events.js';
import { renderDashboard } from './views/dashboard.js';
import { renderSessions, checkBulk, exportSessionsCsv, resetSessionsImportState } from './views/sessions.js';
import { renderAccounts, clearExpandedAccounts } from './views/accounts.js';
import { renderAnalytics } from './views/analytics.js';
import { renderHistory } from './views/history.js';
import { renderFinance, checkFinance, resetFinanceImportState } from './views/finance.js';
import { renderDiagnostics } from './views/diagnostics.js';

const { validateBackup } = core;

setStorageProblemHandler(message => showToast(message));
setStorageConflictHandler(() => {
  showToast('Данные изменены в другой вкладке. Загружены актуальные данные.');
  loadState();
  emitDataChanged();
});
const storageWarnings = loadState();

// Навигация между разделами
const navButtons=document.querySelectorAll('#nav button[data-page]');
const sections=document.querySelectorAll('main .section');
const sidebar=document.getElementById('sidebar'), sidebarBackdrop=document.getElementById('sidebarBackdrop');
const pageTitles={dashboard:'Главная',sessions:'Статистика',accounts:'Аккаунты',finance:'Финансы',analytics:'Аналитика',history:'История',diagnostics:'Диагностика'};
function setMobileMenu(open){sidebar.classList.toggle('open',open);sidebarBackdrop.classList.toggle('show',open);document.body.style.overflow=open?'hidden':'';document.getElementById('mobileMore')?.setAttribute('aria-expanded',String(open));}
const mobilePageButtons=document.querySelectorAll('#mobileTabbar [data-mobile-page]');
function navigateTo(page,focusImport){
 const target=document.getElementById(page);if(!target)return;
 navButtons.forEach(x=>{const active=x.dataset.page===page;x.classList.toggle('active',active);if(active)x.setAttribute('aria-current','page');else x.removeAttribute('aria-current');});
 mobilePageButtons.forEach(x=>{const active=x.dataset.mobilePage===page;x.classList.toggle('active',active);if(active)x.setAttribute('aria-current','page');else x.removeAttribute('aria-current');});
 const moreButton=document.getElementById('mobileMore'),moreActive=!['dashboard','analytics','accounts'].includes(page);
 if(moreButton){moreButton.classList.toggle('active',moreActive);if(moreActive)moreButton.setAttribute('aria-current','page');else moreButton.removeAttribute('aria-current');}
 sections.forEach(x=>x.classList.toggle('active',x.id===page));
 document.getElementById('sectionContext').textContent=pageTitles[page]||'Главная';
 try{localStorage.setItem('rg-analytics-active-page',page);}catch(e){}
 setMobileMenu(false);window.scrollTo({top:0,behavior:'smooth'});
 if(focusImport&&page==='sessions'){setImportCollapsed('bulkImportCard',false);setTimeout(()=>{document.getElementById('bulkImportCard')?.scrollIntoView({behavior:'smooth'});document.getElementById('bulkInput')?.focus({preventScroll:true});},220);}
}
navButtons.forEach(x=>x.addEventListener('click',()=>navigateTo(x.dataset.page)));
mobilePageButtons.forEach(x=>x.addEventListener('click',()=>navigateTo(x.dataset.mobilePage)));
document.getElementById('mobileMore')?.addEventListener('click',()=>setMobileMenu(!sidebar.classList.contains('open')));
document.querySelectorAll('[data-open-page]').forEach(x=>x.addEventListener('click',e=>{e.preventDefault();navigateTo(x.dataset.openPage,x.dataset.focusImport==='true');}));
document.getElementById('menuToggle').addEventListener('click',()=>setMobileMenu(true));sidebarBackdrop.addEventListener('click',()=>setMobileMenu(false));
const backupNodes=[document.querySelector('.topbar-actions .topbar-state'),document.getElementById('importBackupButton'),document.getElementById('importBackupFile'),document.getElementById('exportBackup')].filter(Boolean);
const backupTools=document.getElementById('sidebarBackupTools'),topbarActions=document.querySelector('.topbar-actions');
function placeBackupTools(){const mobile=window.matchMedia('(max-width: 900px)').matches;backupNodes.forEach(node=>{if(mobile)backupTools.appendChild(node);else topbarActions.appendChild(node);});backupTools.hidden=!mobile;}
placeBackupTools();window.addEventListener('resize',()=>{placeBackupTools();if(!window.matchMedia('(max-width: 900px)').matches)setMobileMenu(false);});
document.addEventListener('keydown',e=>{if(e.key==='Escape')setMobileMenu(false);});
try{const saved=localStorage.getItem('rg-analytics-active-page');if(saved&&pageTitles[saved])navigateTo(saved,false);const p=localStorage.getItem('rg-analytics-period');if(['month','30d','year','all'].includes(p))document.getElementById('globalPeriod').value=p;}catch(e){}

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

function downloadBackup() {
  const data = { format:'rg-analytics-backup', version:1, exportedAt:new Date().toISOString(), sessions:state.sessions, finance:state.finance, importLog:state.importLog };
  const blob = new Blob([JSON.stringify(data,null,2)], {type:'application/json'});
  const url = URL.createObjectURL(blob); const a=document.createElement('a'); a.href=url; a.download='rg-analytics-backup.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
  markBackupExported(); updateBackupStatus(); showToast('Резервная копия подготовлена');
}
document.getElementById('exportBackup').addEventListener('click', downloadBackup);
document.getElementById('importBackupButton').addEventListener('click',()=>document.getElementById('importBackupFile').click());
document.getElementById('importBackupFile').addEventListener('change', async e=>{
  const file=e.target.files[0];if(!file)return;
  try{
    if(file.size > 20*1024*1024) throw new Error('Файл больше 20 МБ — это не похоже на резервную копию приложения.');
    let data;
    try { data=JSON.parse(await file.text()); }
    catch(error) { throw new Error('Файл не является корректным JSON.'); }
    const check=validateBackup(data);
    if(!check.ok) throw new Error('Проверка не пройдена: '+check.errors.slice(0,5).join(' '));
    const next=check.value;
    if(!confirm('Восстановить '+next.sessions.length+' сессий и '+next.finance.length+' финансовых операций? Текущие данные будут заменены.'))return;
    replaceFromBackup(next, next.exportedAt);
    resetSessionsImportState(); resetFinanceImportState(); clearExpandedAccounts();
    setImportCollapsed('bulkImportCard',next.sessions.length>0); setImportCollapsed('financeImportCard',next.finance.length>0);
    renderAll(); showToast('Резервная копия восстановлена');
  }catch(err){alert('Не удалось восстановить данные: '+err.message);}finally{e.target.value='';}
});

// Единая точка обновления интерфейса после изменения данных.
function renderAll(){
  renderDashboard(); renderAccounts(); renderAnalytics(); renderHistory();
  renderFinance(); renderSessions(); renderDiagnostics(); updateShellStatus();
}
document.addEventListener(DATA_CHANGED, renderAll);

let storageRefreshTimer;
window.addEventListener('storage', event => {
  if (!event || event.storageArea !== localStorage) return;
  if (event.key !== null && !ACCOUNT_STORAGE_KEYS.includes(event.key)) return;
  clearTimeout(storageRefreshTimer);
  storageRefreshTimer = setTimeout(() => {
    loadState();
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
  showToast('Карантин сохранён в файл.');
}
document.getElementById('diagnosticsContent').addEventListener('click', event => {
  const button = event.target.closest('[data-quarantine-download]');
  if (button) downloadQuarantine(button.getAttribute('data-quarantine-download'));
});

// Обработчики импорта и фильтров.
document.getElementById('checkFinance').addEventListener('click',checkFinance);
document.getElementById('financeInput').addEventListener('input',()=>resetFinanceImportState('Текст изменён — проверьте данные повторно'));
document.getElementById('clearFinanceInput').addEventListener('click',()=>{document.getElementById('financeInput').value='';resetFinanceImportState();});
document.getElementById('clearFinanceData').addEventListener('click',()=>{if(confirm('Удалить все импортированные финансовые операции из локальной базы?')){state.finance=[];if(!saveFinance()){emitDataChanged();return;}emitDataChanged();document.getElementById('financeStatus').textContent='Финансовые данные удалены.';showToast('Финансовые данные удалены');}});
document.getElementById('showSessionForm').addEventListener('click', () => { setImportCollapsed('bulkImportCard',false); document.getElementById('bulkImportCard').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
document.getElementById('bulkInput').addEventListener('input',()=>resetSessionsImportState('Текст изменён — проверьте данные повторно'));
document.getElementById('checkBulk').addEventListener('click', checkBulk);
document.getElementById('clearBulk').addEventListener('click', () => {
  document.getElementById('bulkInput').value = '';
  resetSessionsImportState();
});
document.getElementById('clearSessions').addEventListener('click', () => {
  if(confirm('Удалить все сессии из локальной базы?')){
    const previous=state.sessions.slice();state.sessions=[];
    if(!saveSessions()){emitDataChanged();return;}
    emitDataChanged();
    showToast('Все сессии удалены','Отменить',()=>{state.sessions=previous;if(saveSessions()){emitDataChanged();showToast('Сессии восстановлены');}else emitDataChanged();});
  }
});
document.getElementById('accountSearch')?.addEventListener('input',()=>renderAccounts());
document.getElementById('accountSort')?.addEventListener('change',()=>renderAccounts());
['historySearch','historyType','historyAccount','historyFrom','historyTo','historySort'].forEach(id=>{
  const control=document.getElementById(id);
  if(control) control.addEventListener(id==='historySearch'?'input':'change',renderHistory);
});
document.getElementById('historyReset')?.addEventListener('click',()=>{
  ['historySearch','historyFrom','historyTo'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
  ['historyType','historyAccount','historySort'].forEach(id=>{const el=document.getElementById(id);if(el)el.value=id==='historySort'?'new':'all';});
  renderHistory();
});
document.getElementById('financeTrendGranularity')?.addEventListener('change',renderFinance);
const globalPeriodControl=document.getElementById('globalPeriod');
if(globalPeriodControl)globalPeriodControl.addEventListener('change',()=>{try{localStorage.setItem('rg-analytics-period',globalPeriodControl.value);}catch(e){}renderAll();});
const dashboardMetricControl=document.getElementById('dashboardMetric');
if(dashboardMetricControl)dashboardMetricControl.addEventListener('change',renderDashboard);
['sessionSearch','sessionRange','sessionSort'].forEach(id=>document.getElementById(id)?.addEventListener(id==='sessionSearch'?'input':'change',renderSessions));
document.getElementById('exportSessionsCsv')?.addEventListener('click',exportSessionsCsv);
function bindImportFile(buttonId,inputId,textareaId){
 document.getElementById(buttonId).addEventListener('click',()=>document.getElementById(inputId).click());
 document.getElementById(inputId).addEventListener('change',async e=>{const file=e.target.files[0];if(!file)return;try{const area=document.getElementById(textareaId);area.value=await file.text();area.dispatchEvent(new Event('input',{bubbles:true}));showToast('Файл загружен: '+file.name);}catch(err){showToast('Не удалось прочитать файл');}finally{e.target.value='';}});
}
bindImportFile('sessionFileButton','sessionImportFile','bulkInput');
bindImportFile('financeFileButton','financeImportFile','financeInput');

initImportCards(state.sessions.length,state.finance.length);
renderAll();
if(storageWarnings.length) setTimeout(()=>showToast('Локальные данные: '+storageWarnings.join('; ')+'. Можно восстановить резервную копию.'),300);
