// Навигация между разделами
const {
  RUB_PER_MINUTE, normalizeAccount, accountKey, normalizeGame, gameKey,
  sessionKey, financeKey, parseFinance, parseBulk, parseDateTime, formatDateTime,
  getPeriodRange, isInPeriod, isInPreviousPeriod, dayKey, monthKey, buildMonthWindow,
  classifyBatch, sessionRecordError, financeRecordError, validateImportLog, validateBackup
} = window.RGCore;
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
let toastTimer;
function showToast(message,actionLabel,action){const toast=document.getElementById('toast');toast.replaceChildren(document.createTextNode(message));if(actionLabel&&action){const btn=document.createElement('button');btn.type='button';btn.textContent=actionLabel;btn.addEventListener('click',()=>{toast.classList.remove('show');action();},{once:true});toast.appendChild(btn);}toast.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove('show'),4200);}
// Исторические имена ключей localStorage оставлены для совместимости с уже сохранёнными данными.
const STORAGE_KEY = 'rg-analytics-demo-sessions';
const FINANCE_STORAGE_KEY = 'rg-analytics-demo-finance';
const IMPORT_LOG_KEY = 'rg-analytics-import-log';

let importLog = [];
let financeData = [];
let sessionsData = [];
let storageWarnings = [];
let savedSessionsSnapshot = '[]';
let savedFinanceSnapshot = '[]';

function writeStorage(key, value) {
  try { localStorage.setItem(key, value); return true; }
  catch (error) { showToast('Не удалось сохранить данные: ' + (error.message || error)); return false; }
}

function loadStoredImportLog() {
  const raw = localStorage.getItem(IMPORT_LOG_KEY);
  if (raw === null) return [];
  try {
    const parsed = JSON.parse(raw);
    const check = validateImportLog(parsed);
    if (!check.ok) { storageWarnings.push('Журнал импорта: повреждённые записи исключены'); return check.value || []; }
    return check.value;
  } catch (error) { storageWarnings.push('Журнал импорта: повреждённый JSON'); return []; }
}

function loadStoredArray(key, label, validator) {
  const raw = localStorage.getItem(key);
  if (raw === null) return [];
  let parsed;
  try { parsed = JSON.parse(raw); }
  catch (error) { storageWarnings.push(label + ': повреждённый JSON, данные не загружены'); return []; }
  if (!Array.isArray(parsed)) { storageWarnings.push(label + ': ожидался массив, данные не загружены'); return []; }
  const good = []; let skipped = 0;
  for (const item of parsed) {
    if (validator(item)) skipped++; else good.push(item);
  }
  if (skipped) storageWarnings.push(label + ': пропущено некорректных записей — ' + skipped);
  return good;
}

function recordImport(type, total, added, duplicates, errors=0) {
  importLog.unshift({ id: Date.now().toString(36)+Math.random().toString(36).slice(2,7), type, importedAt: new Date().toISOString(), total, added, duplicates, errors });
  importLog = importLog.slice(0,100);
  writeStorage(IMPORT_LOG_KEY, JSON.stringify(importLog));
  renderImportLog();
}
function renderImportLog() {
  const holder = document.getElementById('importLogContent'); if (!holder) return;
  if (!importLog.length) { holder.className='empty'; holder.textContent='Импортов пока нет.'; return; }
  holder.className='tablewrap';
  holder.innerHTML='<table class="session-table"><thead><tr><th>Дата и время</th><th>Тип</th><th>Распознано</th><th>Добавлено</th><th>Дубликаты</th><th>Ошибки</th></tr></thead><tbody>'+importLog.map(x=>'<tr><td>'+escapeHtml(x.importedAt?new Date(x.importedAt).toLocaleString('ru-RU'):'—')+'</td><td>'+escapeHtml(x.type)+'</td><td>'+escapeHtml(String(x.total))+'</td><td>'+escapeHtml(String(x.added))+'</td><td>'+escapeHtml(String(x.duplicates))+'</td><td>'+escapeHtml(String(x.errors||0))+'</td></tr>').join('')+'</tbody></table>';
}

importLog = loadStoredImportLog();
financeData = loadStoredArray(FINANCE_STORAGE_KEY, 'Финансовые операции', financeRecordError);
sessionsData = loadStoredArray(STORAGE_KEY, 'Сессии', sessionRecordError);
savedSessionsSnapshot = JSON.stringify(sessionsData);
savedFinanceSnapshot = JSON.stringify(financeData);
function downloadBackup() {
  const data = { format:'rg-analytics-backup', version:1, exportedAt:new Date().toISOString(), sessions:sessionsData, finance:financeData, importLog };
  const blob = new Blob([JSON.stringify(data,null,2)], {type:'application/json'});
  const url = URL.createObjectURL(blob); const a=document.createElement('a'); a.href=url; a.download='rg-analytics-backup.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000); try{localStorage.setItem('rg-analytics-last-backup',new Date().toISOString());}catch(e){} updateBackupStatus(); showToast('Резервная копия подготовлена');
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
    const prev={
      sessions:localStorage.getItem(STORAGE_KEY),
      finance:localStorage.getItem(FINANCE_STORAGE_KEY),
      log:localStorage.getItem(IMPORT_LOG_KEY),
      backup:localStorage.getItem('rg-analytics-last-backup')
    };
    const restoreValue=(key,value)=>{try{ value===null ? localStorage.removeItem(key) : localStorage.setItem(key,value); }catch(e){}};
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next.sessions));
      localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(next.finance));
      localStorage.setItem(IMPORT_LOG_KEY, JSON.stringify(next.importLog));
      localStorage.setItem('rg-analytics-last-backup', next.exportedAt || new Date().toISOString());
    } catch(error) {
      restoreValue(STORAGE_KEY, prev.sessions);
      restoreValue(FINANCE_STORAGE_KEY, prev.finance);
      restoreValue(IMPORT_LOG_KEY, prev.log);
      restoreValue('rg-analytics-last-backup', prev.backup);
      throw new Error('Не удалось сохранить восстановленные данные: '+(error.message||error));
    }
    sessionsData=next.sessions; financeData=next.finance; importLog=next.importLog;
    savedSessionsSnapshot=JSON.stringify(sessionsData); savedFinanceSnapshot=JSON.stringify(financeData);
    parsedBatch=[]; checkedBulkText=null; parsedFinanceBatch=[]; checkedFinanceText=null;
    const bulkPreview=document.getElementById('bulkPreview'); if(bulkPreview) bulkPreview.style.display='none';
    const financePreview=document.getElementById('financePreview'); if(financePreview) financePreview.style.display='none';
    const bulkStatus=document.getElementById('bulkStatus'); if(bulkStatus) bulkStatus.textContent='Данные пока не проверены';
    const financeStatus=document.getElementById('financeStatus'); if(financeStatus) financeStatus.textContent='Данные пока не проверены';
    setImportCollapsed('bulkImportCard',sessionsData.length>0); setImportCollapsed('financeImportCard',financeData.length>0);
    expandedAccounts.clear();
    renderSessions(); renderDerived(); renderImportLog(); updateShellStatus(); showToast('Резервная копия восстановлена');
  }catch(err){alert('Не удалось восстановить данные: '+err.message);}finally{e.target.value='';}
});
const money = value => new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB' }).format(value);
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}
function saveSessions() {
  const json = JSON.stringify(sessionsData);
  try { localStorage.setItem(STORAGE_KEY, json); savedSessionsSnapshot = json; }
  catch (error) {
    showToast('Не удалось сохранить сессии: ' + (error.message || error));
    try { sessionsData = JSON.parse(savedSessionsSnapshot); } catch (e) {}
    renderSessions(); renderDerived(); return false;
  }
  renderSessions();
  renderDerived();
  return true;
}
function saveFinance() {
  const json = JSON.stringify(financeData);
  try { localStorage.setItem(FINANCE_STORAGE_KEY, json); savedFinanceSnapshot = json; return true; }
  catch (error) {
    showToast('Не удалось сохранить финансовые операции: ' + (error.message || error));
    try { financeData = JSON.parse(savedFinanceSnapshot); } catch (e) {}
    renderDerived(); return false;
  }
}
function getVisibleSessions(){
 const query=(document.getElementById('sessionSearch')?.value||'').trim().toLocaleLowerCase('ru-RU'),range=document.getElementById('sessionRange')?.value||'all',sort=document.getElementById('sessionSort')?.value||'new',now=new Date();
 const floor=range==='30d'?new Date(now.getFullYear(),now.getMonth(),now.getDate()-29):range==='90d'?new Date(now.getFullYear(),now.getMonth(),now.getDate()-89):null;
 return sessionsData.filter(x=>{const hay=[x.account,x.game].join(' ').toLocaleLowerCase('ru-RU'),d=parseDateTime(x.startedAt);return(!query||hay.includes(query))&&(!floor||(d&&d>=floor));}).sort((a,b)=>{
  if(sort==='duration')return Number(b.duration)-Number(a.duration);
  if(sort==='account')return String(a.account).localeCompare(String(b.account),'ru');
  if(sort==='game')return String(a.game).localeCompare(String(b.game),'ru');
  return String(b.startedAt||'').localeCompare(String(a.startedAt||''));
 });
}
function renderSessions(){
 const minutes=sessionsData.reduce((s,x)=>s+Number(x.duration||0),0);
 document.getElementById('sessionCount').textContent=sessionsData.length.toLocaleString('ru-RU');
 document.getElementById('sessionMinutes').textContent=minutes.toLocaleString('ru-RU',{maximumFractionDigits:1});
 document.getElementById('sessionIncome').textContent=money(minutes*RUB_PER_MINUTE);
 const rows=getVisibleSessions(),holder=document.getElementById('sessionsTable'),summary=document.getElementById('sessionResultsSummary');
 const query=(document.getElementById('sessionSearch')?.value||'').trim(),range=document.getElementById('sessionRange')?.value||'all';
 if(summary)summary.textContent=query||range!=='all'?'Показано '+rows.length+' из '+sessionsData.length+' сессий':sessionsData.length.toLocaleString('ru-RU')+' сессий';
 if(!rows.length){holder.className='empty';holder.textContent=sessionsData.length?'По выбранным условиям сессии не найдены.':'Пока нет сессий. Вставьте список выше и нажмите «Проверить данные».';return;}
 holder.className='session-results';
 holder.innerHTML='<div class="tablewrap desktop-session-table" tabindex="0"><table class="session-table"><thead><tr><th>Дата и время</th><th>Аккаунт</th><th>Игра</th><th>Минуты</th><th>Доход</th><th></th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+escapeHtml(formatDateTime(x.startedAt))+'</td><td>'+escapeHtml(x.account)+'</td><td>'+escapeHtml(x.game)+'</td><td>'+Number(x.duration).toLocaleString('ru-RU',{maximumFractionDigits:1})+'</td><td>'+money(Number(x.duration)*RUB_PER_MINUTE)+'</td><td><button class="delete-session" data-delete="'+escapeHtml(x.id)+'" type="button">Удалить</button></td></tr>').join('')+'</tbody></table></div><div class="mobile-session-cards">'+rows.map(x=>'<article class="mobile-record-card"><div class="mobile-record-date">'+escapeHtml(formatDateTime(x.startedAt))+'</div><div class="mobile-record-field"><span>Аккаунт</span><strong>'+escapeHtml(x.account)+'</strong></div><div class="mobile-record-field"><span>Игра</span><strong>'+escapeHtml(x.game)+'</strong></div><div class="mobile-record-stats"><span><small>Минуты</small><strong>'+Number(x.duration).toLocaleString('ru-RU',{maximumFractionDigits:1})+'</strong></span><span><small>Доход</small><strong>'+money(Number(x.duration)*RUB_PER_MINUTE)+'</strong></span><button class="delete-session" data-delete="'+escapeHtml(x.id)+'" type="button">Удалить</button></div></article>').join('')+'</div>';
 holder.querySelectorAll('[data-delete]').forEach(btn=>btn.addEventListener('click',()=>{const removed=sessionsData.find(x=>String(x.id)===btn.dataset.delete);if(!removed)return;sessionsData=sessionsData.filter(x=>String(x.id)!==btn.dataset.delete);if(!saveSessions())return;showToast('Сессия удалена','Отменить',()=>{sessionsData.push(removed);if(saveSessions())showToast('Сессия восстановлена');});}));
}
function exportSessionsCsv(){
 const visible=getVisibleSessions();if(!visible.length){showToast('Нет сессий для экспорта');return;}
 const q=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
 const rows=[['Дата и время','Аккаунт','Игра','Минуты','Расчётный доход, ₽'],...visible.map(x=>[x.startedAt,x.account,x.game,x.duration,(Number(x.duration)*RUB_PER_MINUTE).toFixed(2).replace('.',',')])];
 const blob=new Blob(['\uFEFF'+rows.map(row=>row.map(q).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download='rg-rentals.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);showToast('CSV-файл подготовлен');
}
function groupBy(list, keyFn) { const map = new Map(); list.forEach(item => { const key = keyFn(item); if (!map.has(key)) map.set(key, []); map.get(key).push(item); }); return map; }
const expandedAccounts = new Set();
function renderAccounts(accountStats) {
  const search = (document.getElementById('accountSearch')?.value || '').trim().toLocaleLowerCase('ru-RU');
  const sortMode = document.getElementById('accountSort')?.value || 'income';
  const periodMode=document.getElementById('globalPeriod')?.value||'30d';
  const period=getPeriodRange(periodMode,new Date());
  const periodRows=sessionsData.filter(row=>isInPeriod(row.startedAt,period));
  const allIncome=periodRows.reduce((sum,row)=>sum+Number(row.duration||0)*RUB_PER_MINUTE,0);
  const allTimeIncome=sessionsData.reduce((sum,row)=>sum+Number(row.duration||0)*RUB_PER_MINUTE,0);
  const gameDisplay=new Map(); for(const x of sessionsData){const k=gameKey(x.game);if(k&&!gameDisplay.has(k))gameDisplay.set(k,normalizeGame(x.game));}
  const accountRows = accountStats.map(([name, stats]) => {
    const key = accountKey(name);
    const rows = sessionsData.filter(item => accountKey(item.account) === key);
    const last = rows.slice().sort((a,b)=>b.startedAt.localeCompare(a.startedAt))[0];
    const gameMap = new Map();
    rows.forEach(row=>{
      const key=gameKey(row.game);
      const current=gameMap.get(key)||{name:gameDisplay.get(key)||normalizeGame(row.game)||'Без названия',count:0,minutes:0,income:0};
      current.count++;current.minutes+=Number(row.duration||0);current.income+=Number(row.duration||0)*RUB_PER_MINUTE;
      gameMap.set(key,current);
    });
    const games=[...gameMap.values()].sort((a,b)=>b.income-a.income);
    const income=Number(stats.income)||0, minutes=Number(stats.minutes)||0, count=Number(stats.count)||0;
    const periodAccountIncome=periodRows.filter(row=>accountKey(row.account)===key).reduce((sum,row)=>sum+Number(row.duration||0)*RUB_PER_MINUTE,0);
    return {name,...stats,income,minutes,count,lastAt:last?.startedAt||'',games,rows:rows.sort((a,b)=>b.startedAt.localeCompare(a.startedAt)),average:count?minutes/count:0,averageIncome:count?income/count:0,share:allIncome?periodAccountIncome/allIncome*100:0,shareAll:allTimeIncome?income/allTimeIncome*100:0};
  }).filter(item => item.name.toLocaleLowerCase('ru-RU').includes(search) || accountKey(item.name).includes(search) || item.games.some(game=>game.name.toLocaleLowerCase('ru-RU').includes(search)));
  accountRows.sort((a,b) => {
    if (sortMode === 'name') return a.name.localeCompare(b.name,'ru');
    if (sortMode === 'minutes') return b.minutes-a.minutes;
    if (sortMode === 'count') return b.count-a.count;
    if (sortMode === 'recent') return b.lastAt.localeCompare(a.lastAt);
    return b.income-a.income;
  });
  const countNode=document.getElementById('accountResultsCount');
  if(countNode)countNode.textContent=accountRows.length.toLocaleString('ru-RU');
  const holder=document.getElementById('accountsContent');
  if(!accountRows.length){
    holder.innerHTML='<div class="card empty">'+(accountStats.length?'По этому запросу аккаунты не найдены.':'Аккаунты появятся здесь после импорта сессий.')+'</div>';
    return;
  }
  holder.innerHTML='<div class="account-list">'+accountRows.map((item,accountIndex)=>{
    const expanded=expandedAccounts.has(item.name);
    const gameRows=item.games.slice(0,8).map(game=>'<div class="account-game-row"><span>'+escapeHtml(game.name)+'</span><strong>'+game.count.toLocaleString('ru-RU')+' сесс. · '+game.minutes.toLocaleString('ru-RU',{maximumFractionDigits:1})+' мин. · '+money(game.income)+'</strong></div>').join('');
    const monthTotals=new Map();
    item.rows.forEach(row=>{const d=parseDateTime(row.startedAt);if(d){const key=monthKey(d);monthTotals.set(key,(monthTotals.get(key)||0)+Number(row.duration||0)*RUB_PER_MINUTE);}});
    const monthKeys=[...monthTotals.keys()].sort();
    const monthlyTrend=buildMonthWindow(monthKeys).map(key=>{const [yy,mm]=key.split('-').map(Number);const d=new Date(yy,mm-1,1);return {label:d.toLocaleDateString('ru-RU',{month:'short',year:'2-digit'}),value:monthTotals.get(key)||0};});
    const monthlyChart=monthlyTrend.length?renderAccountMonthlyChart(monthlyTrend,'accountTrend'+accountIndex): '<div class="empty trend-empty">Недостаточно данных для помесячного графика.</div>';
    const detail=expanded?'<section class="account-detail"><div class="account-detail-head"><strong>Подробная статистика аккаунта</strong><span class="sub">За всё время</span></div><div class="account-detail-metrics"><div><small>Доход за всё время</small><strong>'+money(item.income)+'</strong></div><div><small>Доля общего дохода</small><strong>'+item.shareAll.toLocaleString('ru-RU',{maximumFractionDigits:1})+'%</strong></div><div><small>Средняя продолжительность</small><strong>'+item.average.toLocaleString('ru-RU',{maximumFractionDigits:1})+' мин.</strong></div><div><small>Уникальных игр</small><strong>'+item.games.length.toLocaleString('ru-RU')+'</strong></div></div><div class="account-detail-section"><strong>Динамика дохода по месяцам</strong><div class="sub">Последние 12 месяцев с данными · расчётный доход</div>'+monthlyChart+'</div><div class="account-detail-section"><strong>Статистика игр</strong>'+(gameRows||'<p class="sub">Нет данных об играх.</p>')+'</div><div class="account-detail-section"><strong>Последние сессии</strong><div class="tablewrap desktop-account-history" tabindex="0"><table class="session-table"><thead><tr><th>Дата и время</th><th>Игра</th><th>Мин.</th><th>Доход</th></tr></thead><tbody>'+item.rows.slice(0,20).map(row=>'<tr><td>'+escapeHtml(formatDateTime(row.startedAt))+'</td><td>'+escapeHtml(row.game)+'</td><td>'+Number(row.duration).toLocaleString('ru-RU',{maximumFractionDigits:1})+'</td><td>'+money(Number(row.duration)*RUB_PER_MINUTE)+'</td></tr>').join('')+'</tbody></table></div><div class="mobile-account-history">'+item.rows.slice(0,20).map(row=>'<article class="mobile-record-card"><div class="mobile-record-date">'+escapeHtml(formatDateTime(row.startedAt))+'</div><div class="mobile-record-field"><span>Игра</span><strong>'+escapeHtml(row.game)+'</strong></div><div class="mobile-record-stats"><span><small>Минуты</small><strong>'+Number(row.duration).toLocaleString('ru-RU',{maximumFractionDigits:1})+'</strong></span><span><small>Доход</small><strong>'+money(Number(row.duration)*RUB_PER_MINUTE)+'</strong></span></div></article>').join('')+'</div>'+(item.rows.length>20?'<div class="sub">Показаны последние 20 из '+item.rows.length+' записей.</div>':'')+'</div></section>':'';
    const shareLabel=periodMode==='all'?'Доля дохода · за всё время':'Доля дохода · за выбранный период';
    return '<article class="account-row premium-account-card'+(expanded?' expanded':'')+'"><div class="premium-account-head"><div class="account-identity"><h2>'+escapeHtml(item.name)+'</h2><span class="sub">Последняя сессия · '+(item.lastAt?escapeHtml(formatDateTime(item.lastAt)):'нет данных')+'</span></div></div><div class="premium-account-primary"><div class="premium-account-stat premium-income"><small>Доход</small><strong>'+money(item.income)+'</strong></div><div class="premium-account-stat"><small>Сессии</small><strong>'+item.count.toLocaleString('ru-RU')+'</strong></div><div class="premium-account-stat"><small>Минуты</small><strong>'+item.minutes.toLocaleString('ru-RU',{maximumFractionDigits:1})+'</strong></div></div><div class="premium-account-secondary"><div><small>Средний доход за сессию</small><strong>'+money(item.averageIncome)+'</strong></div><div><small>Средняя длительность</small><strong>'+item.average.toLocaleString('ru-RU',{maximumFractionDigits:1})+' мин.</strong></div></div><div class="premium-account-share"><div class="premium-share-track"><span style="width:'+Math.max(0,Math.min(100,item.share)).toFixed(2)+'%"></span></div><div class="premium-share-label"><span>'+shareLabel+'</span><strong>'+item.share.toLocaleString('ru-RU',{maximumFractionDigits:1})+'%</strong></div></div><button class="account-toggle premium-account-toggle" type="button" data-account-toggle="'+escapeHtml(item.name)+'" aria-expanded="'+String(expanded)+'">'+(expanded?'Скрыть':'Подробнее')+' <span aria-hidden="true">→</span></button>'+detail+'</article>';
  }).join('')+'</div>';
  holder.querySelectorAll('[data-account-toggle]').forEach(button=>button.addEventListener('click',()=>{
    const name=button.getAttribute('data-account-toggle');
    if(expandedAccounts.has(name))expandedAccounts.delete(name);else expandedAccounts.add(name);
    renderAccounts(accountStats);
  }));
}
function compactTrendValue(value,kind){const n=Number(value)||0;return n>=10000?(n/1000).toLocaleString('ru-RU',{maximumFractionDigits:0})+' тыс.':Math.round(n).toLocaleString('ru-RU');}
function trendPointText(value,kind){return kind==='income'||kind==='payout'?money(value):(Number(value)||0).toLocaleString('ru-RU',{maximumFractionDigits:1})+(kind==='minutes'||kind==='balance'?' мин.':kind==='sessions'?' сессий':'');}
function renderAccountMonthlyChart(items,uid){
 const W=760,H=330,L=66,R=22,T=28,B=58,PW=W-L-R,PH=H-T-B;
 const values=items.map(x=>Math.max(0,Number(x.value)||0)),maxRaw=Math.max(1,...values),step=Math.pow(10,Math.floor(Math.log10(maxRaw))),max=Math.ceil(maxRaw/(step/2))*(step/2)||1;
 const x=i=>L+(items.length===1?PW/2:PW*i/(items.length-1)),y=v=>T+PH-(v/max)*PH;
 const points=values.map((v,i)=>({x:x(i),y:y(v),v,label:items[i].label}));
 const path=points.map((p,i)=>(i?'L':'M')+p.x.toFixed(1)+' '+p.y.toFixed(1)).join(' ');
 const area=path+' L '+points[points.length-1].x.toFixed(1)+' '+(T+PH)+' L '+points[0].x.toFixed(1)+' '+(T+PH)+' Z';
 let grid='';
 for(let i=0;i<=4;i++){const value=max*i/4,yy=y(value);grid+='<line class="account-chart-grid" x1="'+L+'" y1="'+yy.toFixed(1)+'" x2="'+(W-R)+'" y2="'+yy.toFixed(1)+'"></line><text class="account-chart-y" x="'+(L-12)+'" y="'+(yy+4).toFixed(1)+'" text-anchor="end">'+compactTrendValue(value,'income')+'</text>';}
 const gap=items.length>1?PW/(items.length-1):PW*.5,bw=Math.min(34,Math.max(12,gap*.48));
 const bars=points.map(p=>'<rect class="account-chart-bar" x="'+(p.x-bw/2).toFixed(1)+'" y="'+p.y.toFixed(1)+'" width="'+bw.toFixed(1)+'" height="'+Math.max(0,T+PH-p.y).toFixed(1)+'" rx="5"><title>'+escapeHtml(p.label)+' · '+trendPointText(p.v,'income')+'</title></rect>').join('');
 const marks=points.map((p,i)=>'<circle class="account-chart-point" cx="'+p.x.toFixed(1)+'" cy="'+p.y.toFixed(1)+'" r="5"><title>'+escapeHtml(p.label)+' · '+trendPointText(p.v,'income')+'</title></circle>').join('');
 const labels=points.map((p,i)=>'<text class="account-chart-x" x="'+p.x.toFixed(1)+'" y="'+(H-22)+'" text-anchor="'+(i===0?'start':i===points.length-1?'end':'middle')+'">'+escapeHtml(p.label)+'</text>').join('');
 const total=values.reduce((a,b)=>a+b,0),peak=Math.max(...values),peakIndex=values.indexOf(peak),average=total/values.length;
 return '<div class="account-chart-shell"><div class="account-chart-summary"><div><span>За период</span><strong>'+money(total)+'</strong></div><div><span>В среднем за месяц</span><strong>'+money(average)+'</strong></div><div><span>Лучший месяц</span><strong>'+escapeHtml(items[peakIndex].label)+' · '+money(peak)+'</strong></div></div><div class="account-chart-legend"><span><i></i> Доход за месяц</span><span class="account-chart-period">'+items.length+' '+(items.length===1?'месяц':'мес.')+'</span></div><svg class="account-monthly-svg" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Помесячная динамика дохода аккаунта"><title>Помесячная динамика дохода аккаунта</title><defs><linearGradient id="'+uid+'Fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="var(--green)" stop-opacity=".20"></stop><stop offset="100%" stop-color="var(--green)" stop-opacity=".015"></stop></linearGradient></defs>'+grid+'<path class="account-chart-area" d="'+area+'" fill="url(#'+uid+'Fill)"></path>'+bars+'<path class="account-chart-line" d="'+path+'"></path>'+marks+labels+'</svg></div>';
}
function renderTrendSvg(items,label,uid,kind,priorValues){
 if(!items.length)return '<div class="empty trend-empty">Нет данных за выбранный период.</div>';
 const W=760,H=248,L=54,R=18,T=18,B=36,PW=W-L-R,PH=H-T-B;
 const values=items.map(x=>Math.max(0,Number(x.value)||0)), prior=(priorValues||[]).map(x=>Math.max(0,Number(x)||0)), max=Math.max(1,...values,...prior),pts=[];
 values.forEach((v,i)=>pts.push({x:items.length===1?L+PW/2:L+PW*i/(items.length-1),y:T+PH-v/max*PH,v,label:items[i].label}));
 const path=ps=>ps.map((p,i)=>(i?'L':'M')+p.x.toFixed(1)+' '+p.y.toFixed(1)).join(' ');
 const line=path(pts),area=line+' L '+pts[pts.length-1].x.toFixed(1)+' '+(T+PH)+' L '+pts[0].x.toFixed(1)+' '+(T+PH)+' Z';
 const priorPts=prior.map((v,i)=>({x:items.length===1?L+PW/2:L+PW*i/(items.length-1),y:T+PH-v/max*PH,v})),priorLine=path(priorPts);
 let grid='';
 for(let i=0;i<4;i++){const y=T+PH-PH*i/3;grid+='<line class="gridline" x1="'+L+'" y1="'+y.toFixed(1)+'" x2="'+(W-R)+'" y2="'+y.toFixed(1)+'"></line><text x="'+(L-9)+'" y="'+(y+3).toFixed(1)+'" text-anchor="end">'+compactTrendValue(max*i/3,kind)+'</text>';}
 const marks=pts.map(p=>'<circle class="trend-point" cx="'+p.x.toFixed(1)+'" cy="'+p.y.toFixed(1)+'" r="'+(items.length>45?2.7:4)+'" tabindex="0"><title>'+escapeHtml(p.label)+' · '+trendPointText(p.v,kind)+'</title></circle>').join('');
 const n=Math.min(6,items.length),ids=[...new Set(Array.from({length:n},(_,i)=>Math.round(i*(items.length-1)/Math.max(1,n-1))))];
 const labels=ids.map(i=>'<text x="'+pts[i].x.toFixed(1)+'" y="'+(H-8)+'" text-anchor="'+(i===0?'start':i===items.length-1?'end':'middle')+'">'+escapeHtml(pts[i].label)+'</text>').join('');
 return '<svg class="trend-svg" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+escapeHtml(label)+'"><title>'+escapeHtml(label)+'</title><defs><linearGradient id="'+uid+'" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="var(--green)" stop-opacity=".24"></stop><stop offset="100%" stop-color="var(--green)" stop-opacity="0"></stop></linearGradient></defs>'+grid+'<path class="trend-area" d="'+area+'" style="fill:url(#'+uid+')"></path><path class="trend-line" d="'+line+'"></path>'+(prior.length?'<path class="trend-prior" d="'+priorLine+'"></path>':'')+marks+labels+'</svg>';
}
function renderDashboardTrendSvg(items,label,uid,kind,priorValues){
 if(!items.length)return '<div class="empty trend-empty">Нет данных за выбранный период.</div>';
 const W=760,H=270,L=48,R=18,T=20,B=38,PW=W-L-R,PH=H-T-B;
 const values=items.map(x=>Math.max(0,Number(x.value)||0)),prior=(priorValues||[]).map(x=>Math.max(0,Number(x)||0)),max=Math.max(1,...values,...prior);
 const pts=values.map((v,i)=>({x:items.length===1?L+PW/2:L+PW*i/(items.length-1),y:T+PH-v/max*PH,v,label:items[i].label}));
 const smooth=ps=>{if(ps.length<2)return ps.length?'M '+ps[0].x+' '+ps[0].y:'';let d='M '+ps[0].x.toFixed(1)+' '+ps[0].y.toFixed(1);for(let i=0;i<ps.length-1;i++){const a=ps[i],b=ps[i+1],dx=(b.x-a.x)/3;d+=' C '+(a.x+dx).toFixed(1)+' '+a.y.toFixed(1)+', '+(b.x-dx).toFixed(1)+' '+b.y.toFixed(1)+', '+b.x.toFixed(1)+' '+b.y.toFixed(1);}return d;};
 const line=smooth(pts),area=line+' L '+pts[pts.length-1].x.toFixed(1)+' '+(T+PH)+' L '+pts[0].x.toFixed(1)+' '+(T+PH)+' Z';
 const priorPts=prior.map((v,i)=>({x:items.length===1?L+PW/2:L+PW*i/(items.length-1),y:T+PH-v/max*PH})),priorLine=smooth(priorPts);
 let grid='';for(let i=0;i<5;i++){const v=max*i/4,y=T+PH-PH*i/4;grid+='<line class="dashboard-gridline" x1="'+L+'" y1="'+y.toFixed(1)+'" x2="'+(W-R)+'" y2="'+y.toFixed(1)+'"></line><text x="'+(L-10)+'" y="'+(y+4).toFixed(1)+'" text-anchor="end">'+compactTrendValue(v,kind)+'</text>';}
 const n=Math.min(6,items.length),ids=[...new Set(Array.from({length:n},(_,i)=>Math.round(i*(items.length-1)/Math.max(1,n-1))))],labels=ids.map(i=>'<text x="'+pts[i].x.toFixed(1)+'" y="'+(H-9)+'" text-anchor="'+(i===0?'start':i===items.length-1?'end':'middle')+'">'+escapeHtml(pts[i].label)+'</text>').join('');
 const last=pts[pts.length-1],marks=pts.map(p=>'<circle class="dashboard-hit" cx="'+p.x.toFixed(1)+'" cy="'+p.y.toFixed(1)+'" r="9" tabindex="0"><title>'+escapeHtml(p.label)+' · '+trendPointText(p.v,kind)+'</title></circle>').join('');
 return '<svg class="dashboard-trend-svg" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+escapeHtml(label)+'"><title>'+escapeHtml(label)+'</title><defs><linearGradient id="'+uid+'" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="#f47721" stop-opacity=".38"></stop><stop offset="100%" stop-color="#f47721" stop-opacity=".015"></stop></linearGradient><filter id="'+uid+'Glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="5" result="blur"></feGaussianBlur><feMerge><feMergeNode in="blur"></feMergeNode><feMergeNode in="SourceGraphic"></feMergeNode></feMerge></filter></defs>'+grid+'<path class="dashboard-trend-area" d="'+area+'" fill="url(#'+uid+')"></path>'+(prior.length?'<path class="dashboard-trend-prior" d="'+priorLine+'"></path>':'')+'<path class="dashboard-trend-line" d="'+line+'"></path>'+marks+'<circle class="dashboard-trend-last-glow" cx="'+last.x.toFixed(1)+'" cy="'+last.y.toFixed(1)+'" r="10" filter="url(#'+uid+'Glow)"></circle><circle class="dashboard-trend-last" cx="'+last.x.toFixed(1)+'" cy="'+last.y.toFixed(1)+'" r="5.5"></circle>'+labels+'</svg>';
}
function renderAnalytics() {
  const target = document.getElementById('analyticsContent');
  if (!target) return;
  const mode = document.getElementById('globalPeriod')?.value || '30d';
  const period = getPeriodRange(mode, new Date());
  const rows = sessionsData.filter(item => isInPeriod(item.startedAt, period));
  const dailyMode = mode === '30d' || mode === 'month';
  const minutes = rows.reduce((sum,x)=>sum+Number(x.duration||0),0);
  const income = minutes*RUB_PER_MINUTE;
  const average = rows.length ? minutes/rows.length : 0;
  const averageIncome = rows.length ? income/rows.length : 0;
  const summarize = (keyFn) => {
    const groups=groupBy(rows,keyFn);
    return [...groups].map(([name,list])=>{
      const mins=list.reduce((sum,x)=>sum+Number(x.duration||0),0);
      const revenue=mins*RUB_PER_MINUTE;
      return {name,count:list.length,minutes:mins,income:revenue,avgIncome:revenue/list.length,share:income?revenue/income*100:0,avgMinutes:mins/list.length};
    });
  };
  const accountDisplay=new Map(); for(const x of sessionsData){const k=accountKey(x.account);if(!accountDisplay.has(k))accountDisplay.set(k,normalizeAccount(x.account));}
  const gameDisplay=new Map(); for(const x of sessionsData){const k=gameKey(x.game);if(!gameDisplay.has(k))gameDisplay.set(k,normalizeGame(x.game));}
  const accountRows=summarize(x=>accountKey(x.account)).map(x=>({...x,name:accountDisplay.get(x.name)||x.name})).sort((a,b)=>b.income-a.income);
  const gameRows=summarize(x=>gameKey(x.game)).map(x=>({...x,name:gameDisplay.get(x.name)||x.name})).sort((a,b)=>b.income-a.income);
  const comboRows=summarize(x=>accountKey(x.account)+'|||'+gameKey(x.game)).sort((a,b)=>b.income-a.income).slice(0,10);
  const bucket = new Map();
  const bucketKey = d => dailyMode ? dayKey(d) : monthKey(d);
  rows.forEach(item=>{
    const d=parseDateTime(item.startedAt); if(!d) return;
    const key=bucketKey(d);
    bucket.set(key,(bucket.get(key)||0)+Number(item.duration||0)*RUB_PER_MINUTE);
  });
  let keys=[];
  if(dailyMode){for(let d=new Date(period.start);d<period.end;d.setDate(d.getDate()+1))keys.push(dayKey(d));}
  else if(mode==='year'){for(let i=0;i<12;i++)keys.push(monthKey(new Date(period.start.getFullYear(),period.start.getMonth()+i,1)));}
  else if(rows.length){const dts=rows.map(x=>parseDateTime(x.startedAt)).filter(Boolean).sort((a,b)=>a-b);let d=new Date(dts[0].getFullYear(),dts[0].getMonth(),1),end=new Date(dts[dts.length-1].getFullYear(),dts[dts.length-1].getMonth(),1);while(d<=end){keys.push(monthKey(d));d.setMonth(d.getMonth()+1);}}
  const trend=renderTrendSvg(keys.map(key=>({label:dailyMode?key.slice(8,10)+'.'+key.slice(5,7):key.slice(5,7)+'.'+key.slice(2,4),value:bucket.get(key)||0})),'Динамика расчётного дохода','analyticsFill','income');
  const renderRankTable=(list,kind)=>{
    if(!list.length) return '<div class="empty">Нет данных за выбранный период</div>';
    const maxIncome=Math.max(1,...list.map(x=>x.income));
    const label=kind==='account'?'Аккаунт':'Игра';
    return '<div class="tablewrap" tabindex="0"><table class="analytics-table"><thead><tr><th>#</th><th>'+label+'</th><th>Сессии</th><th>Минуты</th><th>Доход</th><th>Средний доход</th><th>Доля</th></tr></thead><tbody>'+list.map((x,i)=>'<tr><td class="analytics-rank">'+(i+1)+'</td><td><strong>'+escapeHtml(x.name||'—')+'</strong><div class="analytics-barline"><span style="width:'+(x.income/maxIncome*100)+'%"></span></div></td><td>'+x.count.toLocaleString('ru-RU')+'</td><td>'+x.minutes.toLocaleString('ru-RU',{maximumFractionDigits:1})+'</td><td>'+money(x.income)+'</td><td>'+money(x.avgIncome)+'</td><td>'+x.share.toLocaleString('ru-RU',{maximumFractionDigits:1})+'%</td></tr>').join('')+'</tbody></table></div>';
  };
  const comboTable=comboRows.length?'<div class="tablewrap" tabindex="0"><table class="analytics-table"><thead><tr><th>#</th><th>Аккаунт</th><th>Игра</th><th>Сессии</th><th>Минуты</th><th>Доход</th></tr></thead><tbody>'+comboRows.map((x,i)=>{const parts=x.name.split('|||');const an=accountDisplay.get(parts[0])||parts[0],gn=gameDisplay.get(parts[1])||parts[1];return '<tr><td class="analytics-rank">'+(i+1)+'</td><td>'+escapeHtml(an)+'</td><td>'+escapeHtml(gn)+'</td><td>'+x.count.toLocaleString('ru-RU')+'</td><td>'+x.minutes.toLocaleString('ru-RU',{maximumFractionDigits:1})+'</td><td>'+money(x.income)+'</td></tr>';}).join('')+'</tbody></table></div>':'<div class="empty">Нет данных</div>';
  target.innerHTML='<div class="analytics-kpis"><div class="card"><div class="metric-label">Расчётный доход</div><div class="metric">'+money(income)+'</div><div class="hint">По сессиям за период</div></div><div class="card"><div class="metric-label">Средний доход с сессии</div><div class="metric">'+money(averageIncome)+'</div><div class="hint">На одну сессию</div></div><div class="card"><div class="metric-label">Всего сессий</div><div class="metric">'+rows.length.toLocaleString('ru-RU')+'</div><div class="hint">За выбранный период</div></div><div class="card"><div class="metric-label">Средняя длительность</div><div class="metric">'+average.toLocaleString('ru-RU',{maximumFractionDigits:1})+' мин.</div><div class="hint">На одну сессию</div></div></div><div class="card"><h2>Динамика расчётного дохода</h2><div class="sub">'+(dailyMode?'По дням':'По месяцам')+' · ₽</div>'+trend+'</div><div class="analytics-layout"><div class="card"><h2>Доходность аккаунтов</h2><div class="sub">Рейтинг по суммарному доходу; доля — от общего дохода периода</div>'+renderRankTable(accountRows,'account')+'</div><div class="card"><h2>Доходность игр</h2><div class="sub">Рейтинг по суммарному доходу; средний доход — на одну сессию</div>'+renderRankTable(gameRows,'game')+'</div></div><div class="card" style="margin-top:16px"><h2>Самые доходные сочетания «аккаунт + игра»</h2><div class="sub">Топ-10 сочетаний по суммарному расчётному доходу за выбранный период</div>'+comboTable+'</div><p class="sub" style="margin-top:12px">Доход рассчитан по тарифу 3,50 ₽/час. Это выручка по сессиям, а не чистая прибыль: расходы и себестоимость в импортируемых данных не учитываются. Финансовые выплаты и баланс RG в эти показатели не включены.</p>';
}

function renderHistory() {
  const target=document.getElementById('historyFeed');
  if(!target) return;
  const accountSelect=document.getElementById('historyAccount');
  const currentAccount=accountSelect?.value||'all';
  const accountDisplay=new Map(); for(const x of sessionsData){const k=accountKey(x.account);if(k&&!accountDisplay.has(k))accountDisplay.set(k,normalizeAccount(x.account));}
  const accounts=[...accountDisplay.values()].sort((a,b)=>a.localeCompare(b,'ru'));
  const options='<option value="all">Все аккаунты</option>'+accounts.map(x=>'<option value="'+escapeHtml(x)+'">'+escapeHtml(x)+'</option>').join('');
  if(accountSelect && accountSelect.dataset.options!==options){
    accountSelect.innerHTML=options; accountSelect.dataset.options=options;
    if(accounts.includes(currentAccount)) accountSelect.value=currentAccount;
  }
  const query=(document.getElementById('historySearch')?.value||'').trim().toLocaleLowerCase('ru-RU');
  const type=document.getElementById('historyType')?.value||'all';
  const account=accountSelect?.value||'all';
  const from=document.getElementById('historyFrom')?.value||'';
  const to=document.getElementById('historyTo')?.value||'';
  const sort=document.getElementById('historySort')?.value||'new';
  const records=[
    ...sessionsData.map(x=>({kind:'session',date:x.startedAt,account:normalizeAccount(x.account)||'',game:x.game||'',description:'Сессия · '+(x.game||''),minutes:Number(x.duration)||0,amount:(Number(x.duration)||0)*RUB_PER_MINUTE,source:x})),
    ...financeData.map(x=>({kind:'finance',date:x.timestamp||'',account:'',game:'',description:x.description||'Финансовая операция',minutes:null,amount:x.amount,source:x}))
  ].filter(x=>{
    if(type!=='all'&&x.kind!==type)return false;
    if(account!=='all'&&accountKey(x.account)!==accountKey(account))return false;
    const day=String(x.date).slice(0,10);
    if(from&&day<from)return false;
    if(to&&day>to)return false;
    const hay=[x.date,x.account,x.game,x.description,formatDateTime(x.date)].join(' ').toLocaleLowerCase('ru-RU');
    return !query||hay.includes(query);
  }).sort((a,b)=>sort==='old'?a.date.localeCompare(b.date):b.date.localeCompare(a.date));
  const count=document.getElementById('historyCount');
  const breakdown=document.getElementById('historyBreakdown');
  if(count)count.textContent=records.length.toLocaleString('ru-RU')+' записей';
  if(breakdown)breakdown.textContent=records.filter(x=>x.kind==='session').length+' сессий · '+records.filter(x=>x.kind==='finance').length+' финансовых операций';
  if(!records.length){target.innerHTML='<div class="empty">По выбранным фильтрам записей нет.</div>';return;}
  const historyRows=records.map(x=>{
    if(x.kind==='session')return '<tr><td>'+escapeHtml(formatDateTime(x.date))+'</td><td><span class="history-type">Сессия</span></td><td>'+escapeHtml(x.account)+'</td><td>'+escapeHtml(x.game)+'</td><td>'+x.minutes.toLocaleString('ru-RU',{maximumFractionDigits:1})+'</td><td>'+money(x.amount)+'</td></tr>';
    const f=x.source;
    return '<tr><td>'+escapeHtml(formatDateTime(x.date))+'</td><td><span class="history-type">Финансы</span></td><td>'+escapeHtml(x.description)+'</td><td>—</td><td>'+escapeHtml(f.quantityRaw||'—')+'</td><td>'+escapeHtml(f.amountRaw||'—')+'</td></tr>';
  }).join('');
  const historyCards=records.map(x=>{
    const finance=x.kind==='finance',f=x.source;
    return '<article class="mobile-record-card"><div class="mobile-record-date">'+escapeHtml(formatDateTime(x.date))+'</div><div class="mobile-record-field"><span>Тип</span><strong>'+(finance?'Финансовая операция':'Сессия')+'</strong></div><div class="mobile-record-field"><span>'+(finance?'Операция':'Аккаунт')+'</span><strong>'+escapeHtml(finance?x.description:x.account)+'</strong></div>'+(finance?'':'<div class="mobile-record-field"><span>Игра</span><strong>'+escapeHtml(x.game)+'</strong></div>')+'<div class="mobile-record-stats"><span><small>'+(finance?'Количество':'Минуты')+'</small><strong>'+escapeHtml(finance?(f.quantityRaw||'—'):x.minutes.toLocaleString('ru-RU',{maximumFractionDigits:1}))+'</strong></span><span><small>'+(finance?'Сумма':'Доход')+'</small><strong>'+escapeHtml(finance?(f.amountRaw||'—'):money(x.amount))+'</strong></span></div></article>';
  }).join('');
  target.innerHTML='<div class="tablewrap desktop-history-table" tabindex="0"><table class="session-table"><thead><tr><th>Дата и время</th><th>Тип</th><th>Аккаунт / операция</th><th>Игра</th><th>Минуты</th><th>Сумма / доход</th></tr></thead><tbody>'+historyRows+'</tbody></table></div><div class="mobile-history-cards">'+historyCards+'</div>';
}
function renderDerived(){
 const totalMinutes=sessionsData.reduce((s,x)=>s+Number(x.duration||0),0);
 const accounts=groupBy(sessionsData,x=>accountKey(x.account));
 const accountStats=[...accounts].map(([key,rows])=>{
   const minutes=rows.reduce((s,x)=>s+Number(x.duration||0),0);
   const games=new Set(rows.map(x=>gameKey(x.game))).size;
   return [normalizeAccount(rows[0]?.account||key),{count:rows.length,minutes,income:minutes*RUB_PER_MINUTE,games}];
 }).sort((a,b)=>b[1].minutes-a[1].minutes);
 const accountDisplay=new Map(); for(const x of sessionsData){const k=accountKey(x.account);if(!accountDisplay.has(k))accountDisplay.set(k,normalizeAccount(x.account));}
 const gameDisplay=new Map(); for(const x of sessionsData){const k=gameKey(x.game);if(!gameDisplay.has(k))gameDisplay.set(k,normalizeGame(x.game));}
 const mode=document.getElementById('globalPeriod')?.value||'30d';
 const metricMode=document.getElementById('dashboardMetric')?.value||'income';
 const now=new Date();
 const period=getPeriodRange(mode,now);
 const validDate=x=>parseDateTime(x.startedAt);
 const sessions=mode==='all'?sessionsData.filter(x=>validDate(x)):sessionsData.filter(x=>isInPeriod(x.startedAt,period));
 const previous=period.compare?sessionsData.filter(x=>isInPreviousPeriod(x.startedAt,period)):[];
 const mins=sessions.reduce((s,x)=>s+Number(x.duration||0),0),income=mins*RUB_PER_MINUTE;
 const prevMins=previous.reduce((s,x)=>s+Number(x.duration||0),0),prevIncome=prevMins*RUB_PER_MINUTE;
 const k=document.querySelectorAll('#dashboard .dashboard-kpis .metric');
 if(k.length>=4){k[0].textContent=money(income);k[2].textContent=mins.toLocaleString('ru-RU',{maximumFractionDigits:1});k[3].textContent=sessions.length.toLocaleString('ru-RU');}
 const delta=(id,current,prior)=>{
  const el=document.getElementById(id);if(!el)return;
  el.className='delta '+(!period.compare?'neutral':current>prior?'up':current<prior?'down':'neutral');
  if(!period.compare){el.textContent='Сравнение периодов отключено';return;}
  if(prior===0){el.textContent=current===0?'Без изменений':'Нет данных в предыдущем периоде';return;}
  const pct=(current-prior)/prior*100,sign=pct>0?'+':'';
  el.textContent=sign+pct.toLocaleString('ru-RU',{maximumFractionDigits:1})+'% к предыдущему периоду';
 };
 delta('incomeDelta',income,prevIncome);delta('minutesDelta',mins,prevMins);delta('sessionsDelta',sessions.length,previous.length);
 const dailyMode=mode==='30d'||mode==='month';
 const aggregate=list=>{const out=new Map();list.forEach(x=>{const d=validDate(x);if(!d)return;const id=dailyMode?dayKey(d):monthKey(d),v=out.get(id)||{income:0,minutes:0,sessions:0};v.minutes+=Number(x.duration||0);v.income+=Number(x.duration||0)*RUB_PER_MINUTE;v.sessions++;out.set(id,v);});return out;};
 const buckets=aggregate(sessions),priorBuckets=aggregate(previous),keys=[];
 if(dailyMode){for(let d=new Date(period.start);d<period.end;d.setDate(d.getDate()+1))keys.push(dayKey(d));}
 else if(mode==='year'){for(let i=0;i<12;i++){const d=new Date(period.start.getFullYear(),period.start.getMonth()+i,1);keys.push(monthKey(d));}}
 else {const ds=sessions.map(validDate).filter(Boolean);if(ds.length){const first=ds.reduce((a,b)=>a<b?a:b),last=ds.reduce((a,b)=>a>b?a:b),d=new Date(first.getFullYear(),first.getMonth(),1),end=new Date(last.getFullYear(),last.getMonth(),1);while(d<=end){keys.push(monthKey(d));d.setMonth(d.getMonth()+1);}}}
 const title=metricMode==='income'?'Расчётный доход':metricMode==='minutes'?'Минуты сессий':'Количество сессий',unit=metricMode==='income'?'₽':metricMode==='minutes'?'мин.':'сессий';
 const periodLabel=mode==='month'?'Текущий месяц':mode==='30d'?'Последние 30 дней':mode==='year'?'Последние 12 месяцев':'За всё время';
 document.getElementById('chartSubtitle').textContent=title+' · '+(dailyMode?'по дням':'по месяцам')+' · '+unit;
 document.getElementById('chartRangeSummary').textContent=periodLabel+' · '+sessions.length+' '+pluralRu(sessions.length,['сессия','сессии','сессий']);
 const data=keys.map(id=>({id,label:dailyMode?id.slice(8,10)+'.'+id.slice(5,7):id.slice(5,7)+'.'+id.slice(2,4),value:(buckets.get(id)||{income:0,minutes:0,sessions:0})[metricMode]}));
 const previousKeyAt=i=>{
  if(mode==='30d'){const d=new Date(period.previousStart);d.setDate(d.getDate()+i);return dayKey(d);}
  if(mode==='month'){const d=new Date(period.previousStart);d.setDate(d.getDate()+i);return d<period.previousEnd?dayKey(d):null;}
  if(mode==='year'){return monthKey(new Date(period.previousStart.getFullYear(),period.previousStart.getMonth()+i,1));}
  return null;
 };
 const priorValues=keys.map((id,i)=>{if(!period.compare)return 0;const pk=previousKeyAt(i);return pk?(priorBuckets.get(pk)||{income:0,minutes:0,sessions:0})[metricMode]:0;});
 const legend=document.getElementById('chartLegend'),chart=document.getElementById('dashboardChart');
 if(chart)chart.innerHTML=(sessions.length||previous.length)?renderDashboardTrendSvg(data,'Динамика: '+title,'dashboardFill',metricMode,period.compare?priorValues:null):'<div class="empty trend-empty">Нет сессий за выбранный период.</div>';
 if(legend)legend.innerHTML=(sessions.length||previous.length)?'<span class="legend-item"><i class="legend-swatch"></i>Текущий период</span>'+(period.compare?'<span class="legend-item"><i class="legend-swatch prior"></i>Предыдущий период</span>':''):'';
 const peak=data.reduce((a,b)=>b.value>a.value?b:a,{value:0});document.getElementById('chartPeakSummary').innerHTML=peak.value?'Пик: <strong>'+escapeHtml(peak.label)+' · '+(metricMode==='income'?money(peak.value):peak.value.toLocaleString('ru-RU',{maximumFractionDigits:1})+' '+unit)+'</strong>':'';
 const rank=(group,field)=>[...group].map(([name,rows])=>({name,value:rows.reduce((s,x)=>s+Number(x.duration||0),0)*(field==='income'?RUB_PER_MINUTE:1)})).sort((a,b)=>b.value-a.value).slice(0,5);
 const draw=(items,field)=>items.length?items.map(x=>'<div class="rank-row"><span class="rank-name" title="'+escapeHtml(x.name)+'">'+escapeHtml(x.name)+'</span><span class="rank-value">'+(field==='income'?money(x.value):x.value.toLocaleString('ru-RU',{maximumFractionDigits:1})+' мин.')+'</span><div class="rank-track"><span style="width:'+Math.max(3,x.value/Math.max(1,items[0].value)*100)+'%"></span></div></div>').join(''):'<div class="empty">Нет данных за этот период.</div>';
 const topAccountGroups=rank(groupBy(sessions,x=>accountKey(x.account)),'income').map(x=>({...x,name:accountDisplay.get(x.name)||x.name}));
 const topGameGroups=rank(groupBy(sessions,x=>gameKey(x.game)),'minutes').map(x=>({...x,name:gameDisplay.get(x.name)||x.name}));
 document.getElementById('topAccounts').innerHTML=draw(topAccountGroups,'income');document.getElementById('topGames').innerHTML=draw(topGameGroups,'minutes');
 document.getElementById('financeSessionIncome').textContent=money(totalMinutes*RUB_PER_MINUTE);
 renderFinance();renderAccounts(accountStats);renderAnalytics();renderHistory();
 const dup=groupBy(sessionsData,sessionKey),dups=[...dup.values()].reduce((n,r)=>n+(r.length>1?r.length-1:0),0);
 const financeFieldsOk=financeData.every(x=>!financeRecordError(x));
 document.getElementById('diagnosticsContent').innerHTML='<div class="card"><div class="row"><span>Импортированные сессии</span><strong>'+sessionsData.length+'</strong></div><div class="row"><span>Повторяющиеся сессии</span><strong class="'+(dups?'warning':'status-good')+'">'+dups+'</strong></div><div class="row"><span>Финансовые операции</span><strong>'+financeData.length+'</strong></div><div class="row"><span>Дубликаты финансовых операций</span><strong>'+countFinanceDuplicates()+'</strong></div><div class="row"><span>Проверка обязательных полей финансов</span><strong class="'+(financeFieldsOk?'status-good':'warning')+'">'+(financeFieldsOk?'Пройдена':'Есть проблемы')+'</strong></div></div>';
 renderImportLog();updateShellStatus();
}
function updateBackupStatus(){const el=document.getElementById('backupStatus');if(!el)return;try{const stamp=localStorage.getItem('rg-analytics-last-backup');if(!stamp)el.textContent='Резервная копия не создана';else{const date=new Date(stamp),stale=!Number.isFinite(date.getTime())||Date.now()-date.getTime()>30*86400000;el.textContent=Number.isFinite(date.getTime())?(stale?'Обновите копию · ':'Копия создана · ')+date.toLocaleDateString('ru-RU'):'Резервная копия не создана';}}catch(e){el.textContent='Создайте резервную копию перед переносом';}}
function updateShellStatus(){updateBackupStatus();const yes=sessionsData.length>0||financeData.length>0,dot=document.getElementById('storageDot');dot?.classList.toggle('has-data',yes);const label=document.getElementById('storageStatus');if(label)label.textContent=yes?'Данные сохранены':'Ожидает импорта';const top=document.getElementById('topbarStatus');if(top)top.textContent=yes?sessionsData.length+' '+pluralRu(sessionsData.length,['сессия','сессии','сессий'])+' · '+financeData.length+' '+pluralRu(financeData.length,['операция','операции','операций']):'Локальное хранилище';}
function countFinanceDuplicates() { const counts = groupBy(financeData, financeKey); return [...counts.values()].reduce((n, rows) => n + Math.max(0, rows.length - 1), 0); }
let parsedFinanceBatch=[];
let checkedFinanceText=null;
function pluralRu(n, forms) {
  const n10 = n % 10, n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return forms[0];
  if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return forms[1];
  return forms[2];
}

function checkFinance() {
  const sourceText=document.getElementById('financeInput').value;
  const result=parseFinance(sourceText); parsedFinanceBatch=result.records; checkedFinanceText=sourceText;
  const known=new Set(financeData.map(financeKey));
  const cls=classifyBatch(parsedFinanceBatch,financeKey,known);
  const newCount=cls.newCount, duplicateCount=cls.duplicateCount, duplicateFlags=cls.duplicateFlags;
  const box=document.getElementById('financePreview'), status=document.getElementById('financeStatus');
  status.textContent=`Распознано: ${parsedFinanceBatch.length} · Новых: ${newCount} · Возможных дубликатов: ${duplicateCount} · Ошибок: ${result.errors.length}`;
  let html='';
  if(result.errors.length) html+='<div class="error"><strong>Ошибки проверки</strong><ul>'+result.errors.map(escapeHtml).map(x=>`<li>${x}</li>`).join('')+'</ul></div>';
  if(duplicateCount) html+='<p class="warning">Найдены возможные дубликаты. По умолчанию они не будут добавлены.</p>';
  const balanceWarnings=parsedFinanceBatch.filter(x=>x.balanceBefore!==null&&x.quantity!==null&&x.balanceAfter!==null&&Math.abs((x.balanceBefore+x.quantity)-x.balanceAfter)>0.01);
  if(balanceWarnings.length) html+='<p class="warning"><strong>Проверьте остатки:</strong> в '+balanceWarnings.length+' строках баланс до + количество не совпадает с балансом после. Это предупреждение, а не автоматическое исправление.</p>';
  if(parsedFinanceBatch.length) {
    html+='<div class="sub">Предпросмотр финансовых операций</div><div class="tablewrap" tabindex="0"><table class="preview-table"><thead><tr><th>Дата и время</th><th>Операция</th><th>Баланс до</th><th>Количество</th><th>Баланс после</th><th>Сумма</th><th>Статус</th></tr></thead><tbody>';
    html+=parsedFinanceBatch.slice(0,100).map((x,i)=>{const d=duplicateFlags[i];return `<tr><td>${escapeHtml(x.timestamp)}</td><td>${escapeHtml(x.description)}</td><td>${escapeHtml(x.balanceBeforeRaw)}</td><td>${escapeHtml(x.quantityRaw)}</td><td>${escapeHtml(x.balanceAfterRaw)}</td><td>${escapeHtml(x.amountRaw)}</td><td class="${d?'warning':'status-good'}">${d?'Возможный дубликат':'Новая запись'}</td></tr>`;}).join('')+'</tbody></table></div>';
    if(parsedFinanceBatch.length>100) html+=`<p class="sub">Показаны первые 100 из ${parsedFinanceBatch.length} строк.</p>`;
  }
  if(parsedFinanceBatch.length){
    if(result.errors.length)html+='<p class="warning">Строки с ошибками будут пропущены. Импортируются только корректные финансовые записи.</p>';
    html+='<div class="import-controls"><label style="display:flex;gap:8px;align-items:center;color:var(--text);font-size:13px"><input type="checkbox" id="includeFinanceDuplicates"> Импортировать также возможные дубликаты</label><button class="button button-primary" id="confirmFinance" type="button"></button></div>';
  }else if(result.errors.length)html+='<p class="sub">Исправьте строки с ошибками и проверьте данные повторно.</p>';
  box.innerHTML=html;box.style.display='block';
  const btn=document.getElementById('confirmFinance');
  if(btn){
    const checkbox=document.getElementById('includeFinanceDuplicates');
    const updateLabel=()=>{const n=checkbox.checked?parsedFinanceBatch.length:newCount;btn.textContent='Импортировать '+n+' '+pluralRu(n,['запись','записи','записей']);};
    checkbox.addEventListener('change',updateLabel);updateLabel();
    btn.addEventListener('click',()=>{
      if(document.getElementById('financeInput').value!==checkedFinanceText){ alert('Исходный текст изменился после проверки. Проверьте данные повторно.'); return; }
      const include=checkbox.checked, existing=new Set(financeData.map(financeKey)), batch=new Set();
      const add=parsedFinanceBatch.filter(x=>{const k=financeKey(x), d=existing.has(k)||batch.has(k);batch.add(k);return include||!d;});
      if(!add.length){ status.textContent='Новых финансовых операций нет — импортировать нечего.'; return; }
      add.forEach(x=>financeData.push({id:Date.now().toString(36)+Math.random().toString(36).slice(2,8),...x}));
      if(!saveFinance()){ status.textContent='Не удалось сохранить финансовые операции.'; return; }
      recordImport('Финансы',parsedFinanceBatch.length+result.errors.length,add.length,duplicateCount,result.errors.length);
      renderDerived(); updateShellStatus();
      status.textContent=`Импорт завершён: добавлено ${add.length} операций.`;
      box.innerHTML=`<p class="status-good"><strong>Импорт завершён.</strong> Добавлено операций: ${add.length}.</p>`;
      document.getElementById('financeInput').value='';
      parsedFinanceBatch=[];checkedFinanceText=null;
      showToast('Импорт финансов: добавлено '+add.length+' '+pluralRu(add.length,['операция','операции','операций'])+(result.errors.length?', пропущено строк: '+result.errors.length:'')+'.');
      setImportCollapsed('financeImportCard',true);
    });
  }
}
function renderFinance(){
 const sorted=financeData.slice().sort((a,b)=>String(a.timestamp||'').localeCompare(String(b.timestamp||'')));
  const mode=document.getElementById('globalPeriod')?.value||'30d',now=new Date();
  const period=getPeriodRange(mode,now);
  const caption=mode==='month'?'Текущий месяц · сравнение с аналогичным периодом прошлого месяца':mode==='30d'?'Последние 30 дней · сравнение с предыдущими 30 днями':mode==='year'?'Последние 12 месяцев · сравнение с предыдущими 12 месяцами':'За всё время';
  const dateOf=x=>parseDateTime(x.timestamp);
  const currentRows=mode==='all'?sorted:sorted.filter(x=>isInPeriod(x.timestamp,period));
  const previousRows=period.compare?sorted.filter(x=>isInPreviousPeriod(x.timestamp,period)):[];
  const currentPayouts=currentRows.filter(x=>/заявка обработана/i.test(x.description||'')&&Number(x.amount)>0),previousPayouts=previousRows.filter(x=>/заявка обработана/i.test(x.description||'')&&Number(x.amount)>0);
  const sumRows=rows=>rows.reduce((sum,x)=>sum+Number(x.amount||0),0),currentSum=sumRows(currentPayouts),previousSum=sumRows(previousPayouts);
  const deltaText=(current,previous,unit='')=>{if(!period.compare)return 'Сравнение периодов отключено';if(!previous)return current?'Нет данных в предыдущем периоде':'Без изменений';const pct=(current-previous)/previous*100;return (pct>0?'+':'')+pct.toLocaleString('ru-RU',{maximumFractionDigits:1})+'% к предыдущему периоду';};
  const setText=(id,value)=>{const el=document.getElementById(id);if(el)el.textContent=value;};
  setText('financePeriodCaption',caption);
  setText('financePeriodPayouts',currentPayouts.length?money(currentSum):'0 ₽');
  setText('financePeriodPayoutsDelta',deltaText(currentSum,previousSum));
  setText('financePeriodCount',currentRows.length.toLocaleString('ru-RU'));
  setText('financePeriodCountDelta',deltaText(currentRows.length,previousRows.length));
  const periodBalances=currentRows.filter(x=>x.balanceAfter!==null&&x.balanceAfter!==undefined&&Number.isFinite(Number(x.balanceAfter))).sort((a,b)=>String(a.timestamp).localeCompare(String(b.timestamp)));
  const balanceChange=periodBalances.length>1?Number(periodBalances[periodBalances.length-1].balanceAfter)-Number(periodBalances[0].balanceAfter):null;
  setText('financePeriodBalanceChange',balanceChange===null?'Недостаточно данных':(balanceChange>0?'+':'')+balanceChange.toLocaleString('ru-RU',{maximumFractionDigits:2})+' мин.');

 const balanceRows=sorted.filter(x=>x.balanceAfter!==null&&x.balanceAfter!==undefined&&Number.isFinite(Number(x.balanceAfter))),latestBalance=balanceRows.length?Number(balanceRows[balanceRows.length-1].balanceAfter):null;
 const payoutRows=sorted.filter(x=>/заявка обработана/i.test(x.description||'')&&Number.isFinite(Number(x.amount))&&Number(x.amount)>0),payouts=payoutRows.reduce((s,x)=>s+Number(x.amount),0);
 const payoutAmounts=payoutRows.map(x=>Number(x.amount)).filter(Number.isFinite),maxPayout=payoutRows.slice().sort((a,b)=>Number(b.amount)-Number(a.amount))[0],latestPayout=payoutRows.slice().sort((a,b)=>String(b.timestamp||'').localeCompare(String(a.timestamp||'')))[0];
 const setPayoutText=(id,value)=>{const el=document.getElementById(id);if(el)el.textContent=value;};
 setPayoutText('payoutInsightCount',payoutRows.length.toLocaleString('ru-RU'));
 setPayoutText('payoutInsightAverage',payoutAmounts.length?money(payouts/payoutAmounts.length):'Нет данных');
 setPayoutText('payoutInsightMaximum',maxPayout?money(Number(maxPayout.amount)):'Нет данных');
 setPayoutText('payoutInsightMaximumDate',maxPayout?formatDateTime(maxPayout.timestamp||''):'Нет данных');
 setPayoutText('payoutInsightLatest',latestPayout?'Последняя обработанная выплата: '+formatDateTime(latestPayout.timestamp||'')+' · '+money(Number(latestPayout.amount)):'Последняя обработанная выплата: нет данных');
 const walletMetric=document.getElementById('financeWallet');if(walletMetric)walletMetric.textContent=latestBalance===null?'Нет данных':latestBalance.toLocaleString('ru-RU',{maximumFractionDigits:2})+' мин.';
 const payoutMetric=document.getElementById('financePayouts');if(payoutMetric)payoutMetric.textContent=payoutRows.length?money(payouts):'Нет данных';
 const countMetric=document.getElementById('financeCount');if(countMetric)countMetric.textContent=financeData.length.toLocaleString('ru-RU');
 const table=rows=>{
  if(!rows.length)return '<div class="empty">Финансовая история ещё не импортирована.</div>';
  const desktop='<div class="tablewrap finance-journal-desktop" tabindex="0"><table class="session-table"><thead><tr><th>Дата и время</th><th>Операция</th><th>Баланс до</th><th>Количество</th><th>Баланс после</th><th>Сумма</th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+escapeHtml(formatDateTime(x.timestamp||''))+'</td><td>'+escapeHtml(x.description||'')+'</td><td>'+escapeHtml(x.balanceBeforeRaw||'—')+'</td><td>'+escapeHtml(x.quantityRaw||'—')+'</td><td>'+escapeHtml(x.balanceAfterRaw||'—')+'</td><td>'+escapeHtml(x.amountRaw||'—')+'</td></tr>').join('')+'</tbody></table></div>';
  const mobile='<div class="finance-journal-cards">'+rows.map(x=>'<article class="mobile-record-card"><div class="mobile-record-date">'+escapeHtml(formatDateTime(x.timestamp||''))+'</div><div class="mobile-record-field"><span>Операция</span><strong>'+escapeHtml(x.description||'')+'</strong></div><div class="mobile-record-stats"><span><small>Баланс до</small><strong>'+escapeHtml(x.balanceBeforeRaw||'—')+'</strong></span><span><small>Количество</small><strong>'+escapeHtml(x.quantityRaw||'—')+'</strong></span></div><div class="mobile-record-stats"><span><small>Баланс после</small><strong>'+escapeHtml(x.balanceAfterRaw||'—')+'</strong></span><span><small>Сумма</small><strong>'+escapeHtml(x.amountRaw||'—')+'</strong></span></div></article>').join('')+'</div>';
  return desktop+mobile;
 };
 const journal=document.getElementById('financeJournal');if(journal){journal.className='';journal.innerHTML=table(sorted.slice().reverse());}
 const byMonth=(rows,valueFn,keepLast)=>{
  const map=new Map();rows.forEach(x=>{const d=parseDateTime(x.timestamp);if(!d)return;const key=monthKey(d),v=valueFn(x);if(v===null||!Number.isFinite(Number(v)))return;if(keepLast||!map.has(key))map.set(key,Number(v));else map.set(key,map.get(key)+Number(v));});
  return [...map.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([key,value])=>({label:key.slice(5,7)+'.'+key.slice(2,4),value}));
 };
 const balanceChart=document.getElementById('financeBalanceChart'),payoutChart=document.getElementById('financePayoutChart');
 if(balanceChart)balanceChart.innerHTML=renderTrendSvg(byMonth(balanceRows,x=>Number(x.balanceAfter),true),'Баланс кошелька по месяцам','financeBalanceFill','balance');
 if(payoutChart)payoutChart.innerHTML=renderTrendSvg(byMonth(payoutRows,x=>Number(x.amount),false),'Обработанные выплаты по месяцам','financePayoutFill','payout');
 const trendNode=document.getElementById('financeActivityTrend'),granularity=document.getElementById('financeTrendGranularity')?.value||'month';
 if(trendNode){
  const buckets=new Map();
  payoutRows.forEach(row=>{const d=parseDateTime(row.timestamp);if(!d)return;let key,label;
   if(granularity==='day'){key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');label=d.toLocaleDateString('ru-RU',{day:'2-digit',month:'short'});}
   else if(granularity==='week'){const day=(d.getDay()+6)%7,weekStart=new Date(d.getFullYear(),d.getMonth(),d.getDate()-day);key=weekStart.getFullYear()+'-'+String(weekStart.getMonth()+1).padStart(2,'0')+'-'+String(weekStart.getDate()).padStart(2,'0');label='Нед. '+weekStart.toLocaleDateString('ru-RU',{day:'2-digit',month:'2-digit'});}
   else{key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');label=d.toLocaleDateString('ru-RU',{month:'short',year:'2-digit'});}
   const cur=buckets.get(key)||{label,value:0};cur.value+=Number(row.amount)||0;buckets.set(key,cur);
  });
  const series=[...buckets.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(x=>x[1]).slice(-24);
  trendNode.innerHTML=series.length?renderAccountMonthlyChart(series,'financeActivityTrendChart'):'<div class="empty">Нет обработанных выплат за выбранный период.</div>';
 }
 const dashboardMetrics=document.querySelectorAll('#dashboard .dashboard-kpis .metric');if(dashboardMetrics.length>=2)dashboardMetrics[1].textContent=financeData.length?money(currentSum):'Нет данных';
}
document.getElementById('checkFinance').addEventListener('click',checkFinance);
document.getElementById('financeInput').addEventListener('input',()=>{checkedFinanceText=null;parsedFinanceBatch=[];document.getElementById('financePreview').style.display='none';document.getElementById('financeStatus').textContent='Текст изменён — проверьте данные повторно';});
document.getElementById('clearFinanceInput').addEventListener('click',()=>{document.getElementById('financeInput').value='';document.getElementById('financePreview').style.display='none';document.getElementById('financeStatus').textContent='Данные пока не проверены';parsedFinanceBatch=[];checkedFinanceText=null;});
document.getElementById('clearFinanceData').addEventListener('click',()=>{if(confirm('Удалить все импортированные финансовые операции из локальной базы?')){financeData=[];if(!saveFinance())return;renderDerived();document.getElementById('financeStatus').textContent='Финансовые данные удалены.';showToast('Финансовые данные удалены');}});
let parsedBatch = [];
let checkedBulkText=null;
function checkBulk() {
  const sourceText=document.getElementById('bulkInput').value;
  const result = parseBulk(sourceText);
  parsedBatch = result.records; checkedBulkText=sourceText;
  const existing = new Set(sessionsData.map(sessionKey));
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
      const known = new Set(sessionsData.map(sessionKey));
      const batchKeys = new Set();
      const toAdd = parsedBatch.filter(item => {
        const key = sessionKey(item);
        const duplicate = known.has(key) || batchKeys.has(key);
        batchKeys.add(key);
        return includeDuplicates || !duplicate;
      });
      if(!toAdd.length){ status.textContent='Новых сессий нет — импортировать нечего.'; return; }
      toAdd.forEach(item => sessionsData.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), ...item }));
      if(!saveSessions()){ status.textContent='Не удалось сохранить сессии.'; return; }
      recordImport('Сессия',parsedBatch.length+result.errors.length,toAdd.length,duplicateCount,result.errors.length);
      updateShellStatus();
      status.textContent = 'Импорт завершён: добавлено '+toAdd.length+'; строк с ошибками пропущено: '+result.errors.length+'.';
      preview.innerHTML = `<p class="status-good"><strong>Импорт завершён.</strong> Добавлено записей: ${toAdd.length}.</p>`;
      document.getElementById('bulkInput').value = '';
      parsedBatch = []; checkedBulkText=null;
      showToast('Импорт сессий: добавлено '+toAdd.length+' '+pluralRu(toAdd.length,['сессия','сессии','сессий'])+(result.errors.length?', пропущено строк: '+result.errors.length:'')+'.');
      setImportCollapsed('bulkImportCard',true);
    });
  }
}
function setImportCollapsed(cardId, collapsed) {
  const card=document.getElementById(cardId); if(!card) return;
  card.classList.toggle('is-collapsed',collapsed);
  const btn=card.querySelector('.import-toggle');
  if(btn){btn.textContent=collapsed?'Развернуть':'Свернуть';btn.setAttribute('aria-expanded',String(!collapsed));}
}
function initImportCards() {
  for (const [cardId, hasData] of [['bulkImportCard', sessionsData.length>0], ['financeImportCard', financeData.length>0]]) {
    const card=document.getElementById(cardId); if(!card) continue;
    setImportCollapsed(cardId, hasData);
    card.querySelector('.import-toggle')?.addEventListener('click',()=>setImportCollapsed(cardId,!card.classList.contains('is-collapsed')));
  }
}
document.getElementById('showSessionForm').addEventListener('click', () => { setImportCollapsed('bulkImportCard',false); document.getElementById('bulkImportCard').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
document.getElementById('bulkInput').addEventListener('input',()=>{checkedBulkText=null;parsedBatch=[];document.getElementById('bulkPreview').style.display='none';document.getElementById('bulkStatus').textContent='Текст изменён — проверьте данные повторно';});
document.getElementById('checkBulk').addEventListener('click', checkBulk);
document.getElementById('clearBulk').addEventListener('click', () => {
  document.getElementById('bulkInput').value = '';
  document.getElementById('bulkPreview').style.display = 'none';
  document.getElementById('bulkStatus').textContent = 'Данные пока не проверены';
  parsedBatch = []; checkedBulkText=null;
});
document.getElementById('clearSessions').addEventListener('click', () => {
  if(confirm('Удалить все сессии из локальной базы?')){const previous=sessionsData.slice();sessionsData=[];if(!saveSessions())return;showToast('Все сессии удалены','Отменить',()=>{sessionsData=previous;if(saveSessions())showToast('Сессии восстановлены');});}
});
renderSessions();
const accountSearchControl = document.getElementById('accountSearch');
const accountSortControl = document.getElementById('accountSort');
if (accountSearchControl) accountSearchControl.addEventListener('input', () => renderDerived());
if (accountSortControl) accountSortControl.addEventListener('change', () => renderDerived());
['historySearch','historyType','historyAccount','historyFrom','historyTo','historySort'].forEach(id=>{
  const control=document.getElementById(id);
  if(control) control.addEventListener(id==='historySearch'?'input':'change',renderHistory);
});
document.getElementById('historyReset')?.addEventListener('click',()=>{
  ['historySearch','historyFrom','historyTo'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
  ['historyType','historyAccount','historySort'].forEach(id=>{const el=document.getElementById(id);if(el)el.value=id==='historySort'?'new':'all';});
  renderHistory();
});
const financeTrendGranularity=document.getElementById('financeTrendGranularity');if(financeTrendGranularity)financeTrendGranularity.addEventListener('change',renderFinance);
const globalPeriodControl=document.getElementById('globalPeriod');if(globalPeriodControl)globalPeriodControl.addEventListener('change',()=>{try{localStorage.setItem('rg-analytics-period',globalPeriodControl.value);}catch(e){}renderDerived();});
const dashboardMetricControl=document.getElementById('dashboardMetric'); if(dashboardMetricControl)dashboardMetricControl.addEventListener('change',renderDerived);
['sessionSearch','sessionRange','sessionSort'].forEach(id=>document.getElementById(id)?.addEventListener(id==='sessionSearch'?'input':'change',renderSessions));
document.getElementById('exportSessionsCsv')?.addEventListener('click',exportSessionsCsv);
function bindImportFile(buttonId,inputId,textareaId){
 document.getElementById(buttonId).addEventListener('click',()=>document.getElementById(inputId).click());
 document.getElementById(inputId).addEventListener('change',async e=>{const file=e.target.files[0];if(!file)return;try{const area=document.getElementById(textareaId);area.value=await file.text();area.dispatchEvent(new Event('input',{bubbles:true}));showToast('Файл загружен: '+file.name);}catch(err){showToast('Не удалось прочитать файл');}finally{e.target.value='';}});
}
bindImportFile('sessionFileButton','sessionImportFile','bulkInput');
bindImportFile('financeFileButton','financeImportFile','financeInput');

initImportCards();
renderDerived();
renderSessions();
renderFinance();
updateShellStatus();
if(storageWarnings.length) setTimeout(()=>showToast('Локальные данные: '+storageWarnings.join('; ')+'. Можно восстановить резервную копию.'),300);
