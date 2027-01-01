// Модель аналитики: те же календарные периоды, нормализация и тариф, что в основном приложении.
import core from '../core.js?v=12';

const {getPeriodRange,isInPeriod,isInPreviousPeriod,parseDateTime,accountKey,gameKey,
  normalizeAccount,normalizeGame,incomeForMinutes,dayKey,monthKey}=core;
const midnight=d=>new Date(d.getFullYear(),d.getMonth(),d.getDate());
const addDays=(d,n)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
export const calendarDays=(a,b)=>Math.round((Date.UTC(b.getFullYear(),b.getMonth(),b.getDate())-
  Date.UTC(a.getFullYear(),a.getMonth(),a.getDate()))/86400000);
const alphabet=(a,b)=>a.name.localeCompare(b.name,'ru');
const fresh=()=>({minutes:0,count:0,maxMinutes:0});
function add(stat,minutes) {
  stat.minutes+=minutes;stat.count++;stat.maxMinutes=Math.max(stat.maxMinutes,minutes);
}
const finish=stat=>({...stat,income:incomeForMinutes(stat.minutes),average:stat.count?stat.minutes/stat.count:null});
const empty=()=>finish(fresh());
function aggregate(rows) {
  const total=fresh(),maps={game:new Map(),account:new Map()},days=new Set();
  for(const row of rows) {
    add(total,row.minutes);days.add(dayKey(row.date));
    for(const cut of ['game','account']){
      const key=row[cut],stat=maps[cut].get(key)||fresh();add(stat,row.minutes);maps[cut].set(key,stat);
    }
  }
  return {...finish(total),maps,activeDays:days.size,accounts:maps.account.size,games:maps.game.size};
}
export function buildAnalytics(rows,mode,filters={},today=new Date()) {
  const period=getPeriodRange(mode,today);
  const names={account:new Map(),game:new Map()},current=[],previous=[];
  let first=null,last=null;
  for(const row of rows) {
    const date=parseDateTime(row.startedAt),minutes=Number(row.duration);
    const account=accountKey(row.account),game=gameKey(row.game);
    if(!date||!Number.isFinite(minutes)||minutes<=0||!account||!game)continue;
    if(!names.account.has(account))names.account.set(account,normalizeAccount(row.account));
    if(!names.game.has(game))names.game.set(game,normalizeGame(row.game));
    if(!first||date<first)first=date;
    if(!last||date>last)last=date;
    if(filters.account&&account!==filters.account||filters.game&&game!==filters.game)continue;
    const value={date,minutes,account,game};
    if(isInPeriod(date,period))current.push(value);
    else if(isInPreviousPeriod(date,period))previous.push(value);
  }
  const range=period.start?{start:period.start,end:period.end}:first?{start:midnight(first),end:addDays(last,1)}:null;
  const priorRange=period.compare?{start:period.previousStart,end:period.previousEnd}:null;
  const now=aggregate(current),before=aggregate(previous);
  const groups={};
  for(const cut of ['game','account']){
    groups[cut]=[...new Set([...now.maps[cut].keys(),...before.maps[cut].keys()])].map(key=>{
      const active=now.maps[cut].has(key)?finish(now.maps[cut].get(key)):empty();
      const prior=before.maps[cut].has(key)?finish(before.maps[cut].get(key)):empty();
      return {key,name:names[cut].get(key),active,prior};
    });
  }
  const options=Object.fromEntries(Object.entries(names).map(([k,map])=>[k,[...map].map(([key,name])=>({key,name})).sort(alphabet)]));
  return {period,range,priorRange,days:range?calendarDays(range.start,range.end):0,
    current,previous,now,before,groups,options};
}

export const contributionValue=(stat)=>stat.income;
export const contributionDelta=(item)=>contributionValue(item.active)-contributionValue(item.prior);
export function contributionPage(items,{compare,expanded=false,query='',sort='impact',page=0}={}) {
  const value=item=>contributionValue(item.active);
  const diff=item=>contributionDelta(item);
  const fallback=compare?'impact':'amount';
  const allowed=[...(compare?['impact','up','down']:[]),'amount','sessions','az'];
  const selected=expanded&&allowed.includes(sort)?sort:fallback;
  const order={impact:(a,b)=>Math.abs(diff(b))-Math.abs(diff(a)),up:(a,b)=>diff(b)-diff(a),
    down:(a,b)=>diff(a)-diff(b),amount:(a,b)=>value(b)-value(a),sessions:(a,b)=>b.active.count-a.active.count,az:alphabet};
  const normalize=s=>gameKey(s).replace(/[’'ʼ:.,-]/g,'');
  const matches=items.filter(item=>!expanded||normalize(item.name).includes(normalize(query)))
    .sort((a,b)=>order[selected](a,b)||alphabet(a,b));
  const size=expanded?10:5,lastPage=Math.max(0,Math.ceil(matches.length/size)-1);
  const index=expanded?Math.max(0,Math.min(lastPage,page)):0;
  const visible=matches.slice(index*size,(index+1)*size);
  const metric=item=>compare?diff(item):value(item);
  const remainder=items.reduce((sum,item)=>sum+metric(item),0)-visible.reduce((sum,item)=>sum+metric(item),0);
  return {visible,total:items.length,matched:matches.length,page:index,lastPage,size,sort:selected,allowed,remainder};
}

export function grainOptions(model) {
  const days=Math.max(model.days,model.priorRange?calendarDays(model.priorRange.start,model.priorRange.end):0);
  return [...(days<=100?['day']:[]),...(days<=730?['week']:[]),...(days<=3653?['month']:[]),'year'];
}
export function defaultGrain(model) {
  const options=grainOptions(model);
  if(model.period.mode==='year'||!options.includes('day')&&options.includes('month'))return 'month';
  return options[0];
}
function bucketStart(date,grain,start) {
  if(grain==='day')return midnight(date);
  if(grain==='week')return addDays(start,Math.floor(calendarDays(start,date)/7)*7);
  if(grain==='month')return new Date(date.getFullYear(),date.getMonth(),1);
  return new Date(date.getFullYear(),0,1);
}
function nextBucket(d,grain) {
  if(grain==='day'||grain==='week')return addDays(d,grain==='week'?7:1);
  if(grain==='month')return new Date(d.getFullYear(),d.getMonth()+1,1);
  return new Date(d.getFullYear()+1,0,1);
}
const keyFor=(d,grain)=>grain==='month'?monthKey(d):grain==='year'?String(d.getFullYear()):dayKey(d);
function series(rows,range,grain) {
  if(!range)return [];
  const totals=new Map();
  for(const row of rows){
    const key=keyFor(bucketStart(row.date,grain,range.start),grain);
    const stat=totals.get(key)||fresh();add(stat,row.minutes);totals.set(key,stat);
  }
  const points=[];
  for(let d=bucketStart(range.start,grain,range.start);d<range.end;d=nextBucket(d,grain)){
    const start=d<range.start?range.start:d,next=nextBucket(d,grain),end=next>range.end?range.end:next;
    const stat=finish(totals.get(keyFor(d,grain))||fresh());
    points.push({start,end,...stat});
  }
  return points;
}
export function buildAnalyticsTrend(model,grain) {
  const safe=grainOptions(model).includes(grain)?grain:defaultGrain(model);
  return {grain:safe,current:series(model.current,model.range,safe),previous:series(model.previous,model.priorRange,safe)};
}
export function incomeShares(model,cut) {
  const total=model.now.income;
  if(!total)return [];
  const parts=model.groups[cut].filter(item=>item.active.income>0).map(item=>({key:item.key,name:item.name,income:item.active.income}))
    .sort((a,b)=>b.income-a.income||alphabet(a,b));
  if(parts.length>5){
    const rest=parts.splice(5);
    parts.push({key:null,name:'Остальные ('+rest.length+')',income:rest.reduce((sum,x)=>sum+x.income,0)});
  }
  return parts.map(part=>({...part,share:part.income/total}));
}

// Совместимость с проверками первого этапа: расчёт тот же, что в полной аналитике.
export function compareGames(rows,mode,today=new Date()) {
  // У старых вызывающих сторон не требовалось поле account.
  const model=buildAnalytics(rows.map(row=>({...row,account:row.account||'—'})),mode,{},today);
  const games=model.groups.game.map(item=>({name:item.name,minutes:item.active.minutes,previous:item.prior.minutes}));
  const score=g=>model.period.compare?Math.abs(g.minutes-g.previous):g.minutes;
  return {minutes:model.now.minutes,previous:model.before.minutes,compare:model.period.compare,
    games:games.sort((a,b)=>score(b)-score(a)||alphabet(a,b))};
}

// Группируем только отображение календаря. Рекорды считаем по отдельным дням.
export function activityStats({range,current,days,now}) {
  const size=Math.max(1,Math.ceil(days/31));
  const buckets=Array.from({length:Math.ceil(days/size)},(_,i)=>({
    ...fresh(),start:addDays(range.start,i*size),end:addDays(range.start,Math.min(days,(i+1)*size))
  }));
  const daily=new Map();
  for(const {date,minutes} of current){
    const offset=calendarDays(range.start,date);
    const day=daily.get(offset)||{...fresh(),start:midnight(date),end:addDays(date,1)};
    add(day,minutes);daily.set(offset,day);
    add(buckets[Math.floor(offset/size)],minutes);
  }
  let best=null,peak=0;
  for(const day of daily.values()){
    if(!best||day.minutes>best.minutes||(day.minutes===best.minutes&&day.start<best.start))best=day;
    peak=Math.max(peak,day.count);
  }
  return {buckets:buckets.map(finish),best:best&&finish(best),peak,mean:days?now.count/days:null};
}
