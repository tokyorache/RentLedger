import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const digest=text=>'sha256-'+createHash('sha256').update(text).digest('base64');
for(const file of ['index.html','404.html']){
 test('CR-18: '+file+' constrains scripts to reviewed hashes before any active content',()=>{
  const html=read(file);
  const csp=html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  assert.ok(csp && csp.index<html.search(/<(script|link|style)\b/));
  const rules=Object.fromEntries(csp[1].split('; ').map(s=>{const [key,...v]=s.split(' ');return [key,v];}));
  for(const key of ['default-src','object-src','form-action','script-src-attr'])assert.deepEqual(rules[key],["'none'"]);
  assert.deepEqual(rules['base-uri'],[file==='404.html'?"'self'":"'none'"]);
  const hashes=tag=>Array.from(html.matchAll(new RegExp('<'+tag+'>([^]*?)</'+tag+'>','g')),m=>"'"+digest(m[1])+"'");
  const scripts=hashes('script');
  assert.equal(scripts.length,2);
  assert.doesNotMatch(html.replace(/<script>[^]*?<\/script>/g,''),/\son\w+\s*=|javascript:/i);
  if(file==='index.html'){
   const integrity=digest(read('app.bundle.js'));
   assert.ok(html.includes('integrity="'+integrity+'"'));
   assert.doesNotMatch(html,/<script type="importmap">/);
   scripts.push("'"+integrity+"'");

   for(const key of ['connect-src','manifest-src','worker-src'])assert.deepEqual(rules[key],["'self'"]);
   assert.deepEqual(rules['frame-src'],['https://rentledger.ru/metrica-frame.html']);
  }
  assert.deepEqual(rules['script-src'],scripts);
  assert.deepEqual(rules['style-src'],["'self'",...hashes('style')]);
 });
}
test('CR-08: diagnostic generation agrees with the shell and workers wait for existing clients',()=>{
 const gen=read('views/diagnostics.js').match(/SHELL_GENERATION = '(v\d+)'/)[1];
 assert.ok(Number(gen.slice(1))>123);
 assert.ok(read('sw.js').includes('rg-analytics-shell-'+gen+'-mvp'));
 assert.ok(read('app.js').includes('diagnostics.js?v='+gen.slice(1)));
 assert.ok(read('index.html').includes('app.bundle.js?v='+gen.slice(1)));
 assert.doesNotMatch(read('sw.js'),/\.skipWaiting\s*\(/);
});
