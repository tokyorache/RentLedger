import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {analyzeImportSource,buildImportReview} from '../views/import-model.js';

const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const source=fs.readFileSync(new URL('../views/graphite-import.js',import.meta.url),'utf8');
const css=fs.readFileSync(new URL('../graphite.css',import.meta.url),'utf8');

test('import UX: Graphite has synthetic examples, not the retired textarea or actual user data',()=>{
 assert.doesNotMatch(html,/bulkInput|financeInput|yaroslavdem/);
 assert.match(source,/demo_atlas/);assert.match(source,/demo_nova/);
 assert.match(source,/Example Game A/);assert.match(source,/Учебный пример/);
 assert.match(source,/нельзя добавить в рабочую базу/);
});
test('import UX: a report with double time is explicitly blocked, complete RG sessions are accepted',()=>{
 const partial=analyzeImportSource('2026-12-24 12:45:05\n20 (30)\ndemo_atlas\nExample Game A');
 assert.equal(partial.blocked,true);assert.match(partial.globalErrors.join(' '),/цел(иком|ые)|часть|двойн/i);
 const full=analyzeImportSource('2026-12-24 12:45:05\n30\ndemo_atlas\nExample Game A');
 assert.equal(full.blocked,false);assert.equal(buildImportReview(full).valid.length,1);
});
test('import UX: Graphite provides a responsive file picker, textarea and confirmation workflow',()=>{
 assert.match(source,/class="im-file"/);assert.match(source,/id="im-input"/);
 assert.match(source,/Данные.*Проверка.*Итог/);
 assert.match(css,/\.im \.im-actions\{position:sticky/);
 assert.match(css,/\.im \.im-examples\{display:grid;grid-template-columns:1fr 1fr;gap:6px/);
});
