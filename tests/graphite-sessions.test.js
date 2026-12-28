import test from 'node:test';
import assert from 'node:assert/strict';
import core from '../core.js';
import {sessionJournal,journalYear,sessionPage,sessionRowMarkup,sessionMonthMarkup,sessionDetailMarkup,editSessionRecord,SESSION_PAGE_SIZE} from '../views/graphite-sessions.js';

const row=(id,startedAt='2026-12-23 09:00:00',duration=120,account='Alpha_1',game='Assassin’s Creed')=>({id,startedAt,duration,account,game});
test('Graphite Сессии: реальные годы, 12 месяцев и хронология независимо от формата даты',()=>{
 const rows=[row('old','2025-01-03 09:00:00'),row('a','2026-12-23 9:00:00'),row('b','2026-12-23 12:00:00'),row('c','2026-01-01 01:00:00')];
 const j=sessionJournal(rows);
 assert.deepEqual(j.years,['2026','2025']);assert.equal(j.count,4);
 const year=journalYear(j,'2026');
 assert.equal(year.length,12);assert.equal(year[0].key,'2026-12');assert.deepEqual(year[0].sessions.map(x=>x.id),['b','a']);
 assert.equal(year[0].minutes,240);assert.equal(year[1].sessions.length,0);assert.equal(year.at(-1).key,'2026-01');
 assert.equal(journalYear(j,'2025').at(-1).sessions[0].id,'old');
});
test('Graphite Сессии: поиск по словам во всей базе, нормализация и точный фильтр аккаунта',()=>{
 const rows=[row('a'),row('b','2025-11-02 10:00:00',30,'ALPHA_1','Assassins Creed'),row('c','2026-01-01 00:00:00',30,'Alpha_10','Assassins Creed')];
 const j=sessionJournal(rows,{query:"CREED alpha-1",account:'alpha_1'});
 assert.deepEqual(j.years,['2026','2025']);assert.equal(j.count,2);
 assert.equal(journalYear(j,'2026','CREED alpha-1').length,1);
 assert.equal(sessionJournal(rows,{query:'not found'}).count,0);
 assert.equal(sessionJournal(rows,{query:"assassin's"}).count,3);
});
test('Graphite Сессии: объём 15 000 записей, максимум восемь строк на странице и корректная последняя страница',()=>{
 const rows=Array.from({length:15000},(_,i)=>row(String(i)));
 const g=sessionJournal(rows).groups[0];
 assert.equal(g.sessions.length,15000);assert.equal(g.minutes,1800000);
 assert.equal(sessionPage(g.sessions,0).rows.length,8);
 assert.equal(sessionPage(g.sessions,99999).last,15000);
 assert.equal(sessionPage(g.sessions,99999).page,1874);
 assert.equal(SESSION_PAGE_SIZE,8);
 const html=sessionMonthMarkup(g,true,0,null,'',false);
 assert.equal((html.match(/data-ss-id=/g)||[]).length,8);
 assert.match(html,/из 15\s000/);
 assert.equal((sessionMonthMarkup(g,false,0,null,'',false).match(/data-ss-id=/g)||[]).length,0);
});
test('Graphite Сессии: безопасная разметка и отсутствие финансовых чисел при скрытии',()=>{
 const r=row('a"<script>','2026-12-23 09:00:00',12345,'<img onerror=evil()>','<script>evil()</script>');
 const html=sessionRowMarkup(r,String(r.id),'edit',true);
 assert.doesNotMatch(html,/<script>|<img |12345|12\s345|720,13|name="minutes"/);
 assert.match(html,/&lt;script&gt;/);assert.match(html,/••••/);assert.match(html,/data-account-link/);
 const group=sessionJournal([r]).groups[0];
 assert.doesNotMatch(sessionMonthMarkup(group,true,0,null,'',true),/12345|12\s345|720,13/);
 assert.match(sessionDetailMarkup(r,'edit',false),/value="12345"/);
});
test('Graphite Сессии: изменение сохраняет идентификатор, точные минуты и валидирует дату/дубликаты',()=>{
 const original=row('id');
 const fields={date:'2026-12-24',time:'13:15',minutes:'150.5',account:' Alpha_2 ',game:'Game'};
 const changed=editSessionRecord(original,fields,[original]);
 assert.equal(changed.next.id,'id');assert.equal(changed.next.startedAt,'2026-12-24 13:15:00');assert.equal(changed.next.duration,150.5);assert.equal(changed.next.account,'Alpha_2');
 assert.equal(original.duration,120);
 assert.ok(editSessionRecord(original,{...fields,date:'2026-02-31'},[original]).error);
 assert.ok(editSessionRecord(original,{...fields,minutes:0},[original]).error);
 assert.ok(editSessionRecord(original,{...fields,minutes:43201},[original]).error);
 assert.ok(editSessionRecord(original,{...fields,game:' '},[original]).error);
 assert.match(editSessionRecord(original,fields,[original,{...changed.next,id:'other'}]).error,/уже существует/);
});
test('Graphite Сессии: расчётное начисление не подменяет физическое время окончания',()=>{
 const html=sessionDetailMarkup(row('id'),'');
 assert.match(html,/Начислено минут/);assert.doesNotMatch(html,/Окончание|Длительность/);
});
test('Graphite Сессии: исправления читаются валидатором журнала и сохраняют прежний формат',()=>{
 const raw={id:'edit1',type:'Сессия',importedAt:'2026-12-24T12:00:00Z',action:'edit',total:1};
 const result=core.validateImportLog([raw,{...raw,id:'old',action:'delete'}]);
 assert.equal(result.ok,true);assert.equal(result.value[0].action,'edit');assert.equal(result.value[1].action,'delete');
});

test('Graphite Сессии: правка не делает ручные финансовые операции невозможными, факты RG не блокируют исправление', async()=>{
 const {sessionMutationIssue,createManualFinance}=await import('../views/finance-model.js');
 const earned=row('id','2026-12-01 09:00:00',1200);
 const transfer=createManualFinance({kind:'transfer',timestamp:'2026-12-02 09:00:00',id:'gf-manual-test'},new Date(2026,11,26)).row;
 assert.match(sessionMutationIssue([earned],[{...earned,duration:900}],[transfer]),/не менее 1 000/);
 assert.match(sessionMutationIssue([earned],[],[transfer]),/не менее 1 000/);
 assert.match(sessionMutationIssue([earned],[{...earned,duration:1500}],[transfer]),/Сверьте перевод/);
 assert.equal(sessionMutationIssue([{...earned,duration:900}],[earned],[transfer]),null);
 const imported={...transfer,id:'imported'};
 assert.equal(sessionMutationIssue([earned],[],[imported]),null);
});
