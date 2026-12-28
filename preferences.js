// Display preferences only. No user records are modified here.
export const THEME_KEY='rg-analytics-theme';
export const DEFAULT_PERIOD_KEY='rl-graphite-default-period';
export const PRIVACY_KEY='rl-graphite-privacy';
export const LEGACY_PERIOD_KEY='rg-analytics-period';
export const THEME_CHOICES=['light','dark','system'];
export const PERIOD_LABELS={today:'Сегодня','7d':'7 дней','30d':'30 дней',month:'Текущий месяц',year:'12 месяцев',all:'Всё время'};
export function resolveTheme(choice,systemDark=true){
 return choice==='system'?(systemDark?'dark':'light'):choice==='light'?'light':'dark';
}
export function createPreferences(storage){
 let readFailed=false;const unsaved=new Set();
 const read=key=>{try{return storage.getItem(key);}catch{readFailed=true;return null;}};
 const write=(key,value)=>{try{storage.setItem(key,value);unsaved.delete(key);return true;}catch{unsaved.add(key);return false;}};
 const savedTheme=read(THEME_KEY),savedPeriod=read(DEFAULT_PERIOD_KEY),legacy=read(LEGACY_PERIOD_KEY);
 let theme=THEME_CHOICES.includes(savedTheme)?savedTheme:'dark';
 let period=Object.hasOwn(PERIOD_LABELS,savedPeriod)?savedPeriod:Object.hasOwn(PERIOD_LABELS,legacy)?legacy:'month';
 let privacy=read(PRIVACY_KEY)==='true';
 return {
  get theme(){return theme;},get period(){return period;},get privacy(){return privacy;},
  get unavailable(){return readFailed||unsaved.size>0;},
  setTheme(value){if(!THEME_CHOICES.includes(value))return false;theme=value;return write(THEME_KEY,value);},
  setPeriod(value){if(!Object.hasOwn(PERIOD_LABELS,value))return false;period=value;return write(DEFAULT_PERIOD_KEY,value);},
  setPrivacy(value){if(typeof value!=='boolean')return false;privacy=value;return write(PRIVACY_KEY,String(value));}
 };
}
export function backupStatusLabel(stamp){
 if(!stamp)return 'Резервная копия ещё не создана';
 const date=new Date(stamp);
 return Number.isFinite(date.getTime())?'Последняя копия · '+date.toLocaleDateString('ru-RU',{day:'numeric',month:'long'})+', '+date.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}):'Дата копии неизвестна';
}
