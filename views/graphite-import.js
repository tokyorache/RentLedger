import core from '../core.js?v=12';
import {state} from '../store.js?v=13';
import {escapeHtml as h,privateMode,money,showToast,pluralRu} from '../ui.js?v=2';
import {emitDataChanged} from '../events.js';
import {analyzeImportSource,importLimitError,repairImportUnit,buildImportReview,importReviewFingerprint,importPage,MAX_IMPORT_BYTES} from './import-model.js?v=2';
import {commitGraphiteImport,undoGraphiteImport} from './import-storage.js?v=5';

const {formatDateTime}=core;
const fmt=n=>Number(n).toLocaleString('ru-RU',{maximumFractionDigits:2});
const countLabel=n=>fmt(n)+' '+pluralRu(n,['запись','записи','записей']);
const names={session:'Сессии',finance:'Финансовые операции',mixed:'Разные типы данных'};
const icons={x:'m6 6 12 12M18 6 6 18',arrow:'M3 12h17m-6-6 6 6-6 6',file:'M5 3h9l5 5v13H5zM14 3v6h5M12 17v-6m-3 3 3-3 3 3',check:'m5 12 5 5L20 7',undo:'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10'};
const icon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[k]+'"/></svg>';
const btn=(action,label,cls='',off=false,extra='')=>'<button type="button" class="'+cls+'" data-imp="'+action+'"'+(off?' disabled':'')+extra+'>'+label+'</button>';
const examples={
 sessions:'2026-12-24 12:45:05\n90\ndemo_atlas\nExample Game A\n2026-12-24 13:15:00\n45\ndemo_nova\nExample Game B',
 finance:'2026-12-24 10:00:00 | Перенос времени. | 0 мин. | 1080 мин. | 1080 мин. | -\n2026-12-24 15:00:00 | Заявка обработана. | - | 1080 мин. | - | 70 руб.',
 issues:'2026-12-24 12:45:05;90;demo_atlas;Example Game A\n2026-12-24 12:45:05;90;demo_atlas;Example Game A\n2026-12-24 13:15:00;?;demo_nova;Example Game B',
 matches:'2026-12-24 10:00:00 | Возврат комиссии. | 0 мин. | 60 мин. | 60 мин. | -\n2026-12-24 10:00:00 | Возврат комиссии. | 0 мин. | 60 мин. | 60 мин. | -\n2026-12-24 15:00:00 | Возврат комиссии. | 60 мин. | 60 мин. | 120 мин. | -'
};
export function importRecordMarkup(unit,kind,masked=false){
 const r=unit.record;
 if(!r)return '';
 const session=kind==='session';
 const first=session?r.game:r.description;
 const second=session?r.account+' · '+formatDateTime(r.startedAt,true):formatDateTime(r.timestamp,true);
 const detail=masked?'••••':session?fmt(r.duration)+' мин':(r.amountRaw&&r.amountRaw!=='-'?r.amountRaw:r.quantityRaw||'—');
 const extra=masked?'••••':session?money(r.duration*core.RUB_PER_MINUTE):'Строка '+unit.no;
 const raw=(!session&&!masked)?'<small>До: '+h(r.balanceBeforeRaw)+' · После: '+h(r.balanceAfterRaw)+' · Количество: '+h(r.quantityRaw)+'</small>':'';
 return '<div class="im-record"><span><b>'+h(first)+'</b><small>'+h(second)+'</small>'+raw+'</span><span><b>'+h(detail)+'</b><small>'+h(extra)+'</small></span></div>';
}
export function importReportMarkup(result,masked=false){
 const message=result.undone?'Добавленные записи удалены из локальной базы. Остальные данные не изменены.':'Всего · '+fmt(result.total)+' · Добавлено · '+fmt(result.rows.length)+' · Дубли · '+fmt(result.duplicates-result.possible)+(result.possible?' · Возможные повторы · '+fmt(result.possible):'')+' · Пропущено вручную · '+fmt(result.skipped);
 return '<div class="im-result" role="status"><span class="im-success">'+icon(result.undone?'undo':'check')+'</span><h3>'+ (result.undone?'Импорт отменён':'Импорт завершён')+'</h3><p>'+h(message)+'</p>'+(!result.undone&&result.kind==='session'?'<strong class="im-summary">'+(masked?'••••':h(fmt(result.minutes)+' мин · '+money(result.income)))+'</strong>':'')+(!result.logged||result.undoLogged===false?'<p class="im-warning">Данные сохранены, но журнал изменений записать не удалось. Не повторяйте импорт.</p>':'')+'</div>';
}
function pageMarkup(rows,page,key,render){
 const p=importPage(rows,page);
 const paging=p.pages<=1?'':'<div class="im-pages"><span>'+fmt(p.first)+'–'+fmt(p.last)+' из '+fmt(p.total)+'</span><div>'+btn('page','Назад','',p.page===0,' data-list="'+key+'" data-page-no="'+(p.page-1)+'"')+btn('page','Далее','',p.page===p.pages-1,' data-list="'+key+'" data-page-no="'+(p.page+1)+'"')+'</div></div>';
 return p.rows.map(render).join('')+paging;
}

export function mountGraphiteImport({navigate,onShow,onHistory}){
 const dialog=document.createElement('dialog');dialog.className='im';dialog.setAttribute('aria-labelledby','im-heading');
 dialog.innerHTML='<div class="im-head"><h2 id="im-heading">Импорт</h2>'+btn('close',icon('x'),'im-close',false,' aria-label="Закрыть импорт"')+'</div><ol class="im-steps" aria-label="Этапы импорта">'+['Данные','Проверка','Итог'].map((v,i)=>'<li><span>'+(i+1)+'</span>'+v+'</li>').join('')+'</ol><div class="im-draft" hidden></div><div class="im-source">'+btn('file','<span class="im-file-symbol">'+icon('file')+'</span><span><b>Выберите файл</b><span class="im-drag"> или перетащите его сюда</span></span><small>CSV, TSV или TXT</small>','im-drop')+'<input type="file" class="im-file" hidden accept=".txt,.csv,.tsv,text/plain,text/csv,text/tab-separated-values"><div class="im-or">или</div><label class="im-lbl" for="im-input">Вставьте данные из RentalGames</label><textarea id="im-input" spellcheck="false" autocomplete="off" placeholder="Скопируйте строки сессий или финансовых операций"></textarea><div class="im-helper"><span class="im-detect" role="status">Тип данных определится автоматически</span>'+btn('clear','Очистить','',false,' hidden')+'</div><label class="im-type" hidden>Тип отчёта<select aria-label="Тип отчёта"><option value="">Автоматически</option><option value="session">Сессии</option><option value="finance">Финансы</option></select></label><div class="im-examples"><small>Примеры</small>'+[['sessions','Сессии'],['finance','Финансы'],['issues','С ошибками'],['matches','Совпадения']].map(([key,title])=>btn('example',title,'',false,' data-example="'+key+'"')).join('')+'</div><p class="im-example-note" hidden>Учебный пример: его можно проверить, но нельзя добавить в рабочую базу. Замените его своим отчётом.</p><div class="im-warning im-source-warning" role="alert" hidden></div><div class="im-actions">'+btn('close','Закрыть')+btn('check','Проверить '+icon('arrow'),'im-main',true)+'</div></div><div class="im-out" hidden></div>';
 document.body.append(dialog);
 const $=s=>dialog.querySelector(s),text=$('#im-input'),file=$('.im-file'),out=$('.im-out'),sourceNode=$('.im-source'),draftNode=$('.im-draft'),type=$('.im-type select');
 let step=1,draftText='',filename='',hint='',source=null,review=null,omitted=new Set(),included=new Set(),problem=0,pages={},revision='',fingerprint='',result=null,notice='',undoConfirm=false,busy=false,example=false,hasDraft=false,discardConfirm=false,readToken=0,reading=false,detectTimer,opener=null;
 const editTexts=new Map(),detailsOpen=new Set();
 function reset(){
  readToken++;reading=false;clearTimeout(detectTimer);step=1;draftText='';filename='';source=null;review=null;omitted=new Set();included=new Set();problem=0;pages={};result=null;notice='';undoConfirm=false;example=false;hasDraft=false;discardConfirm=false;editTexts.clear();detailsOpen.clear();text.value='';file.value='';type.value=hint;
 }
 function status(msg){notice=msg;const w=$('.im-source-warning');w.textContent=msg;w.hidden=!msg;}
 function draftBanner(){
  draftNode.hidden=step===3||!hasDraft;
  draftNode.innerHTML=draftNode.hidden?'':discardConfirm?'<div><strong>Удалить черновик?</strong><small>Правки и пропуски будут потеряны.</small></div>'+btn('keep','Оставить')+btn('discard-now','Удалить','im-danger'):'<div><strong>Черновик импорта</strong><small>Доступен до перезагрузки страницы</small></div>'+btn('discard','Сбросить');
 }
 function detect(){
  clearTimeout(detectTimer);
  if(!dialog.open||step!==1)return;
  source=analyzeImportSource(draftText,hint);
  const known=source.kind&&source.kind!=='mixed';
  $('.im-detect').textContent=!draftText.trim()?'Тип данных определится автоматически':known?names[source.kind]+' · '+countLabel(source.units.length):names[source.kind]||'Проверьте формат';
  $('.im-type').hidden=!draftText.trim()||source.kind==='mixed'||!!source.inferred;
  $('[data-imp="check"]').disabled=reading||!draftText.trim()||source.kind==='mixed'||!known;
  $('[data-imp="clear"]').hidden=!draftText;
  $('.im-drop small').textContent=filename||'CSV, TSV или TXT';
  $('.im-example-note').hidden=!example;
  if(source.kind==='mixed'||(!known&&draftText.trim()&&source.globalErrors.length))status(source.globalErrors.join(' '));
  else if(!known&&draftText.trim())status(source.globalErrors.join(' '));
  else status(notice);
 }
 function inputChanged(name='',isExample=false){
  readToken++;reading=false;clearTimeout(detectTimer);draftText=text.value;source=null;filename=name;example=isExample;hasDraft=false;discardConfirm=false;omitted.clear();included.clear();editTexts.clear();detailsOpen.clear();notice='';problem=0;pages={};
  $('[data-imp="check"]').disabled=true;
  $('[data-imp="clear"]').hidden=!draftText;
  $('.im-detect').textContent=draftText.trim()?'Определяем тип данных…':'Тип данных определится автоматически';
  $('.im-example-note').hidden=!example;draftBanner();
  detectTimer=setTimeout(detect,140);
 }
 function reviewMarkup(){
  const oldDetails=out.querySelectorAll('details[data-im-details]');
  oldDetails.forEach(el=>{if(el.open)detailsOpen.add(el.dataset.imDetails);else detailsOpen.delete(el.dataset.imDetails);});
  review=buildImportReview(source,{sessions:state.sessions,finance:state.finance,omitted,included});
  revision=state.revision;fingerprint=importReviewFingerprint(review);
  problem=Math.max(0,Math.min(problem,review.bad.length-1));
  const counts=[['Готово',review.valid.length,'im-green'],['Дубли',review.duplicates.length,''],['Ошибки',review.bad.length+(review.blocked?1:0),'im-amber']];
  if(review.skipped.length)counts.push(['Пропущено',review.skipped.length,'']);
  const block=(key,title,body)=>'<details data-im-details="'+key+'"'+(detailsOpen.has(key)?' open':'')+'><summary class="im-summary">'+h(title)+'</summary>'+body+'</details>';
  let html='<div class="im-title"><h3>'+h(names[review.kind]||'Проверка данных')+'</h3><small>'+countLabel(review.total)+'</small></div><div class="im-counts">'+counts.map(([label,n,c])=>'<span><small>'+label+'</small><b class="'+c+'">'+fmt(n)+'</b></span>').join('')+'</div>';
  if(review.globalErrors.length)html+='<div class="im-problem" role="alert">'+review.globalErrors.map(x=>'<p>'+h(x)+'</p>').join('')+'</div>';
  if(review.bad.length&&!source.blocked){
   const u=review.bad[problem],edit=editTexts.get(u.start)??u.raw;
   html+='<div class="im-problem"><div class="im-line"><span class="im-amber">'+(source.layout==='blocks'?'Блок ':'Строка ')+u.no+'</span><small>Ошибка '+(problem+1)+' из '+review.bad.length+'</small></div>'+u.errors.map(e=>'<p>'+h(e)+'</p>').join('')+'<label class="sr-only" for="im-correction">Исправить запись</label><textarea id="im-correction" spellcheck="false">'+h(edit)+'</textarea><div class="im-inline">'+btn('problem-prev','←','',problem===0,' aria-label="Предыдущая ошибка"')+btn('problem-next','→','',problem>=review.bad.length-1,' aria-label="Следующая ошибка"')+btn('skip','Пропустить')+btn('fix','Проверить строку')+'</div></div>';
  }
  if(review.skipped.length)html+=block('skipped','Пропущено вручную · '+fmt(review.skipped.length),pageMarkup(review.skipped,pages.skipped,'skipped',u=>'<div class="im-choice"><span>Запись '+u.no+'<small>'+h(u.raw)+'</small></span>'+btn('restore','Вернуть','',false,' data-unit="'+u.start+'"')+'</div>'));
  const exact=review.duplicates.filter(u=>u.separate===undefined);
  if(exact.length)html+=block('duplicates','Дубли не добавятся · '+fmt(exact.length),pageMarkup(exact,pages.duplicates,'duplicates',u=>importRecordMarkup(u,review.kind)));
  if(review.possible.length){
   html+='<p class="im-warning">Возможные совпадения с ручными записями. Если строка RG заменяет ручную операцию, сначала удалите ручную запись. Раздельный учёт может удвоить выплату.</p>'+pageMarkup(review.possible,pages.possible,'possible',u=>'<div class="im-choice"><span><strong>Строка '+u.no+' · '+h(u.record.description)+'</strong><small>'+h(formatDateTime(u.record.timestamp,true))+' · '+h(u.record.amountRaw||u.record.quantityRaw||'—')+'</small><small>'+(u.separate?'Отдельная операция':'Не добавится')+'</small></span>'+btn('separate',u.separate?'Исключить':'Учесть отдельно','',false,' data-unit="'+u.start+'"')+'</div>');
  }
  if(review.valid.length){
   const list=pageMarkup(review.valid,pages.valid,'valid',u=>importRecordMarkup(u,review.kind));
   html+=(review.bad.length||review.blocked?block('valid','Готовы к импорту · '+fmt(review.valid.length),list):list);
   if(review.kind==='session')html+='<p class="im-message">'+h(fmt(review.minutes)+' мин · '+money(review.income))+' до комиссий</p>';
   else if(review.projected)html+='<p class="im-message">Расчёт после импорта: накоплено '+h(review.projected.minutes===null?'нет данных':fmt(review.projected.minutes)+' мин')+' · счёт RG до возврата 10%: '+h(review.projected.mainRub===null?'нет данных':money(review.projected.mainRub))+'. При неполной истории необходима сверка.</p>';
  }
  for(const w of review.warnings)html+='<p class="im-warning">'+h(w)+'</p>';
  const info=notice|| (example?'Учебный пример не добавляется в рабочую базу.':review.blocked?'Исправьте исходный отчёт на первом шаге.':review.bad.length?'Исправьте или пропустите проблемную запись.':!review.valid.length?'Новых записей нет. Изменения не нужны.':'Перед импортом будет создан локальный снимок текущих данных.');
  return html+'<p class="'+(notice||review.blocked?'im-warning':'im-message')+'" role="status">'+h(info)+'</p><div class="im-actions">'+btn('back','К данным')+btn('apply',busy?'Сохранение…':'Добавить · '+fmt(review.valid.length),'im-main',busy||!review.canApply||example)+'</div>';
 }
 function resultMarkup(){
  return importReportMarkup(result)+ (notice?'<p class="im-warning" role="alert">'+h(notice)+'</p>':'')+
    (!result.undone&&!undoConfirm?'<div class="im-undo">'+btn('undo',icon('undo')+'Отменить импорт')+'</div>':'')+
    (undoConfirm?'<p class="im-message">Удалить только добавленные этим импортом записи? Перед отменой будет создан снимок.</p><div class="im-actions">'+btn('cancel-undo','Назад','',busy)+btn('revert',busy?'Отмена…':'Отменить импорт','im-danger',busy)+'</div>':
    '<div class="im-actions">'+btn('again','Новый импорт')+(!result.undone?btn('show',result.kind==='session'?'К сессиям':'К финансам'):'')+btn('history','История')+btn('done','Готово','im-main')+'</div>');
 }
 function paint(){
  draftBanner();sourceNode.hidden=step!==1;out.hidden=step===1;
  [...$('.im-steps').children].forEach((el,i)=>{el.toggleAttribute('data-past',i+1<step);if(i+1===step)el.setAttribute('aria-current','step');else el.removeAttribute('aria-current');el.querySelector('span').innerHTML=i+1<step?icon('check'):String(i+1);});
  if(step===1){out.replaceChildren();text.value=draftText;type.value=hint;detect();}
  else out.innerHTML=step===2?reviewMarkup():resultMarkup();
  $('.im-close').disabled=busy;
 }
 function open(kind=''){
  if(privateMode()){showToast('Покажите финансовые показатели, чтобы продолжить импорт.',undefined,undefined,'warning');return;}
  if(dialog.open)return;
  opener=document.activeElement;
  if(!hasDraft||step===3){hint=kind;reset();}else if(step===1&&!hint)hint=kind;
  discardConfirm=false;notice='';dialog.showModal();paint();$('.im-close').focus({preventScroll:true});
 }
 function close(destination=''){
  if(busy)return;
  readToken++;reading=false;clearTimeout(detectTimer);
  if(step<3&&draftText.trim()){hasDraft=true;discardConfirm=false;}
  else reset();
  dialog.close();out.replaceChildren();text.value='';file.value='';
  if(destination==='history')navigate('history',false,true);
  else if(opener?.isConnected&&opener.getClientRects().length)opener.focus({preventScroll:true});
  else document.querySelector('.g-head [data-g-action=import]')?.focus({preventScroll:true});
 }
 async function loadFile(f){
  if(!f||busy)return;
  const token=++readToken;reading=true;clearTimeout(detectTimer);$('[data-imp="check"]').disabled=true;status('Читаем файл…');
  try{
   if(!/\.(txt|csv|tsv)$/i.test(f.name)||f.size>MAX_IMPORT_BYTES)throw new Error('Выберите файл TXT, CSV или TSV размером до 20 МБ.');
   let value;try{value=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());}catch{throw new Error('Файл не в UTF-8. Сохраните его в UTF-8 и повторите импорт.');}
   if(token!==readToken||!dialog.open)return;
   if(!value.trim()||value.includes('\u0000'))throw new Error('Файл пуст или не содержит текст.');
   const error=importLimitError(value);
   if(error)throw new Error(error);
   text.value=value;inputChanged(f.name);detect();
  }catch(e){if(token===readToken&&dialog.open){reading=false;notice=e.message;detect();}}
 }
 // Avoid laying out an oversized paste in the textarea before rejecting it.
 text.addEventListener('paste',e=>{
  const pasted=e.clipboardData?.getData('text/plain');
  if(!pasted)return;
  const error=importLimitError(text.value.slice(0,text.selectionStart)+pasted+text.value.slice(text.selectionEnd));
  if(error){e.preventDefault();status(error);}
 });
 text.addEventListener('input',()=>inputChanged());
 type.addEventListener('change',()=>{hint=type.value;notice='';detect();});
 file.addEventListener('change',()=>{const f=file.files[0];file.value='';loadFile(f);});
 const drop=$('.im-drop');
 drop.addEventListener('dragover',e=>{e.preventDefault();drop.classList.add('im-over');});
 drop.addEventListener('dragleave',()=>drop.classList.remove('im-over'));
 drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('im-over');loadFile(e.dataTransfer?.files?.[0]);});
 out.addEventListener('input',e=>{if(e.target.id==='im-correction'){const u=review.bad[problem];if(u)editTexts.set(u.start,e.target.value);}});
 dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
 dialog.addEventListener('click',async e=>{
  const b=e.target.closest('button[data-imp]');if(!b||busy)return;
  const action=b.dataset.imp,unit=Number(b.dataset.unit);
  if(action==='close'||action==='done'){close();return;}
  if(action==='file'){file.click();return;}
  if(action==='clear'){text.value='';inputChanged();detect();text.focus();return;}
  if(action==='example'){
   if(draftText.trim()&&!example&&!window.confirm('Заменить текущие данные учебным примером?'))return;
   hint=b.dataset.example==='finance'||b.dataset.example==='matches'?'finance':'session';text.value=examples[b.dataset.example];inputChanged('',true);detect();return;
  }
  if(action==='discard'){discardConfirm=true;draftBanner();return;}
  if(action==='keep'){discardConfirm=false;draftBanner();return;}
  if(action==='discard-now'||action==='again'){reset();paint();return;}
  if(action==='check'){clearTimeout(detectTimer);if(!source)detect();if(!source.kind||source.kind==='mixed'){detect();return;}step=2;problem=0;pages={};notice='';paint();out.querySelector('h3')?.setAttribute('tabindex','-1');out.querySelector('h3')?.focus();return;}
  if(action==='back'){step=1;notice='';paint();text.focus();return;}
  if(action==='page'){pages[b.dataset.list]=Number(b.dataset.pageNo);paint();return;}
  if(action==='problem-prev'||action==='problem-next'){problem+=action==='problem-prev'?-1:1;notice='';paint();return;}
  if(action==='skip'){const u=review.bad[problem];if(u)omitted.add(u.start);notice='';paint();return;}
  if(action==='restore'){omitted.delete(unit);notice='';paint();return;}
  if(action==='separate'){if(included.has(unit))included.delete(unit);else included.add(unit);notice='';paint();return;}
  if(action==='fix'){
   const u=review.bad[problem];if(!u)return;
   const fix=repairImportUnit(source,u,$('#im-correction').value,omitted,included);
   if(fix.error){notice=fix.error;paint();return;}
   draftText=fix.text;source=fix.source;omitted=fix.omitted;included=fix.included;editTexts.clear();notice='';paint();return;
  }
  if(action==='apply'){
   if(!review.canApply||example||privateMode())return;
   const args={source,omitted:new Set(omitted),included:new Set(included),expectedRevision:revision,fingerprint};
   busy=true;notice='';paint();
   let response;try{response=await commitGraphiteImport(args);}catch(err){response={error:err.message||'Не удалось завершить импорт.'};}
   busy=false;
   if(response.error){notice=response.error;emitDataChanged();paint();return;}
   result=response;step=3;hasDraft=false;undoConfirm=false;notice='';emitDataChanged();paint();dialog.querySelector('.im-result h3')?.setAttribute('tabindex','-1');dialog.querySelector('.im-result h3')?.focus();return;
  }
  if(action==='undo'){undoConfirm=true;notice='';paint();return;}
  if(action==='cancel-undo'){undoConfirm=false;notice='';paint();return;}
  if(action==='revert'){
   busy=true;paint();let response;try{response=await undoGraphiteImport(result);}catch(err){response={error:err.message||'Отмена не выполнена.'};}
   busy=false;if(response.error){notice=response.error;}else{result=response;notice='';undoConfirm=false;}
   emitDataChanged();paint();return;
  }
  if(action==='show'){const batch=result;close();onShow(batch);return;}
  if(action==='history'){const batch=result;close();if(onHistory)onHistory(batch);else navigate('history',false,true);return;}
 });
 return {open,refresh(){if(privateMode()&&dialog.open&&!busy)close();}};
}
