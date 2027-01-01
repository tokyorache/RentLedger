import {PERIOD_LABELS,backupStatusLabel} from '../preferences.js?v=1';
import {APP_VERSION} from '../version.js?v=13';
import {bindPwaDiagnostics} from './diagnostics.js?v=144';

const glyphs={check:'m5 12 4 4L19 6',calendar:'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M8 14h2m4 0h2M8 17h2',shield:'m12 3 9 4v5q0 5-9 10-9-5-9-10V7z',
 update:'M20 5v6h-6m6 0a8 8 0 1 0-3 7',help:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 10a3 3 0 1 1 4 2.8q-1 .3-1 1.7M12 17h.01',
 terms:'M5 3h10l4 4v14H5zM14 3v6h5M9 13h6m-6 4h5',mail:'M3 5h18v14H3zM3 6l9 7 9-7',support:'M12 21 4 13C-2 6 6 0 12 6c6-6 14 0 8 7Z',drive:'M5 5h14l3 10v4H2v-4zM2 15h20m-5 2h2',next:'m9 6 6 6-6 6',diagnostics:'M2 12h5l3-9 4 18 3-9h5'};
const icon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="'+glyphs[k]+'"/></svg>';
const mini=kind=>'<span class="pref-demo pref-'+kind+'"><span class="pref-window"><span class="pref-rail"><i></i><i></i><i></i><i></i><i></i></span><span class="pref-main"><i></i><i></i><span class="pref-mini-chart"><svg viewBox="0 0 124 30" preserveAspectRatio="none" fill="none" aria-hidden="true"><path d="M2 26 17 20 30 23 43 12 55 18 69 8 82 14 96 4 110 9 122 2" stroke="currentColor"/></svg></span></span></span></span>';
const themes={light:'Светлая',dark:'Тёмная',system:'Системная'};
function row(glyph,title,attrs,sub='',value=''){
 const tag=attrs.startsWith('href')?'a':'button';
 return `<${tag} class="pref-row" ${tag==='button'?'type="button"':''} ${attrs}>
   <span class="pref-icon">${icon(glyph)}</span><span class="pref-copy"><strong>${title}</strong>${sub?'<small>'+sub+'</small>':''}</span>
   ${value?'<span class="pref-value">'+value+'</span>':''}${icon('next')}</${tag}>`;
}
const group=(key,label,body,note='')=>`<section aria-labelledby="pref-${key}"><h2 id="pref-${key}">${label}</h2><div class="pref-panel">${body}</div>${note}</section>`;
const sheet=(key,title,body)=>`<dialog class="g-dialog pref-sheet" id="pref-${key}-panel" aria-labelledby="pref-${key}-title">
 <div class="g-dialog-head"><h2 id="pref-${key}-title">${title}</h2><button type="button" data-pref-close aria-label="Закрыть">×</button></div>${body}</dialog>`;
export function settingsMarkup(){
 const samples=Object.entries(themes).map(([v,label])=>`<button type="button" data-pref-theme="${v}" aria-pressed="false">
   <span class="pref-sample" aria-hidden="true">${v==='dark'?'':mini('day')}${v==='light'?'':mini('night')}</span>
   <span class="pref-caption">${label}<span class="pref-dot">${icon('check')}</span></span></button>`).join('');
 const appearance='<div class="pref-themes" role="group" aria-label="Тема оформления">'+samples+'</div>'+
   row('calendar','Период по умолчанию','data-pref-open="period" aria-haspopup="dialog"','','<span class="pref-current"></span>');
 const privacy=row('shield','Аналитика использования','data-pref-open="metrics" aria-haspopup="dialog"','Яндекс Метрика','<span class="pref-metric-state"></span>');
 const data=row('drive','Резервные копии','data-open-page="backups"','<span class="pref-backup-status"></span>')+
   row('diagnostics','Диагностика','data-open-page="diagnostics"');
 const about=row('update','Проверить обновления','data-pref-open="update" aria-haspopup="dialog"','Текущая версия',APP_VERSION)+
   row('help','Помощь','data-g-action="help" aria-haspopup="dialog"')+
   row('shield','Политика конфиденциальности','data-g-action="privacy" aria-haspopup="dialog"')+
   row('terms','Условия использования','data-g-action="terms" aria-haspopup="dialog"')+
   row('mail','Обратная связь','href="mailto:rentledger@mail.ru"')+
   row('support','Поддержать автора','href="https://yoomoney.ru/fundraise/1ME8QDJ4L19.261227" data-support-link target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer"');
 return '<div class="prefs"><div>'+group('appearance','Оформление',appearance)+
   group('privacy','Конфиденциальность',privacy,'<p class="pref-caption-note">Аналитика необязательна и не влияет на работу приложения.</p>')+
   group('data','Данные',data)+'</div><div>'+group('about','О приложении',about)+
   '<p class="pref-auto" role="status"></p></div></div>'+
   sheet('period','Период по умолчанию',Object.entries(PERIOD_LABELS).map(([v,l])=>`<button type="button" data-pref-period value="${v}">${l}${icon('check')}</button>`).join(''))+
   sheet('metrics','Аналитика использования',`<p>Яндекс Метрика получает сведения о просмотрах разделов и технические данные соединения. Логины, суммы, история и содержимое полей не отправляются. Отказ не ограничивает работу RentLedger.</p>
    <p class="pref-metrica-status" role="status"></p>
    <button type="button" data-g-action="consent">Условия согласия на аналитику</button>
    <button type="button" data-metrica-choice="yes">Разрешить аналитику</button>
    <button type="button" data-metrica-choice="no">Отказаться / отозвать согласие</button>`)+
   sheet('update','Проверка обновлений',`<p>RentLedger ${APP_VERSION}</p><strong class="pref-worker"></strong><p role="status" class="pref-update-note"></p><button type="button" data-pref-check>Проверить ещё раз</button>`);
}
export function mountGraphiteSettings(section,{preferences,chooseTheme,choosePeriod,metrica}){
 section.innerHTML=settingsMarkup();
 const $=s=>section.querySelector(s);
 function refresh(){
  section.querySelectorAll('[data-pref-theme]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.prefTheme===preferences.theme)));
  section.querySelectorAll('[data-pref-period]').forEach(b=>b.setAttribute('aria-pressed',String(b.value===preferences.period)));
  $('.pref-current').textContent=({month:'Месяц',all:'Всё'})[preferences.period]||PERIOD_LABELS[preferences.period];
  const state=metrica?.allowed?'Включена':'Отключена';
  $('.pref-metric-state').textContent=state;
  $('.pref-metrica-status').textContent=metrica?.failed?'Не удалось сохранить выбор. Сбор остановлен в этом окне. Проверьте настройки хранилища.':
    !metrica?.enabled&&metrica?.choice==='yes'?'Выбор сохранён. На этом адресе сбор отключён. Перед запуском потребуется подтверждение.':
    metrica?.choice==='no'?'Отказ сохранён. Аналитика отключена.':'Аналитика '+state.toLowerCase()+'.';
  $('[data-metrica-choice="yes"]').disabled=!metrica||metrica.choice==='yes';
  const status=$('.pref-auto');status.classList.toggle('pref-error',preferences.unavailable);
  status.textContent=preferences.unavailable?'Хранилище недоступно. Изменения могут действовать только до перезагрузки.':'Изменения настроек сохраняются автоматически.';
 }
 function backupStatus({warning,changeCount,stamp,unavailable}){
  const el=$('.pref-backup-status');
  el.classList.toggle('pref-error',warning||unavailable);
  el.textContent=unavailable?'Не удалось проверить':warning?'Требуется обновить':!stamp?'Ещё не создана':changeCount===0?'Актуальна':backupStatusLabel(stamp);
 }
 section.addEventListener('click',event=>{
  const target=event.target;
  if(target.matches('dialog')){
   const r=target.getBoundingClientRect();
   if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)target.close();
   return;
  }
  const b=target.closest('button');
  if(!b)return;
  const {prefTheme,prefOpen,metricaChoice}=b.dataset;
  if(prefTheme){chooseTheme(prefTheme);refresh();}
  if(prefOpen){
   const dialog=$('#pref-'+prefOpen+'-panel');
   dialog.showModal();dialog.scrollTop=0;
   if(prefOpen==='update')bindPwaDiagnostics($('.pref-worker'),$('.pref-update-note'),$('[data-pref-check]'),true);
  }
  if(b.hasAttribute('data-pref-period')){choosePeriod(b.value);refresh();b.closest('dialog').close();}
  if(b.hasAttribute('data-pref-close'))b.closest('dialog').close();
  if(metricaChoice)metrica?.choose(metricaChoice==='yes');
 });
 metrica?.subscribe(refresh);
 refresh();
 return {refresh,backupStatus};
}
