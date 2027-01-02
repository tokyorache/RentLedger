// Enabled only in the separately reviewed analytics release; the package and deploy gates require explicit approval.
export const METRICA_RELEASE_ENABLED = true;
export const METRICA_ORIGIN = 'https://rentledger.ru';
export const CONSENT_KEY = 'rl-metrica-consent-policy-v1';
export const ACTIVE_CONSENT = 'active-yes-v2';
export const SECTION_IDS = Object.freeze(['dashboard','analytics','accounts','finance','sessions','history','settings','diagnostics','backups']);
const CHANNEL = 'rl-metrica-v1';
const isSection = page => typeof page === 'string' && SECTION_IDS.includes(page);

// No access to state, URL, titles, DOM text, records, filters or backup data.
export function createConsentController({enabled=false,storage,connect,online=()=>true}) {
 let page=null, last=null, transport=null, failure=false, listeners=new Set();
 const read=()=>{try{return storage.getItem(CONSENT_KEY);}catch{return null;}};
 // A choice made before policy approval is remembered, but cannot activate a future counter.
 const choice=()=>{const value=read();return value==='no'?'no':value===ACTIVE_CONSENT||(!enabled&&value==='pending-yes')?'yes':null;};
 let allowed=enabled&&read()===ACTIVE_CONSENT;
 function stop(){transport?.close();transport=null;last=null;}
 function notify(){for(const callback of listeners)callback();}
 function sync(){
  const next=enabled&&read()===ACTIVE_CONSENT&&!failure;
  if(!next){allowed=false;stop();}
  else allowed=true;
 }
 function send(){
  if(!allowed||!online()||!page||last===page)return;
  try {
   if(!transport)transport=connect(()=>{
    sync();
    if(!online())stop();
    return allowed&&online();
   });
   transport.send(page);last=page;
  }catch{stop();}
 }
 function visit(id){
  if(!isSection(id))return;
  page=id;sync();send();
 }
 function choose(value){
  if(value!==true&&value!==false)return false;
  if(!value){allowed=false;stop();}
  try{
   const saved=value?(enabled?ACTIVE_CONSENT:'pending-yes'):'no';
   storage.setItem(CONSENT_KEY,saved);
   if(storage.getItem(CONSENT_KEY)!==saved)throw Error('Consent was not saved');
   failure=false;
  }catch{
   failure=true;allowed=false;stop();
   // If denial cannot be written, try deleting a previous opt-in.
   if(!value)try{storage.removeItem(CONSENT_KEY);}catch{}
   notify();return false;
  }
  sync();send();notify();return true;
 }
 function storageChanged(event){
  if(event?.type==='storage'&&(event.key===null||event.newValue!==ACTIVE_CONSENT))stop();
  sync();if(!online())stop();else send();notify();}
 return {enabled,get allowed(){return allowed;},get choice(){return failure?null:choice();},get failed(){return failure;},visit,choose,storageChanged,
  subscribe(callback){listeners.add(callback);return()=>listeners.delete(callback);}};
}

// Non-modal, in-flow banner. No focus is stolen on initial render or cross-tab updates.
export function mountConsentBanner(doc,controller){
 const banner=doc.getElementById('g-consent-banner');
 const status=banner.querySelector('.g-consent-status');
 function refresh(){
  const hadFocus=banner.contains(doc.activeElement);
  banner.hidden=controller.choice!==null;
  status.textContent=controller.failed?'Не удалось сохранить выбор. Аналитика не запущена. Попробуйте ещё раз.':controller.enabled?'':'Сбор отключён в этой сборке или на этом адресе. Перед запуском потребуется подтверждение согласия.';
  if(banner.hidden&&hadFocus)doc.getElementById('mainContent').focus({preventScroll:true});
 }
 banner.querySelectorAll('[data-consent-choice]').forEach(button=>button.addEventListener('click',()=>controller.choose(button.dataset.consentChoice==='yes')));
 controller.subscribe(refresh);refresh();
}

export function connectSandbox(doc,permitted=()=>true){
 const frame=doc.createElement('iframe');
 frame.hidden=true;frame.title='Изолированная аналитика';
 frame.setAttribute('sandbox','allow-scripts');
 frame.setAttribute('referrerpolicy','no-referrer');
 frame.setAttribute('aria-hidden','true');
 frame.src='./metrica-frame.html';
 let ready=false,closed=false,queue=[];
 const send=page=>{
  if(closed||!isSection(page))return;
  if(!ready){if(queue.length<32)queue.push(page);return;}
  // Sandboxed origin is opaque; only a constant page identifier is sent.
  if(!permitted()||closed)return;
  frame.contentWindow.postMessage({channel:CHANNEL,page},'*');
 };
 frame.addEventListener('load',()=>{
  if(closed||!permitted())return;
  ready=true;const pending=queue;queue=[];for(const item of pending)send(item);
 },{once:true});
 doc.body.append(frame);
 return {send,close(){closed=true;queue=[];frame.remove();}};
}

export function createMetrica(storage,win=window,doc=document){
 const enabled=METRICA_RELEASE_ENABLED&&win.location.origin===METRICA_ORIGIN;
 const controller=createConsentController({enabled,storage,online:()=>win.navigator?.onLine!==false,connect:check=>connectSandbox(doc,check)});
 win.addEventListener('offline',controller.storageChanged);
 win.addEventListener('online',controller.storageChanged);
 win.addEventListener('storage',event=>{
  if(event.key===CONSENT_KEY||event.key===null)controller.storageChanged(event);
 });
 return controller;
}
