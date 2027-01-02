import {financeIssue} from '../selectors.js?v=11';
// The Graphite wizard adapts the existing RG parsers; it never reconstructs
// physical session duration, a missing timestamp or an unknown RG balance.
import core from '../core.js?v=12';
import {manualOverlapCheck,buildFinanceLedger,isManual,transferChangeIssue,sessionMutationIssue,financialChangeIssue} from './finance-model.js?v=4';

const {parseBulk,parseFinance,parseDelimitedLine,parseDateTime,sessionKey,financeKey,RUB_PER_MINUTE}=core;
export const MAX_IMPORT_BYTES=20*1024*1024;
export const IMPORT_PAGE_SIZE=4;
export const MAX_IMPORT_ROWS=50000;
const rowLimitMessage='За один импорт можно добавить до 50 000 записей. Разделите отчёт на части. Данные не изменены.';
const rejected=error=>({kind:'',lines:[],units:[],layout:'',blocked:true,globalErrors:[error]});
// Bound work before splitting or invoking either parser. Four-line reports
// get four physical lines per session. Allow a short preamble and totals.
function overLineBudget(text){
 let breaks=0;
 for(let pos=text.indexOf('\n');pos>=0;pos=text.indexOf('\n',pos+1)){
  if(++breaks>MAX_IMPORT_ROWS*4+10)return true;
 }
 let count=0,blocks=false;
 for(const match of text.matchAll(/[^\n]+/g)){
  const line=match[0].trim();
  if(!line)continue;
  if(++count<=2&&dateStart.test(line))blocks=true;
  if(count>MAX_IMPORT_ROWS*(blocks?4:1)+10)return true;
 }
 return false;
}
export const normalizedLines=text=>String(text??'').split(/\r?\n/).map(core.trimReportLine).filter(Boolean);
const dateStart=/^\d{4}-\d{2}-\d{2} \d{1,2}:\d{2}:\d{2}$/;
const looksMinutes=/^\d+(?:[.,]\d+)?(?:\s*\(\s*\d+(?:[.,]\d+)?\s*\))?\s*(?:мин\.?)?$/i;
const doubleTime=/^\d+(?:[.,]\d+)?\s*\(\s*\d+(?:[.,]\d+)?\s*\)\s*(?:мин\.?)?$/i;
const delims=['\t',';','|',','];
function structuralSignals(lines){
 let session=false,finance=false,partial=false;
 for(let i=0;i<lines.length;i++){
  const line=lines[i];
  if(dateStart.test(line)&&i+1<lines.length&&doubleTime.test(lines[i+1])){session=true;partial=true;}
  if(dateStart.test(line)&&i+3<lines.length&&looksMinutes.test(lines[i+1]))session=true;
  for(const d of delims){
   if(!line.includes(d))continue;
   const c=parseDelimitedLine(line,d);
   if(c.length<4)continue;
   const fields=c.join(' ').toLocaleLowerCase('ru-RU');
   if(/дата|date|start/i.test(c[0])&&/аккаунт|логин|account|login/.test(fields)&&/игр|game/.test(fields)&&/мин|длит|duration|minutes/.test(fields))session=true;
   if(/дата|время|date|timestamp/i.test(c[0])&&/операц|описан|operation|description/i.test(c[1]||''))finance=true;
   // A session table without a header uses date, duration, account, game.
   if((c.length===4||c.length===5)&&dateStart.test(c[0])&&looksMinutes.test(c[1])){session=true;if(doubleTime.test(c[1]))partial=true;}
  }
 }
 return {session,finance,partial};
}
export function importLimitError(text){
 if(text.length>MAX_IMPORT_BYTES||new TextEncoder().encode(text).length>MAX_IMPORT_BYTES)return 'Объём данных превышает 20 МБ. Разделите отчёт на части.';
 return overLineBudget(text)?rowLimitMessage:'';
}
export function analyzeImportSource(text,hint=''){
 const error=importLimitError(text);
 if(error)return rejected(error);
 if(/[\u0000\uFFFD]/.test(text))return {kind:'',lines:[],globalErrors:['Текст повреждён или файл не в UTF-8. Загрузите корректный текстовый отчёт.'],units:[],layout:''};
 let lines=normalizedLines(text);
 if(!lines.length)return {kind:'',lines,globalErrors:['Вставьте данные или выберите файл.'],units:[],layout:''};
 const s=parseBulk(text,{details:true}),f=parseFinance(text),signals=structuralSignals(lines);
 const session=signals.session||!!s.records.length||!!s.blocked&&!s.invalidHeader,finance=signals.finance||!!f.records.length;
 if(session&&finance)return {kind:'mixed',lines,globalErrors:['Сессии и финансовые операции нужно загрузить отдельно. Разделите исходные данные.'],units:[],layout:''};
 if(f.invalidHeader&&signals.finance)return rejected(f.errors[0]);
 if(s.invalidHeader&&!finance)return rejected(s.errors[0]);
 const kind=session?'session':finance?'finance':hint==='session'||hint==='finance'?hint:'';
 if(!kind)return {kind,lines,globalErrors:['Не удалось определить тип. Выберите тип отчёта или сверяйтесь с примером.'],units:[],layout:''};
 const p=kind==='session'?s:f,layout=kind==='session'?s.layout:'table';
 if(layout==='blocks'&&p.blockLines)lines=p.blockLines;
 const errorsByRow=new Map(),globalErrors=[];
 for(const error of p.errors){
  const match=error.match(/^Строка (\d+):\s*(.*)$/s);
  if(match){const n=Number(match[1]);const list=errorsByRow.get(n)||[];list.push(match[2]);errorsByRow.set(n,list);}
  else if(kind==='session'&&layout==='blocks'&&/^После удаления пустых строк/.test(error)){
   errorsByRow.set(Math.floor(lines.length/4)+1,[error]);
  }else globalErrors.push(error);
 }
 const recordsByRow=new Map(p.records.map(r=>[r.sourceRow,r]));
 const rows=[...new Set([...recordsByRow.keys(),...errorsByRow.keys()])].sort((a,b)=>a-b);
 if(rows.length>MAX_IMPORT_ROWS)return rejected(rowLimitMessage);
 const units=rows.map(no=>{
  const start=layout==='blocks'?(no-1)*4:no-1,end=Math.min(lines.length,start+(layout==='blocks'?4:1));
  return {no,start,end,raw:lines.slice(start,end).join('\n'),record:recordsByRow.get(no)||null,errors:errorsByRow.get(no)||[]};
 });
 // A truncated RG report is globally blocked even if the problematic line
 // would otherwise be skipped. The operator must obtain the complete report.
 if(kind==='session'&&signals.partial&&!p.blocked)globalErrors.push('В отчёте найдено двойное время. Сформируйте отчёт за период, включающий сессии целиком.');
 return {kind,lines,layout,units,globalErrors,blocked:!!p.blocked||(kind==='session'&&signals.partial),inferred:session||finance};
}
export function repairImportUnit(source,unit,replacement,omitted=new Set(),included=new Set()){
 const lines=normalizedLines(replacement),expected=source.layout==='blocks'?4:1;
 if(lines.length!==expected)return {error:expected===4?'Нужны четыре строки: дата и время, минуты, логин, игра.':'Исправление должно занимать одну строку отчёта.'};
 const delta=lines.length-(unit.end-unit.start);
 const adjusted=set=>new Set([...set].filter(k=>k!==unit.start).map(k=>k>=unit.end?k+delta:k));
 const text=[...source.lines.slice(0,unit.start),...lines,...source.lines.slice(unit.end)].join('\n');
 const next=analyzeImportSource(text,source.kind);
 if(next.kind!==source.kind||next.layout!==source.layout||next.blocked)return {error:'Формат изменился или отчёт неполный. Исправьте исходные данные на первом шаге.'};
 if(!next.units.some(x=>x.start===unit.start))return {error:'Строка не распознана. Не удаляйте обязательные поля.'};
 return {text,source:next,omitted:adjusted(omitted),included:adjusted(included)};
}
const balanceMismatch=r=>r.balanceBefore!==null&&r.quantity!==null&&r.balanceAfter!==null&&Math.abs(r.balanceBefore+r.quantity-r.balanceAfter)>0.01;
export function buildImportReview(source,{sessions=[],finance=[],omitted=new Set(),included=new Set()}={}){
 const isSession=source.kind==='session',existing=isSession?sessions:finance,key=isSession?sessionKey:financeKey;
 const known=new Set(existing.map(key)),overlaps=isSession?null:manualOverlapCheck(finance);
 const valid=[],duplicates=[],possible=[],bad=[],skipped=[];
 for(const u of source.units){
  if(omitted.has(u.start)){skipped.push(u);continue;}
  if(u.errors.length||!u.record){bad.push(u);continue;}
  const k=key(u.record);
  if(known.has(k)){duplicates.push(u);continue;}
  if(overlaps?.(u.record)){
   const choice={...u,separate:included.has(u.start)};possible.push(choice);
   if(!choice.separate){duplicates.push(choice);continue;}
  }
  known.add(k);valid.push(u);
 }
 const minutes=isSession?valid.reduce((sum,u)=>sum+u.record.duration,0):0;
 const warnings=[],globalErrors=[...source.globalErrors];let projected=null;
 if(isSession&&valid.length&&finance.some(isManual)){
   const issue=sessionMutationIssue(sessions,sessions.concat(valid.map(u=>u.record)),finance);
   if(issue)globalErrors.push(issue);
 }
 if(source.kind==='finance'){
  const disputed=valid.filter(u=>financeIssue(u.record));
  if(disputed.length)warnings.push('Требуют сверки и не войдут в расчёты: '+disputed.length+'. '+financeIssue(disputed[0].record));
  const mismatches=valid.filter(u=>balanceMismatch(u.record)).length;
  if(mismatches)warnings.push('В '+mismatches+' строках баланс до + количество не совпадает с балансом после. Значения RG не исправляются автоматически.');
  if(valid.length){
   const candidate=finance.concat(valid.map((u,i)=>({...u.record,id:'preview-import-'+i})));
   const book=buildFinanceLedger(sessions,candidate);
   projected={minutes:book.minutes,mainRub:book.mainRub};
   if(book.main===null&&book.issues.some(x=>x.id?.startsWith('preview-import-')))warnings.push('Остаток счёта RG неизвестен. Сверьте операции с финансовым отчётом.');
   if(finance.some(isManual)){
    const before=buildFinanceLedger(sessions,finance);
    const issue=transferChangeIssue(before,book);
    if(issue)globalErrors.push(issue);
    const existingInvalid=new Set(before.invalid.map(x=>JSON.stringify([x.id,x.message])));
    if(book.invalid.some(x=>!existingInvalid.has(JSON.stringify([x.id,x.message]))))warnings.push('После импорта ручные финансовые записи могут потребовать сверки. Фактические строки RG сохраняются без изменений.');
   }
  }
 }
 return {kind:source.kind,valid,duplicates,possible,bad,skipped,minutes,income:minutes*RUB_PER_MINUTE,warnings,projected,
   globalErrors,blocked:source.blocked||globalErrors.length>0,canApply:!source.blocked&&!globalErrors.length&&!bad.length&&valid.length>0,total:source.units.length};
}
export function importReviewFingerprint(review){
 return JSON.stringify([review.kind,review.valid.map(x=>[x.start,x.record]),review.duplicates.map(x=>x.start),review.bad.map(x=>x.start),review.skipped.map(x=>x.start),review.blocked]);
}
export function importPage(rows,page,size=IMPORT_PAGE_SIZE){
 const pages=Math.max(1,Math.ceil(rows.length/size)),current=Math.max(0,Math.min(pages-1,Number.isInteger(page)?page:0));
 return {page:current,pages,rows:rows.slice(current*size,(current+1)*size),first:current*size+1,last:Math.min((current+1)*size,rows.length),total:rows.length};
}
export function planUndoImport(batch,currentSessions,currentFinance){
 const isSession=batch.kind==='session',current=isSession?currentSessions:currentFinance;
 const byId=new Map(current.map(r=>[r.id,r]));
 if(!batch.rows.length||batch.rows.some(r=>JSON.stringify(byId.get(r.id))!==JSON.stringify(r)))return {error:'Импортированные записи были изменены или удалены. Отмена недоступна.'};
 const ids=new Set(batch.rows.map(r=>r.id)),next=current.filter(r=>!ids.has(r.id));
 if(!currentFinance.some(isManual))return {next};
 const issue=financialChangeIssue(buildFinanceLedger(currentSessions,currentFinance),
   buildFinanceLedger(isSession?next:currentSessions,isSession?currentFinance:next));
 if(issue)return {error:issue};
 return {next};
}
