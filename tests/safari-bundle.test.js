import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const read=file=>readFileSync(new URL('../'+file,import.meta.url));
test('Safari startup: hash-pinned entry is a single bundled module, independent of importmap integrity',()=>{
 const html=read('index.html').toString();
 assert.doesNotMatch(html,/<script\s+type="importmap"/);
 const [entry]=html.matchAll(/<script type="module" src="\.\/app\.bundle\.js\?v=131" integrity="(sha256-[^"]+)" crossorigin="anonymous"><\/script>/g);
 assert.ok(entry,'single bundled module entry');
 const hash='sha256-'+createHash('sha256').update(read('app.bundle.js')).digest('base64');
 assert.equal(entry[1],hash);
 const csp=html.match(/script-src ([^;]+);/)[1];
 assert.ok(csp.split(' ').includes("'"+hash+"'"));
 assert.match(read('sw.js').toString(),/['"]\.\/app\.bundle\.js['"]/);
});
