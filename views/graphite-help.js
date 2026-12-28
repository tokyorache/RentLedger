// Static, offline help. No user records or network requests are involved.
const topics=[
 ['sessions','Как импортировать сессии?','В RentalGames откройте историю использования аккаунтов, выберите месяц и скопируйте отчёт целиком. В RentLedger нажмите «Импорт», выберите сессии, вставьте текст или откройте файл CSV, TSV, TXT. Проверьте предпросмотр, исправьте ошибки и подтвердите добавление.','отчет прокаты статистика'],
 ['months','Как импортировать историю за несколько месяцев?','RentalGames позволяет копировать историю использования только за один месяц. Начните с самого раннего нужного месяца: скопируйте его отчёт, импортируйте и проверьте результат. Повторите для каждого следующего месяца отдельно, включая текущий. Не нужно объединять отчёты вручную. Если импортируете текущий месяц повторно, точные дубли будут пропущены. Для просмотра всей истории выберите период «Всё».','месяц год месяцы январь периоды повтор'],
 ['duplicates','Что происходит с дублями?','Точные дубли отображаются в предпросмотре и не добавляются повторно. Возможные совпадения финансовых строк с ручными операциями проверяйте отдельно: если строка RG заменяет ручную операцию, сначала удалите ручную запись. Учитывайте совпадение отдельно только тогда, когда это действительно другая операция.','повтор дублирование совпадения'],
 ['finance','Как импортировать финансы?','Скопируйте отчёт финансовых операций RentalGames или выберите файл CSV, TSV, TXT. В «Импорте» выберите финансы, проверьте даты, операции и суммы, затем подтвердите добавление. Импорт записывает историю для учёта, но не переводит деньги и не выполняет операции в RentalGames.','баланс минуты рубли выплаты'],
 ['income','Чем начисления отличаются от выплат?','Начисления рассчитываются по сессиям и относятся к выбранному периоду. Выплаты отражают операции финансового отчёта и ручные записи. Начисления не означают, что деньги уже поступили на карту.','доход прибыль карта'],
 ['edit','Как изменить или удалить сессию?','Откройте «Сессии», найдите нужную запись и откройте её детали. Используйте доступные действия редактирования или удаления. Перед массовым удалением создайте резервную копию.','исправить ошибка'],
 ['undo','Как отменить импорт?','После добавления используйте «Отменить импорт», если действие доступно в результате импорта. В «Истории» можно проверить события импорта. Перед массовыми исправлениями сохраните копию данных.','отмена история'],
 ['backup','Как создать резервную копию?','Откройте «Резервные копии» через «Настройки» или меню «Ещё». Создайте и скачайте JSON-файл. Храните его отдельно от браузера: очистка данных сайта или удаление PWA могут привести к потере локальных записей. Копия содержит полные данные, даже при скрытых суммах.','экспорт скачать сохранение перенос'],
 ['restore','Как восстановить данные?','В «Резервных копиях» выберите JSON-файл и проверьте сравнение. «Объединить» добавляет отсутствующие идентификаторы и сохраняет текущую версию при расхождениях. «Заменить всё» заменяет текущие записи данными из копии; требуется отдельное подтверждение. Перед изменением создаётся снимок текущих данных. До подтверждения записи не меняются.','восстановление бэкап перенос импорт json'],
 ['offline','Работает ли RentLedger без интернета?','После первого успешного запуска и сохранения ресурсов приложения можно пользоваться локальными записями, импортировать скопированные отчёты и открывать помощь без сети. Для получения новых отчётов на RentalGames и отправки электронной почты нужна связь.','офлайн pwa интернет сеть'],
 ['onboarding','Как вернуться к инструкциям после пропуска настройки?','Помощь остаётся доступной в боковом меню на компьютере, в меню «Ещё» на телефоне и внизу страниц. Вы можете использовать инструкции в любое время, даже если настройка завершена или пропущена.','начало работы онбординг настройка']
];
const normalize=value=>String(value).toLocaleLowerCase('ru').replaceAll('ё','е').trim();
export function filterHelp(query=''){
 const words=normalize(query).split(/\s+/).filter(Boolean);
 return topics.filter(topic=>words.every(word=>normalize(topic.join(' ')).includes(word)));
}
export function helpMarkup(){
 return `<div class="hp-home"><section class="hp-faq" aria-labelledby="hp-faq-title">
 <h3 id="hp-faq-title">Частые вопросы</h3>
 <div class="hp-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg><input type="search" id="hp-query" aria-label="Поиск по частым вопросам" placeholder="Найти ответ" maxlength="200"><button type="button" data-hp-clear hidden aria-label="Очистить поиск">×</button></div>
 <p class="hp-count" role="status" aria-live="polite"></p>
 <div class="hp-questions">${topics.map(([id,title,answer])=>`<details data-hp-id="${id}"><summary>${title}</summary><p>${answer}</p></details>`).join('')}</div>
 <div class="hp-empty" hidden><p>Ничего не найдено. Попробуйте другой запрос.</p><button type="button" data-hp-clear>Сбросить поиск</button></div>
 </section><aside class="hp-side" aria-label="Начало работы и обратная связь"><section class="hp-card"><h3>Начало работы</h3>
 <p>Следуйте инструкциям или сразу перейдите к нужному действию.</p>
 <ol class="hp-steps"><li><button type="button" data-hp-topic="sessions">Импорт сессий</button></li><li><button type="button" data-hp-topic="months">История за несколько месяцев</button></li><li><button type="button" data-hp-topic="finance">Импорт финансов</button></li><li><button type="button" data-hp-topic="backup">Резервная копия</button></li><li><button type="button" data-hp-topic="restore">Восстановление данных</button></li></ol>
 <div class="hp-actions"><button type="button" data-import-to="sessions">Импортировать сессии</button><button type="button" data-import-to="finance">Импортировать финансы</button><button type="button" data-page="backups">Резервные копии</button><button type="button" data-page="diagnostics">Диагностика</button></div>
 </section><section class="hp-card"><h3>Обратная связь</h3><p>Откроется ваш почтовый клиент. RentLedger не прикрепляет данные и не отправляет письмо автоматически.</p><a class="g-link hp-email" href="mailto:rentledger@mail.ru">rentledger@mail.ru</a></section></aside></div>`;
}
export function bindHelp(root){
 const input=root.querySelector('#hp-query'),rows=[...root.querySelectorAll('[data-hp-id]')];
 const count=root.querySelector('.hp-count'),empty=root.querySelector('.hp-empty'),clear=root.querySelector('.hp-search [data-hp-clear]');
 function update(){
  const ids=new Set(filterHelp(input.value).map(topic=>topic[0]));
  for(const row of rows){row.hidden=!ids.has(row.dataset.hpId);if(row.hidden)row.open=false;}
  count.textContent='Найдено ответов: '+ids.size;
  empty.hidden=ids.size!==0;clear.hidden=!input.value;
 }
 input.addEventListener('input',update);
 root.addEventListener('click',event=>{
  const button=event.target.closest('button');if(!button)return;
  if(button.hasAttribute('data-hp-clear')){input.value='';update();input.focus();}
  else if(button.dataset.hpTopic){
   input.value='';update();
   const row=rows.find(row=>row.dataset.hpId===button.dataset.hpTopic);
   if(row){row.open=true;row.querySelector('summary').focus({preventScroll:true});row.scrollIntoView({block:'nearest'});}
  }
 });
 update();
}
