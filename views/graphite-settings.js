import {PERIOD_LABELS,backupStatusLabel} from '../preferences.js?v=1';
import {getLastBackupStamp} from '../store.js?v=13';

const glyphs={check:'m5 12 4 4L19 6',calendar:'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M8 14h2m4 0h2M8 17h2',eye:'M3 3l18 18M6 7q-2 1-4 5 6 10 14 6M10 5q7-2 12 7l-2 3',drive:'M5 5h14l3 10v4H2v-4zM2 15h20m-5 2h2',next:'m9 6 6 6-6 6',down:'m6 9 6 6 6-6',diagnostics:'M2 12h5l3-9 4 18 3-9h5'};
const icon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="'+glyphs[k]+'"/></svg>';
const mini=kind=>'<span class="pref-demo pref-'+kind+'"><span class="pref-window"><span class="pref-rail"><i></i><i></i><i></i><i></i><i></i></span><span class="pref-main"><i></i><i></i><span class="pref-mini-chart"><svg viewBox="0 0 124 30" preserveAspectRatio="none" fill="none" aria-hidden="true"><path d="M2 26 17 20 30 23 43 12 55 18 69 8 82 14 96 4 110 9 122 2" stroke="currentColor"/></svg></span></span></span></span>';
const themes={light:'Светлая',dark:'Тёмная',system:'Системная'};
export function settingsMarkup(){
 return '<div class="prefs"><section aria-labelledby="pref-theme-header"><h2 id="pref-theme-header">Тема оформления</h2><div class="pref-themes" role="group" aria-label="Тема оформления">'+Object.entries(themes).map(([v,label])=>'<button type="button" data-pref-theme="'+v+'" aria-pressed="false"><span class="pref-sample" aria-hidden="true">'+(v==='dark'?'':mini('day'))+(v==='light'?'':mini('night'))+'</span><span class="pref-caption">'+label+'<span class="pref-dot">'+icon('check')+'</span></span></button>').join('')+'</div></section>'+
 '<section aria-labelledby="pref-data-header"><h2 id="pref-data-header">Отображение данных</h2><div class="pref-panel"><label class="pref-row pref-period"><span class="pref-icon">'+icon('calendar')+'</span><span class="pref-copy"><strong>Период по умолчанию</strong><small>Для Главной, Аналитики, Аккаунтов и Финансов</small></span><span class="pref-select"><select aria-label="Период по умолчанию">'+Object.entries(PERIOD_LABELS).map(([v,l])=>'<option value="'+v+'">'+l+'</option>').join('')+'</select>'+icon('down')+'</span></label>'+
 '<button class="pref-row pref-privacy" type="button" role="switch" aria-checked="false" aria-label="Скрывать финансовые показатели" aria-describedby="pref-privacy-info"><span class="pref-icon">'+icon('eye')+'</span><span class="pref-copy"><strong>Скрывать финансовые показатели</strong><small id="pref-privacy-info">Суммы, начисленные минуты, остатки и окупаемость скрыты.</small></span><span class="pref-switch" aria-hidden="true"></span></button></div></section>'+
 '<section aria-labelledby="pref-store-header"><h2 id="pref-store-header">Управление данными</h2><div class="pref-panel"><button class="pref-row" type="button" data-open-page="backups" aria-label="Резервные копии"><span class="pref-icon">'+icon('drive')+'</span><span class="pref-copy"><strong>Резервные копии</strong><small class="pref-backup-status"></small></span>'+icon('next')+'</button><button class="pref-row" type="button" data-open-page="diagnostics"><span class="pref-icon">'+icon('diagnostics')+'</span><span class="pref-copy"><strong>Диагностика</strong></span>'+icon('next')+'</button></div></section>'+
 '<section aria-labelledby="pref-metrica-header"><h2 id="pref-metrica-header">Аналитика использования</h2><div class="pref-panel"><div class="pref-row"><span class="pref-copy"><strong>Яндекс Метрика (необязательно)</strong><small>Только просмотры разделов и технические данные соединения. Логины, суммы, история и содержимое полей не отправляются. Отказ не ограничивает работу RentLedger.</small><small class="pref-metrica-status" role="status"></small></span></div><button class="pref-row" type="button" data-g-action="consent"><span class="pref-copy"><strong>Условия согласия на аналитику</strong></span></button><button class="pref-row" type="button" data-metrica-choice="yes" disabled><span class="pref-copy"><strong>Разрешить аналитику</strong></span></button><button class="pref-row" type="button" data-metrica-choice="no"><span class="pref-copy"><strong>Отказаться / отозвать согласие</strong></span></button></div></section>'+
 '<section aria-labelledby="pref-info-header"><h2 id="pref-info-header">Информация и поддержка</h2><div class="pref-panel">'+
 [['terms','Условия использования'],['privacy','Конфиденциальность'],['help','Помощь']].map(([action,label])=>
  '<button class="pref-row" type="button" data-g-action="'+action+'" aria-haspopup="dialog"><span class="pref-copy"><strong>'+label+'</strong></span>'+icon('next')+'</button>'
 ).join('')+'</div></section>'+
 '<div class="pref-auto" role="status">'+icon('check')+'<span></span></div></div>';
}
export function mountGraphiteSettings(section,{preferences,chooseTheme,choosePeriod,togglePrivacy,metrica}){
 section.innerHTML=settingsMarkup();
 const $=s=>section.querySelector(s),period=$('.pref-period select'),privacy=$('.pref-privacy');
 function refresh(){
  section.querySelectorAll('[data-pref-theme]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.prefTheme===preferences.theme)));
  period.value=preferences.period;privacy.setAttribute('aria-checked',String(preferences.privacy));
  $('.pref-backup-status').textContent=backupStatusLabel(getLastBackupStamp());
  const allow=$('[data-metrica-choice="yes"]');
  allow.disabled=!metrica||metrica.choice==='yes';
  $('.pref-metrica-status').textContent=metrica?.failed?'Не удалось сохранить выбор. Сбор остановлен в этом окне. Проверьте настройки хранилища.':!metrica?.enabled?(metrica?.choice==='yes'?'Выбор сохранён. Сбор отключён до согласования политики; перед запуском потребуется подтверждение.':metrica?.choice==='no'?'Отказ сохранён. Сбор отключён.':'Сбор отключён до согласования политики конфиденциальности.'):metrica.allowed?'Согласие предоставлено.':metrica.choice==='no'?'Отказ сохранён. Аналитика отключена.':'Аналитика отключена; согласие не предоставлено.';
  const status=$('.pref-auto');status.classList.toggle('pref-error',preferences.unavailable);
  status.querySelector('span').textContent=preferences.unavailable?'Хранилище недоступно. Изменения могут действовать только до перезагрузки.':'Изменения сохраняются автоматически';
 }
 section.querySelectorAll('[data-pref-theme]').forEach(b=>b.addEventListener('click',()=>{chooseTheme(b.dataset.prefTheme);refresh();}));
 period.addEventListener('change',()=>{choosePeriod(period.value);refresh();});
 privacy.addEventListener('click',()=>{togglePrivacy();refresh();});
 section.querySelectorAll('[data-metrica-choice]').forEach(button=>button.addEventListener('click',()=>{metrica?.choose(button.dataset.metricaChoice==='yes');refresh();}));
 metrica?.subscribe(refresh);
 refresh();
 return {refresh};
}
