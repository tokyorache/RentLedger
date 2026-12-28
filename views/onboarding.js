// First-run guidance is a display preference, never a data migration.
export const ONBOARDING_KEY='rl-graphite-onboarding-v1';
export function createOnboarding(storage,existing=false){
 let status;
 try{status=storage?.getItem(ONBOARDING_KEY);}catch{status='done';}
 if(status!=='active'&&status!=='done'){
  status=existing?'done':'active';
  try{storage?.setItem(ONBOARDING_KEY,status);}catch{}
 }
 function finish(){status='done';try{storage?.setItem(ONBOARDING_KEY,status);}catch{}}
 return {
  finish,
  progress(sessions,finance){
   // A dismissal in another tab must not be overwritten by this tab.
   try{if(storage?.getItem(ONBOARDING_KEY)==='done')status='done';}catch{}
   const session=sessions.length>0,financial=finance.length>0;
   if(session&&financial&&status==='active')finish();
   return {visible:status==='active',session,financial};
  }
 };
}
const check='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>';
const steps=[
 {page:'sessions',key:'session',title:'Импортируйте сессии',description:'Импортируйте отчёт RG за один месяц. Для нескольких месяцев повторите импорт.',label:'Импорт сессий'},
 {page:'finance',key:'financial',title:'Импортируйте финансы',description:'Добавьте отчёт финансовых операций для расчёта остатков и выплат.',label:'Импорт финансов'}
];
export function onboardingMarkup(progress){
 const count=Number(progress.session)+Number(progress.financial);
 return `<div class="go-head"><div><h2 id="go-title">${count?'Завершите настройку':'Добро пожаловать в RentLedger'}</h2><p>${count?'Продолжите настройку или начните пользоваться статистикой.':'Импортируйте отчёты RentalGames, чтобы увидеть начисления, аккаунты и баланс.'}</p></div><button class="go-skip" type="button" data-go-dismiss>Пропустить</button></div>
 <div class="go-progress"><span>Начало работы</span><span>${count} из 2</span><div class="go-track" role="progressbar" aria-label="Шаги настройки" aria-valuemin="0" aria-valuemax="2" aria-valuenow="${count}"><i style="width:${count*50}%"></i></div></div>
 <ol class="go-steps">${steps.map((step,i)=>`<li><span class="go-step-symbol${progress[step.key]?' go-complete':''}">${progress[step.key]?check:i+1}</span><div><h3>${step.title}</h3>${progress[step.key]?'':`<p>${step.description}</p>`}</div>${progress[step.key]?'<span class="go-status">Готово</span>':`<button class="button ${!progress.session&&i===0||progress.session&&i===1?'button-primary':''}" type="button" data-open-page="${step.page}" data-focus-import="true">${step.label}</button>`}</li>`).join('')}</ol>
 <div class="go-bottom"><div><strong>Уже есть резервная копия?</strong><p>Восстановите данные из JSON-файла.</p></div><button class="button" type="button" data-open-page="backups">Восстановить копию</button></div>
 <button type="button" class="button go-help" data-g-action="guide">Инструкции и помощь</button><p class="go-local">Данные хранятся в этом браузере. Для переноса используйте резервную копию.</p>`;
}
export function mountOnboarding(home,controller,getRecords){
 const section=document.createElement('section');section.className='card go-card';section.hidden=true;section.setAttribute('aria-labelledby','go-title');home.prepend(section);
 let previous='';
 function refresh(){
  const {sessions,finance}=getRecords(),progress=controller.progress(sessions,finance);
  const visible=progress.visible&&!document.documentElement.hasAttribute('data-private');
  section.hidden=!visible;home.classList.toggle('gh-setup-active',visible);
  // Avoid replacing focused controls when refreshing unrelated statistics.
  const key=String(progress.session)+String(progress.financial);
  if(visible&&key!==previous){section.innerHTML=onboardingMarkup(progress);previous=key;}
 }
 section.addEventListener('click',event=>{
  if(!event.target.closest('[data-go-dismiss]'))return;
  controller.finish();refresh();
  const target=home.querySelector('#gHomeEmpty:not([hidden]) h2, #gHomeChartCard:not([hidden]) h2');
  if(target){target.setAttribute('tabindex','-1');target.focus({preventScroll:true});}
 });
 return {refresh};
}
