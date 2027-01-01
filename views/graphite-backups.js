import {state,isStorageBlocked,readRecoveryLedger,withStorageLock,verifyRevision,markBackupExported,getLastBackupStamp} from '../store.js?v=13';
import core from '../core.js?v=12';
import {escapeHtml as h,showToast,feedbackIcon} from '../ui.js?v=2';
import {backupPayload,snapshotSummaries,readSnapshot,readManualBackup,saveManualBackup,SNAPSHOT_LIMIT,SNAPSHOT_NAMES} from './backup-storage.js?v=3';
import {planBackup,restoreGraphiteBackup,reminderStatus,checkBackupSize} from './backup-model.js?v=3';
const fmt=n=>Number(n).toLocaleString('ru-RU');
const date=(v,seconds=false)=>Number.isFinite(Date.parse(v))?new Date(v).toLocaleString('ru-RU',{dateStyle:'medium',timeStyle:seconds?'medium':'short'}):'Дата неизвестна';
const DAYS=[1,3,7,14,30],CHANGES=[10,25,50,100];
const DAY_KEY='rl-backup-reminder-days',CHANGE_KEY='rl-backup-reminder-changes';
export function readReminderConfig(storage){
 const get=(key,values,fallback)=>{try{const n=Number(storage.getItem(key));return values.includes(n)?n:fallback;}catch{return fallback;}};
 return {days:get(DAY_KEY,DAYS,7),changes:get(CHANGE_KEY,CHANGES,50)};
}
const icon=k=>'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+({shield:'M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Zm-3-11 2 2 4-4',warn:'M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Zm0-15v5m0 4h.01',download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',restore:'M3 11a9 9 0 1 1 3 7M3 5v6h6',archive:'M3 4h18v5H3zM5 9v11h14V9M10 13h4',clock:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm0-15v5l3 2',list:'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',disk:'M4 4h16l2 12H2L4 4Zm-2 12v4h20v-4M6 18h.01',next:'m9 6 6 6-6 6',file:'M5 3h9l5 5v13H5zM14 3v6h5M8 14h8m-8 4h8',x:'M6 6l12 12M6 18 18 6'}[k])+'"/></svg>';
const btn=(action,title,cls='',off=false,extra='')=>'<button type="button" class="bk-btn '+cls+'" data-bk="'+action+'"'+(off?' disabled':'')+extra+'>'+title+'</button>';
function download(data){
 const name='RentLedger-'+new Date().toISOString().slice(0,10)+'.json';
 const blob=new Blob([JSON.stringify(data)],{type:'application/json'});
 checkBackupSize(blob.size);
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function mountGraphiteBackups(section,{onRestored,chooseFile,onStatus}){
 const wrap=document.createElement('div');wrap.className='prefs pref-backups';
 const select=(key,values,text)=>'<span class="pref-select"><select aria-label="'+(key==='days'?'По времени':'По числу изменений')+'" data-bk-pref="'+key+'">'+values.map(v=>'<option value="'+v+'">'+text(v)+'</option>').join('')+'</select></span>';
 wrap.innerHTML='<div class="bk-status" role="status" hidden></div><div class="bk-main"></div><div class="bk-columns"><section class="bk-local"><div class="bk-heading"><h3>Автоматические снимки</h3><span class="bk-number"></span></div><div class="pref-panel pref-snaps" aria-live="polite"><p class="g-loading" role="status">Проверяем снимки…</p></div><p class="pref-note">Перед опасными изменениями сохраняется текущее состояние. Новый снимок заменяет самый старый.</p></section><section class="bk-side"><h3>Напоминания</h3><div class="pref-panel"><label class="pref-row"><span class="pref-icon">'+icon('clock')+'</span><span class="pref-copy"><strong>По времени</strong></span>'+select('days',DAYS,v=>'Через '+v+' '+(v===1?'день':v===3?'дня':'дней'))+'</label><label class="pref-row"><span class="pref-icon">'+icon('list')+'</span><span class="pref-copy"><strong>По числу изменений</strong></span>'+select('changes',CHANGES,v=>'После '+v)+'</label></div><p class="pref-note">На Главной появится напоминание, когда сработает одно из условий.</p><h3>Хранение данных</h3><div class="pref-panel bk-storage"><div>'+icon('disk')+'<strong>В этом браузере</strong></div><p>При очистке данных сайта снимки исчезнут. Для переноса на другое устройство сохраните JSON-файл вне браузера.</p></div></section></div>';
 section.append(wrap);
 const $=s=>wrap.querySelector(s),main=$('.bk-main'),columns=$('.bk-columns');
 const reminder=document.createElement('button');reminder.type='button';reminder.className='bk-reminder';reminder.dataset.openPage='backups';reminder.hidden=true;
 reminder.innerHTML=icon('warn')+'<span><strong>Обновите резервную копию</strong><small>Сохраните файл вне браузера</small></span>'+icon('next');
 document.querySelector('#dashboard .gh-home')?.prepend(reminder);
 // Graphite Home is itself .gh-home in some versions.
 if(!reminder.isConnected)document.querySelector('#dashboard')?.prepend(reminder);
 let storage;try{storage=localStorage;}catch{}
 let config=readReminderConfig(storage),baseline=null,snapshots=[],loaded=false,loadError=false,generation=0,busy=false,step='home',source=null,mode='merge',expectedRevision=null,message='',failed=false,agreed=false;
 const setMessage=(value,error=false)=>{message=value;failed=error;};
 const toolbar=title=>'<div class="bk-toolbar"><h3>'+title+'</h3>'+btn('home',icon('x'),'bk-close',busy,' aria-label="Закрыть"')+'</div>';
 const counts=()=>fmt(state.sessions.length)+' сессий · '+fmt(state.finance.length)+' операций';
 let warning=false,changeCount=null;
 // A confirmation does not change the selected ledger.
 // Rebuild on revision/mode changes. The write path always checks again.
 function previewPlan(){
  if(!source.cached||source.mode!==mode||source.revision!==state.revision){
   const {next,...summary}=planBackup(backupPayload(),source.backup,mode);
   source.cached=summary;source.mode=mode;source.revision=state.revision;
  }
  return source.cached;
 }
 function paint(){
  const blocked=isStorageBlocked();
  const status=$('.bk-status');status.hidden=!message&&!busy;status.classList.toggle('bk-risk',failed);status.replaceChildren();
  status.setAttribute('role',failed?'alert':'status');
  if(busy&&!message){
   const loading=document.createElement('span');loading.className='g-loading';
   loading.textContent=step==='confirm'?'Восстанавливаем данные…':step==='create'?'Подготавливаем копию…':'Проверяем данные…';status.append(loading);
  }
  if(message){
   const glyph=document.createElement('span');glyph.className='bk-status-icon';glyph.innerHTML=feedbackIcon(failed?'warning':'success');status.append(glyph);
   const copy=document.createElement('span');copy.textContent=failed?'Не удалось завершить действие.':message;status.append(copy);
  }
  if(failed&&message){
   const info=document.createElement('details'),label=document.createElement('summary');
   label.textContent='Подробности ошибки';info.append(label);status.lastElementChild.append(info);
   const detail=document.createElement('p'),reason=message;
   info.addEventListener('toggle',()=>{detail.textContent=info.open?reason:'';});
   info.append(detail);
  }
  const stamp=baseline?.exportedAt||getLastBackupStamp();
  onStatus?.({warning,changeCount,stamp,unavailable:blocked||loadError});
  reminder.hidden=!warning;reminder.querySelector('small').textContent=changeCount===null?'Сохраните файл вне браузера':fmt(changeCount)+' изменений после копии';
  columns.hidden=['create','preview','confirm'].includes(step);
  main.classList.toggle('bk-panel',step!=='home');
  main.setAttribute('aria-busy',String(busy));
  if(blocked){
   columns.hidden=true;
   main.innerHTML='<p class="bk-risk">Запись заблокирована. Можно скачать проверенную базу IndexedDB отдельно для сверки. Старая локальная копия останется без изменений. JSON содержит открытые данные.</p>'+btn('recovery',busy?'Проверка…':'Скачать JSON из IndexedDB','bk-primary',busy);
   return;
  }
  if(step==='home'){
   const label=baseline?(changeCount===null?'Не удалось сравнить данные':changeCount===0?'Все изменения учтены':fmt(changeCount)+' изменений с момента создания'):stamp?'Предыдущая отметка без данных сравнения':'Файл ещё не подготовлен';
   main.innerHTML='<div class="bk-top"><div class="bk-title"><span class="'+(warning?'warn':'')+'">'+icon(warning?'warn':'shield')+'</span><span><small>Последняя копия</small><b>'+h(stamp?date(stamp):'Не создана')+'</b><small>'+h(label)+'</small></span></div><div class="bk-buttons">'+btn('create',icon('download')+'Создать копию','bk-primary',busy)+btn('files',icon('restore')+'Восстановить','',busy)+'</div></div>'+(warning?'<p class="bk-risk">Пора обновить копию.</p>':'');
  }else if(step==='create'){
   main.innerHTML=toolbar('Создать резервную копию')+'<div class="bk-flag">'+icon('file')+' RentLedger-'+new Date().toISOString().slice(0,10)+'.json</div><p class="bk-desc">'+counts()+' · Вложения, снимки минут и журнал действий</p><p class="bk-desc">JSON содержит ваши данные. Храните файл в защищённом месте. Браузер подготовит скачивание; проверьте, что файл сохранился.</p><div class="bk-buttons">'+btn('save',busy?'Подготовка…':'Скачать JSON','bk-primary',busy)+btn('home','Отмена','',busy)+'</div>';
  }else if(step==='files'){
   main.innerHTML=toolbar('Восстановить из файла')+'<p class="bk-desc">Выберите JSON-файл с устройства или автоматический снимок ниже. Сначала покажем отличия.</p><div class="bk-buttons">'+btn('file',icon('file')+'Выбрать JSON','bk-primary',busy)+btn('home','Отмена','',busy)+'</div>';
  }else if(step==='error'){
   main.innerHTML=toolbar('Не удалось проверить копию')+'<p class="bk-risk">Текущие данные не изменились.</p><div class="bk-buttons">'+btn('file','Выбрать другой файл','bk-primary',busy)+btn('home','Назад','',busy)+'</div>';
  }else if(source){
   const plan=previewPlan(),replace=mode==='replace',confirm=step==='confirm',stale=state.revision!==expectedRevision;
   const table=plan.lines?'<div class="bk-table-wrap"><table class="bk-table"><thead><tr><th>Данные</th><th>Сейчас</th><th>В копии</th><th>Будет</th></tr></thead><tbody>'+plan.lines.map(([k,a,b,c])=>'<tr><td>'+k+'</td><td>'+fmt(a)+'</td><td>'+fmt(b)+'</td><td class="'+(c>a?'bk-plus':c<a?'bk-minus':'')+'">'+fmt(c)+'</td></tr>').join('')+'</tbody></table></div>':'';
   const description=replace?'Текущие записи будут заменены содержимым копии. Настройки и журнал действий сохранятся.':'Добавятся только записи с отсутствующими идентификаторами. При расхождениях останется текущая версия.';
   const summary=plan.stats?'Добавится '+fmt(plan.stats.added)+' · Изменится '+fmt(plan.stats.changed)+' · Удалится '+fmt(plan.stats.removed)+(plan.stats.kept?' · Сохранится текущих версий '+fmt(plan.stats.kept):'')+(plan.historyAdded?' · Записей журнала '+fmt(plan.historyAdded):''):'';
   const canApply=!busy&&!stale&&!plan.error&&!!(plan.total||plan.historyAdded);
   main.innerHTML=toolbar(confirm?(replace?'Подтвердите замену':'Подтвердите объединение'):'Проверка и сравнение')+'<div class="bk-flag">'+icon('shield')+'<span>'+'Резервная копия · '+h(date(source.backup.exportedAt))+'</span></div>'+
    (!confirm?'<div class="bk-mode" role="group" aria-label="Способ восстановления">'+btn('merge','Объединить','',busy,' aria-pressed="'+(mode==='merge')+'"')+btn('replace','Заменить всё','',busy,' aria-pressed="'+replace+'"')+'</div>':'')+
    '<p class="bk-desc">'+description+'</p>'+table+'<p class="'+(plan.error||stale||replace?'bk-risk':'bk-desc')+'">'+h(stale?'Данные изменились. Проверьте копию повторно.':(plan.error?'Для восстановления нужна сверка.':'')||summary||'Данные совпадают.')+'</p>'+
    (plan.warning?'<p class="bk-risk" role="status">'+h(plan.warning)+'</p>':'')+
    '<details class="bk-details"><summary>'+(plan.details?.length?'Подробнее об отличиях · '+fmt(plan.total+plan.stats.kept):'Подробнее о копии')+'</summary><div></div></details>'+
    (confirm?'<div class="bk-safe">'+icon('shield')+'<span>Перед изменением создадим снимок текущих данных. После восстановления сверим сохранённые записи.</span></div>'+(replace?'<label class="bk-agree"><input type="checkbox" '+(agreed?'checked ':'')+(busy?'disabled ':'')+'>Я понимаю, что записи вне копии будут удалены</label>':''):'')+
    '<div class="bk-buttons">'+(stale?btn('recheck','Проверить заново','bk-primary',busy):confirm?btn('apply',busy?'Восстановление…':replace?'Заменить данные':'Объединить данные',replace?'bk-danger':'bk-primary',!canApply||(replace&&!agreed)):btn('confirm','Продолжить','bk-primary',!canApply))+btn(confirm?'preview':'home',confirm?'Назад':'Отмена','',busy)+(source.id&&!confirm?btn('snapshot-download','Скачать снимок','',busy):'')+'</div>';
   // Only insert potentially identifying labels while the user is inspecting them.
   const details=main.querySelector('.bk-details'),label=source.label;
   details.ontoggle=()=>{
    details.querySelector('div').innerHTML=details.open?
     '<p>'+h(label)+'</p>'+(plan.error?'<p>'+h(plan.error)+'</p>':'')+
     (plan.details||[]).map(x=>'<p>'+h(x.label)+' · '+h(x.kind)+'</p>').join('')+
     (plan.details?.length&&plan.total+plan.stats.kept>plan.details.length?'<p>Показаны первые '+plan.details.length+' отличий.</p>':''):'';
   };
  }
  $('.bk-number').textContent=loaded&&!loadError?snapshots.length+' из '+SNAPSHOT_LIMIT:'—';
  $('.pref-snaps').innerHTML=loadError?'Не удалось прочитать локальные снимки.':!loaded?'<p class="g-loading" role="status">Проверяем снимки…</p>':snapshots.length?snapshots.map(s=>'<button type="button" class="pref-row" data-bk="snapshot" data-id="'+Number(s.id)+'"'+(busy?' disabled':'')+'><span class="pref-icon">'+icon('archive')+'</span><span class="pref-copy"><strong>'+h(date(s.createdAt,true))+'</strong><small>'+h(SNAPSHOT_NAMES[s.stage]||'Локальный снимок')+' · '+fmt(s.sessions)+' сесс. · '+fmt(s.finance)+' оп.</small></span>'+icon('next')+'</button>').join(''):'<p class="bk-desc">Снимков пока нет.</p>';
  $('[data-bk-pref="days"]').value=String(config.days);$('[data-bk-pref="changes"]').value=String(config.changes);
 }
 function computeReminder(){
  const r=reminderStatus({base:baseline,current:backupPayload(),stamp:baseline?.exportedAt,...config});warning=r.warning;changeCount=r.count;
 }
 async function refresh(includeSnapshots=true){
  const id=++generation;
  if(isStorageBlocked()){paint();return;}
  try{const [b,s]=await Promise.all([readManualBackup(),includeSnapshots?snapshotSummaries():Promise.resolve(null)]);if(id!==generation)return;baseline=b;if(s){snapshots=s;loaded=true;loadError=false;}}
  catch{if(id!==generation)return;loaded=true;loadError=true;}
  computeReminder();paint();
 }
 function preview(backup,label,id=null){
  const check=core.validateBackup(backup);
  if(!check.ok){step='error';setMessage('Проверка не пройдена: '+check.errors.slice(0,3).join(' '),true);source=null;}
  else{source={backup,label,id};step='preview';mode='merge';expectedRevision=state.revision;agreed=false;setMessage('');}
  paint();main.querySelector('button')?.focus({preventScroll:true});
 }
 function fileError(error){step='error';source=null;setMessage(error,true);paint();}
 wrap.addEventListener('change',e=>{
  if(e.target.matches('.bk-agree input')){agreed=e.target.checked;const apply=$('[data-bk="apply"]');if(apply){const p=previewPlan();apply.disabled=!agreed||state.revision!==expectedRevision||!!p.error||!(p.total||p.historyAdded);}return;}
  if(e.target.dataset.bkPref){const key=e.target.dataset.bkPref;config[key]=Number(e.target.value);try{storage.setItem(key==='days'?DAY_KEY:CHANGE_KEY,String(config[key]));setMessage('');}catch{setMessage('Не удалось сохранить настройку напоминания.',true);}computeReminder();paint();}
 });
 wrap.addEventListener('click',async e=>{
  const b=e.target.closest('[data-bk]');if(!b||b.disabled||busy)return;
  const action=b.dataset.bk;setMessage('');
  if(action==='recovery'){
   busy=true;paint();
   try{
    const data=await readRecoveryLedger();
    download(backupPayload(data));
    setMessage('Копия IndexedDB подготовлена. Проверьте скачанный файл. Запись остаётся заблокированной.');
   }catch(error){setMessage(error.message,true);}
   busy=false;paint();return;
  }
  if(['home','create','files','preview','confirm'].includes(action)){step=action;agreed=false;if(action==='home')source=null;paint();}
  else if(action==='file'){chooseFile();return;}
  else if(action==='merge'||action==='replace'){mode=action;agreed=false;paint();}
  else if(action==='recheck'){expectedRevision=state.revision;step='preview';agreed=false;paint();}
  else if(action==='snapshot'){
   busy=true;paint();try{const s=await readSnapshot(b.dataset.id);if(!s)throw new Error('Снимок больше недоступен.');busy=false;preview(s.backup,SNAPSHOT_NAMES[s.stage]||'Снимок',s.id);}catch(error){busy=false;fileError(error.message);}
  }else if(action==='snapshot-download'){try{download(source.backup);showToast('Снимок подготовлен к скачиванию');}catch(error){setMessage(error.message,true);paint();}}
  else if(action==='save'){
   busy=true;paint();
   try{
    await withStorageLock(async()=>{
     if(isStorageBlocked()||!await verifyRevision())throw new Error('Локальные данные прочитаны не полностью. Повторите после обновления.');
     const data=backupPayload();if(!core.validateBackup(data).ok)throw new Error('Данные не прошли проверку.');
     download(data);
     try{await saveManualBackup(data);baseline=data;if(!markBackupExported(data.exportedAt))setMessage('JSON подготовлен, но не удалось обновить отметку в настройках.',true);else setMessage('JSON подготовлен к скачиванию. Проверьте сохранение файла.');}
     catch{setMessage('JSON подготовлен, но не удалось сохранить отметку для напоминаний.',true);}
    });step='home';
   }catch(error){setMessage(error.message,true);}
   busy=false;await refresh();
  }else if(action==='apply'){
   if(step!=='confirm'||(mode==='replace'&&!agreed))return;
   busy=true;paint();let result;
   try{result=await restoreGraphiteBackup({source:source.backup,mode,expectedRevision});}catch(error){result={error:error.message};}
   busy=false;
   if(result.error){setMessage(result.error,true);if(result.stale){step='preview';agreed=false;}paint();}
   else{step='home';source=null;setMessage('Восстановление завершено. Проверка пройдена. Предыдущее состояние доступно в снимках.');onRestored();await refresh();}
  }
  if(action!=='file')main.querySelector('button')?.focus({preventScroll:true});
 });
 paint();
 return {refresh,preview,fileError,leave(){if(!busy){step='home';source=null;setMessage('');paint();}}};
}
