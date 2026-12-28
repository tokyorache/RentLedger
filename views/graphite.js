import {privacyMarkup,consentMarkup,termsMarkup} from './graphite-legal.js?v=3';
import {mountOnboarding} from './onboarding.js?v=2';
import {helpMarkup,bindHelp} from './graphite-help.js?v=1';
import {mountGraphiteBackups} from './graphite-backups.js?v=3';
import {mountGraphiteSettings} from './graphite-settings.js?v=10';
// Graphite: подключение поведения к единственной HTML-оболочке.
import core from '../core.js?v=12';
import { mountGraphiteAnalytics } from './analytics.js?v=7';
import { mountGraphiteHome } from './home.js?v=6';
import { mountGraphiteFinance } from './graphite-finance.js?v=8';
import { mountGraphiteSessions } from './graphite-sessions.js?v=7';
import { mountGraphiteHistory } from './graphite-history.js?v=4';
import { mountGraphiteImport } from './graphite-import.js?v=6';
import { availableRange } from './dashboard-model.js?v=4';

const paths = {
  dashboard: 'M3 10 12 3l9 7v10H15v-7H9v7H3Z',
  analytics: 'M3 20V5m0 15h18M6 15l5-6 4 3 6-8M16 4h5v5',
  accounts: 'm3 7 9-5 9 5-9 5zM3 12l9 5 9-5M3 17l9 5 9-5',
  finance: 'M20 8V5H5a2 2 0 0 0 0 4h16v11H5a2 2 0 0 1-2-2V7m18 6h-5v4h5',
  sessions: 'M8 5h13M8 12h13M8 19h13M3 5h.2M3 12h.2M3 19h.2',
  history: 'M3 12a9 9 0 1 1 2.4 6M3 5v7h6m3-5v6l4 2',
  settings: 'M10 3h4l.6 2.5 2 .9 2.3-1.1 2 3.5-2 1.8v2.8l2 1.8-2 3.5-2.3-1.1-2 .9L14 21h-4l-.6-2.5-2-.9-2.3 1.1-2-3.5 2-1.8v-2.8l-2-1.8 2-3.5 2.3 1.1 2-.9ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 2.8q-1 .4-1 2.2m0 3h.01',
  support:'M12 21 4 13C-2 6 6 0 12 6c6-6 14 0 8 7Z',
  panel:'M3 4h18v16H3Zm7 0v16', plus:'M12 4v16M4 12h16', close:'M6 6l12 12M6 18 18 6',
  eye:'M2 12Q12-4 22 12 12 28 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  masked:'M3 3l18 18M6 7q-2 1-4 5 6 10 14 6M10 5q7-2 12 7l-2 3',
  more:'M5 12h.1m6.9 0h.1m6.9 0h.1', next:'m9 6 6 6-6 6',
  diagnostics:'M2 12h5l3-9 4 18 3-9h5', backups:'M4 4h16v5H4zm1 5v11h14V9M10 13h4'
};
const icon = name => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(name==='more'?4:1.75)+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
const names = {dashboard:'Главная',analytics:'Аналитика',accounts:'Аккаунты',finance:'Финансы',sessions:'Сессии',
  history:'История',settings:'Настройки',diagnostics:'Диагностика',backups:'Резервные копии'};
const info = {help:'Помощь', support:'Поддержать автора', feedback:'Обратная связь', terms:'Условия использования', privacy:'Конфиденциальность'};
const primary = ['dashboard','analytics','accounts','finance'];
const secondary = ['sessions','history'];
const pageButton = id => '<button type="button" data-page="'+id+'" aria-label="'+names[id]+'" title="'+names[id]+'">'+icon(id)+'<span>'+names[id]+'</span></button>';
const action = (id, label, glyph=id) => '<button type="button" data-g-action="'+id+'" aria-label="'+label+'" title="'+label+'">'+
  (glyph?icon(glyph):'')+'<span>'+label+'</span></button>';
const byId = id => document.getElementById(id);
const read = key => { try { return localStorage.getItem('rl-graphite-'+key); } catch { return null; } };
const save = (key,value) => { try { localStorage.setItem('rl-graphite-'+key,value); } catch { /* Действует до перезагрузки */ } };

export function mountGraphite({navigate,refresh,sessions,finance,refreshAccounts,preferences,onboarding,chooseTheme,onRestored,chooseFile,metrica}) {
  const root=document.documentElement;
  const shell=document.querySelector('.app-shell');
  const main=byId('mainContent');
  const period=byId('globalPeriod');
  const periodBar=document.querySelector('.g-period');
  periodBar.addEventListener('click',event=>{
    const button=event.target.closest('[data-range]');
    if(!button)return;
    period.value=button.dataset.range;
    period.dispatchEvent(new Event('change',{bubbles:true}));
  });
  function syncPeriod(){
    for(const button of periodBar.querySelectorAll('[data-range]')){
      button.setAttribute('aria-pressed',String(period.value===button.dataset.range));
    }
    const p=core.getPeriodRange(period.value);
    const range=p.start?p:availableRange(sessions(),current==='analytics'?[]:finance());
    const last=range?new Date(range.end.getTime()-1):null;
    const date=d=>d.toLocaleDateString('ru-RU',{day:'numeric',month:'short',...(period.value==='year'||range.start.getFullYear()!==last.getFullYear()?{year:'2-digit'}:{})});
    const label=!range?'За всё время':core.dayKey(range.start)===core.dayKey(last)?date(range.start):date(range.start)+' – '+date(last);
    periodBar.querySelector('.g-range span').textContent=label;
    period.title='Выбрать период · '+label;
  }
  const history=mountGraphiteHistory(byId('history'));
  const backups=byId('backups');
  const settings=byId('settings');
  const settingsView=mountGraphiteSettings(settings,{preferences,metrica,chooseTheme,choosePeriod:value=>{
    preferences.setPeriod(value);period.value=preferences.period;period.dispatchEvent(new Event('change',{bubbles:true}));
  },togglePrivacy:()=>changePrivacy(!preferences.privacy)});

  const analytics=byId('analytics');
  const analysis=mountGraphiteAnalytics(analytics,{sessions,period:()=>period.value});
  document.addEventListener('graphite-account-analytics',event=>{analysis.scopeAccount(event.detail.account);navigate('analytics',false,true);});
  mountGraphiteHome(periodBar);
  const setup=mountOnboarding(byId('dashboard'),onboarding,()=>({sessions:sessions(),finance:finance()}));
  const backupView=mountGraphiteBackups(backups,{onRestored,chooseFile});
  const finances=mountGraphiteFinance(byId('finance'),{period:()=>period.value,setPeriod:value=>{period.value=value;period.dispatchEvent(new Event('change',{bubbles:true}));},navigate,refreshAccounts,requestImport:()=>openImport('finance')});
  const journal=mountGraphiteSessions(byId('sessions'),{requestImport:()=>openImport('session')});
  const importer=mountGraphiteImport({navigate,onHistory:batch=>{navigate('history',false,true);history.show(batch?.historyId);},onShow:batch=>{
    if(batch.kind==='session'){navigate('sessions',false,true);journal.showImported(batch.rows);}
    else{navigate('finance',false,true);finances.showLedger();}
  }});
  for (const id of ['diagnostics','backups']) byId(id).insertAdjacentHTML('afterbegin','<button class="g-back" data-open-page="settings">← Настройки</button>');
  document.querySelector('.g-footer small').textContent='© '+new Date().getFullYear()+' RentLedger';
  const dialog=document.createElement('dialog');
  dialog.className='g-dialog';
  dialog.setAttribute('aria-labelledby','g-dialog-title');
  document.body.append(dialog);

  const mobile=matchMedia('(max-width: 650px)');
  const compact=matchMedia('(max-width: 820px)');
  const panel=document.querySelector('[data-g-action="panel"]');
  function fold(value) {
    shell.classList.toggle('g-fold',value);
    const label=value?'Развернуть меню':'Свернуть меню';
    panel.title=label;
    panel.setAttribute('aria-label',label);
    panel.setAttribute('aria-expanded',String(!value));
  }
  const syncFold=()=>fold(compact.matches || read('folded')==='true');
  panel.addEventListener('click',()=>{
    const collapsed=!shell.classList.contains('g-fold');
    fold(collapsed);
    if (!compact.matches) save('folded',String(collapsed));
  });
  compact.addEventListener('change',syncFold);
  mobile.addEventListener('change',()=>{ if (dialog.open&&!dialog.classList.contains('g-help')) dialog.close(); syncFold(); });
  syncFold();
  function mask(hidden) {
    root.toggleAttribute('data-private',hidden);
    const label=hidden?'Показать финансовые показатели':'Скрыть финансовые показатели';
    for (const button of document.querySelectorAll('[data-g-action="mask"]')) {
      button.innerHTML=icon(hidden?'masked':'eye')+'<span>'+label+'</span>';
      button.title=label;
      button.setAttribute('aria-label',label);
      button.setAttribute('aria-pressed',String(hidden));
    }
  }
  function changePrivacy(hidden){preferences.setPrivacy(hidden);mask(hidden);backupView.refreshPrivacy();refresh();settingsView.refresh();}
  mask(preferences.privacy);
  let current='dashboard';
  const refreshAnalysis=()=>analysis.refresh();
  const more=document.querySelector('[data-g-action="more"]');
  more.setAttribute('aria-haspopup','dialog');
  function selectPage(id) {
    if(current==='finance'&&id!=='finance')finances.leave();
    if(current==='sessions'&&id!=='sessions')journal.leave();
    if(current==='history'&&id!=='history')history.leave();
    if(current==='backups'&&id!=='backups')backupView.leave();
    current=id;
    byId('g-title').textContent=names[id];
    byId('g-title').toggleAttribute('data-home',id==='dashboard');
    if(id==='dashboard')byId('dashboard').querySelector('.gh-period-slot').append(periodBar);
    else if(id==='analytics')analytics.querySelector('.ga-period-slot').append(periodBar);
    else if(id==='finance')finances.slot.append(periodBar);
    else main.before(periodBar);
    syncPeriod();
    periodBar.hidden=!['dashboard','accounts','analytics','finance'].includes(id);
    const selected=!primary.includes(id);
    more.classList.toggle('active',selected);
    if(selected) more.setAttribute('aria-current','page'); else more.removeAttribute('aria-current');
    if(id==='analytics') refreshAnalysis();
    if(id==='backups'||id==='dashboard')backupView.refresh(id==='backups');
    if(id==='finance')finances.refresh();
    if(id==='history')history.open();
    if(id==='settings')settingsView.refresh();
  }
  const contents={
    help:helpMarkup(), guide:helpMarkup(),
    terms:termsMarkup,
    privacy:privacyMarkup, consent:consentMarkup,
    more:'<div class="g-list">'+secondary.concat(['settings','backups']).map(pageButton).join('')+action('help',info.help)+('<a class="g-link" data-support-link href="https://yoomoney.ru/fundraise/1ME8QDJ4L19.261227" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" aria-label="Поддержать автора">'+icon('support')+'<span>'+info.support+'</span></a>')+'</div>',
    import:''
  };
  const labels={...info,privacy:'Политика конфиденциальности',consent:'Согласие на аналитику',more:'Ещё',import:'Импорт',guide:'Помощь'};
  let importHint='';
  function openImport(kind=''){importHint=kind;if(root.hasAttribute('data-private'))openPanel('import');else importer.open(kind);}
  function openPanel(id) {
    if(id==='import'&&!root.hasAttribute('data-private')){if(dialog.open)dialog.close();importer.open(importHint);return;}
    const content=id==='import'&&root.hasAttribute('data-private')
      ? '<p>Предпросмотр импорта содержит суммы и минуты. Чтобы продолжить, включите их отображение.</p>'+action('reveal','Показать и продолжить','eye')
      : contents[id];
    const isHelp=id==='help'||id==='guide';
    dialog.classList.toggle('g-help',isHelp);
    dialog.classList.toggle('g-legal',id==='privacy'||id==='consent'||id==='terms');
    dialog.innerHTML='<div class="g-dialog-head"><h2 id="g-dialog-title">'+labels[id]+'</h2>'+action('close','Закрыть','close')+'</div>'+content;
    if(isHelp)bindHelp(dialog.querySelector('.hp-home'));
    dialog.scrollTop=0;
    if(!dialog.open)dialog.showModal();
    dialog.querySelector('button').focus();
  }
  dialog.addEventListener('click',event=>{
    if(event.target===dialog) {
      const r=dialog.getBoundingClientRect();
      if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();
    }
  });
  document.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button)return;
    const {gAction:key, importTo, page}=button.dataset;
    if(dialog.contains(button)&&(importTo||page)) {
      dialog.close();
      navigate(importTo||page,!!importTo,true);
      return;
    }
    if(!key)return;
    if(key==='close')dialog.close();
    else if(key==='mask'||key==='reveal'){
      const hidden=key==='mask'&&!root.hasAttribute('data-private');
      changePrivacy(hidden);
      if(key==='reveal')openPanel('import');
    }else if(key==='import')openImport();else if(Object.hasOwn(contents,key))openPanel(key);
  });
  return {names,selectPage,openImport,backupView,syncSettings:settingsView.refresh,refresh:()=>{setup.refresh();importer.refresh();history.refresh();settingsView.refresh();if(current==='backups'||current==='dashboard')backupView.refresh(current==='backups');syncPeriod();if(current==='analytics'||root.hasAttribute('data-private'))refreshAnalysis();if(current==='finance'||root.hasAttribute('data-private'))finances.refresh();}};
}
