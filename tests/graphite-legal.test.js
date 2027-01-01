import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {privacyMarkup,consentMarkup} from '../views/graphite-legal.js';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Privacy: local records, recipients, storage and rights disclosed; no internal notes',()=>{
 for(const term of ['физическое лицо','rentledger@mail.ru','30 дней','Счётчик загружается только после отдельного добровольного согласия','3 лет','Российской Федерации','GitHub Pages','ЮMoney','IndexedDB','отзыва','Роскомнадзор'])assert.ok(privacyMarkup.includes(term),term);
 assert.doesNotMatch(privacyMarkup,/chatgpt\.com\/space|Перед публикацией|DRAFT-NOT-PUBLISH|\[подтвердить|законный адрес/);
 assert.doesNotMatch(privacyMarkup,/<script|<iframe|<img|<form/);
 for(const link of privacyMarkup.matchAll(/<a [^>]+>/g)){assert.match(link[0],/rel="noopener noreferrer"/);assert.match(link[0],/referrerpolicy="no-referrer"/)}
});
test('Separate consent: only optional analytics, data scope, operator and revocation',()=>{
 for(const term of ['оператору сервиса RentLedger','rentledger@mail.ru','3 года','отзыва','не является согласием на активный сбор'])assert.ok(consentMarkup.includes(term),term);
 assert.match(consentMarkup,/data-g-action="privacy"/);
 assert.doesNotMatch(consentMarkup,/<script|<iframe|<img/);
});
test('Both documents open from Graphite; consent never activates from a legal link',()=>{
 const html=read('index.html'),shell=read('views/graphite.js'),settings=read('views/graphite-settings.js'),sw=read('sw.js');
 assert.match(html,/data-g-action="privacy">Конфиденциальность/);
 assert.match(html,/data-g-action="consent">Условия согласия/);
 assert.match(shell,/privacy:privacyMarkup, consent:consentMarkup/);
 assert.match(settings,/data-g-action="consent"/);
 assert.match(sw,/'\.\/app\.bundle\.js'/);
 assert.match(read('metrica.js'),/METRICA_RELEASE_ENABLED = true/);
});

test('Terms: local accounting, deferred market features, separate analytics, notices and accessible dialog',async()=>{
 const {termsMarkup}=await import('../views/graphite-legal.js');
 for(const term of ['физическое лицо','rentledger@mail.ru','локальным записям','не входят в версию 1.1.0','Яндекс Метрика загружается только после отдельного добровольного согласия','THIRD-PARTY-NOTICES.txt','Политика конфиденциальности'])assert.ok(termsMarkup.includes(term),term);
 assert.match(termsMarkup,/href="\.\/THIRD-PARTY-NOTICES\.txt"/);
 assert.doesNotMatch(termsMarkup,/список наблюдения|состояние калькулятора|<script|<iframe|<form/);
 assert.match(read('views/graphite.js'),/terms:termsMarkup/);
 assert.match(read('views/graphite.js'),/dialog\.classList\.toggle\('g-legal',id==='privacy'\|\|id==='consent'\|\|id==='terms'\)/);
 assert.match(read('sw.js'),/'\.\/THIRD-PARTY-NOTICES\.txt'/);
 assert.match(read('THIRD-PARTY-NOTICES.txt'),/Lucide Contributors 2022/);
});

test('Legal documents use the service identity and dedicated contact channel',async()=>{
 const {termsMarkup}=await import('../views/graphite-legal.js');
 for(const source of [privacyMarkup,consentMarkup,termsMarkup]){
  assert.match(source,/RentLedger/);
  assert.match(source,/rentledger@mail\.ru/);
  assert.doesNotMatch(source,/(?:место нахождения и адрес для связи|адрес для связи:|оператору RentLedger, адрес:)/i);
  assert.match(source,/1 января 2027 г\./);
 }
});
