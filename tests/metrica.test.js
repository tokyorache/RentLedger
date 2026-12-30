import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {createConsentController, mountConsentBanner, connectSandbox, CONSENT_KEY, SECTION_IDS, METRICA_RELEASE_ENABLED, ACTIVE_CONSENT, createMetrica} from '../metrica.js';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
function fixture(enabled=true,initial={}){
 const records=new Map(Object.entries(initial)),sends=[];let opened=0,closed=0;
 const storage={getItem:k=>records.get(k)??null,setItem:(k,v)=>records.set(k,v),removeItem:k=>records.delete(k)};
 const metrics=createConsentController({enabled,storage,connect:()=>{opened++;return{send:page=>sends.push(page),close:()=>closed++}}});
 return {metrics,storage,sends,counts:()=>[opened,closed]};
}
test('Disabled instance fails closed even with a stored opt-in',()=>{
 assert.equal(METRICA_RELEASE_ENABLED,true);
 const {metrics,counts,sends}=fixture(false,{[CONSENT_KEY]:ACTIVE_CONSENT});
 metrics.visit('dashboard');assert.equal(metrics.choose(true),true);assert.equal(metrics.choice,'yes');assert.equal(metrics.allowed,false);metrics.visit('finance');
 assert.deepEqual(counts(),[0,0]);assert.deepEqual(sends,[]);
});
test('Opt-in only: fixed views, duplicate suppression, refusal and revoke',()=>{
 const {metrics,sends,storage,counts}=fixture();
 metrics.visit('accounts');metrics.choose(false);assert.deepEqual(sends,[]);
 assert.equal(metrics.choose(true),true);assert.deepEqual(sends,['accounts']);
 metrics.visit('accounts');metrics.visit('finance?login=secret&amount=555');metrics.visit({page:'history',login:'secret'});
 metrics.visit('__proto__');metrics.visit('finance');metrics.visit('history');metrics.visit('finance');
 assert.deepEqual(sends,['accounts','finance','history','finance']);
 assert.equal(metrics.choose(false),true);metrics.visit('dashboard');
 assert.deepEqual(counts(),[1,1]);assert.equal(storage.getItem(CONSENT_KEY),'no');
 assert.equal(metrics.choose(true),true);assert.equal(sends.at(-1),'dashboard');
});
test('Cross-tab revocation and storage failures fail closed',()=>{
 const {metrics,storage,sends,counts}=fixture(true,{[CONSENT_KEY]:ACTIVE_CONSENT});
 metrics.visit('settings');storage.setItem(CONSENT_KEY,'no');metrics.storageChanged();metrics.visit('accounts');
 assert.deepEqual(sends,['settings']);assert.deepEqual(counts(),[1,1]);
 storage.setItem=()=>{throw Error('blocked')};assert.equal(metrics.choose(true),false); assert.equal(metrics.failed,true);
 metrics.visit('finance');assert.equal(sends.length,1);
});
test('Sandbox queues only enumerated sections, discards pending messages on revoke',()=>{
 let handler,removed=false; const attrs={},sent=[];
 const frame={setAttribute:(k,v)=>attrs[k]=v,addEventListener:(k,fn)=>handler=fn,contentWindow:{postMessage:(v,origin)=>sent.push([v,origin])},remove:()=>removed=true};
 const doc={createElement:()=>frame,body:{append:()=>{}}};
 const transport=connectSandbox(doc);
 assert.equal(attrs.sandbox,'allow-scripts');assert.equal(attrs.referrerpolicy,'no-referrer');assert.equal(frame.src,'./metrica-frame.html');
 transport.send('finance');transport.send('finance?secret=1');assert.deepEqual(sent,[]);
 handler();assert.deepEqual(sent,[[{channel:'rl-metrica-v1',page:'finance'},'*']]);
 transport.close();transport.send('history');assert.equal(removed,true);assert.equal(sent.length,1);
 const pending=connectSandbox(doc);pending.send('dashboard');pending.close();handler();assert.equal(sent.length,1);
});
test('Frame SDK contract: no network until authorized message; exact ID/options and sanitized hit arguments',()=>{
 const html=read('metrica-frame.html'), code=html.match(/<script>([\s\S]*?)<\/script>/)[1];
 assert.ok(html.includes('sha256-'+createHash('sha256').update(code).digest('base64')));
 assert.match(html,/name="referrer" content="no-referrer"/);assert.match(html,/default-src 'none'/);
 const parent={},requests=[];let receive;
 const window={parent,addEventListener:(_,fn)=>receive=fn};
 vm.runInNewContext(code,{window,document:{createElement:()=>({}),head:{append:tag=>requests.push(tag)}}});
 const msg=(data,origin='https://rentledger.ru',source=parent)=>receive({data,origin,source});
 msg({channel:'rl-metrica-v1',page:'finance'},'https://evil.example');
 msg({channel:'rl-metrica-v1',page:'finance'},'https://rentledger.ru',{});
 msg({channel:'rl-metrica-v1',page:'finance',login:'real'});
 msg({channel:'rl-metrica-v1',page:'accounts?login=real'});
 assert.equal(requests.length,0);
 for(const page of SECTION_IDS)msg({channel:'rl-metrica-v1',page});
 msg({channel:'rl-metrica-v1',page:'backups'});
 assert.equal(requests.length,1);assert.equal(requests[0].src,'https://mc.yandex.ru/metrika/tag.js');
 assert.equal(requests[0].referrerPolicy,'no-referrer');
 const calls=JSON.parse(JSON.stringify(window.ym.a.map(x=>Array.from(x))));
 assert.deepEqual(calls[0],[115950484,'init',{defer:true,webvisor:false,clickmap:false,trackLinks:false,trackHash:false,accurateTrackBounce:false,ecommerce:false,sendTitle:false,childIframe:false,disableYtm:true}]);
 assert.equal(calls.length,10);
 for(let i=1;i<calls.length;i++){
  const [id,method,url,opts]=calls[i];assert.equal(id,115950484);assert.equal(method,'hit');
  assert.equal(url,'https://rentledger.ru/virtual/'+SECTION_IDS[i-1]);assert.deepEqual(Object.keys(opts),['title','referer']);
  assert.ok(opts.referer.startsWith('https://rentledger.ru/'));assert.doesNotMatch(JSON.stringify(calls[i]),/real|secret|\?|#/);
 }
});
test('All support locations are real external links without referrer or injected data',()=>{
 const html=read('index.html'),view=read('views/graphite.js'),link='https://yoomoney.ru/fundraise/1ME8QDJ4L19.261227';
 const anchors=[...html.matchAll(/<a[^>]*data-support-link[^>]*>/g),...view.matchAll(/<a[^>]*data-support-link[^>]*>/g)];
 assert.equal(anchors.length,3);for(const [a] of anchors){assert.ok(a.includes('href="'+link+'"'));assert.match(a,/target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer"/);}
 assert.doesNotMatch(html+view,/data-g-action="support"|Приём переводов пока не подключён|quickpay\/fundraise\/widget/);
 assert.doesNotMatch(html,/mc\.yandex|metrika\/tag\.js/);
 assert.match(read('app.js'),/metrica\.visit\(page\)/);
 assert.match(read('sw.js'),/\.\/metrica-frame\.html/);
});

 test('Pending approval is remembered, refusal persists, and neither activates a future counter',()=>{
  const {metrics,storage,counts}=fixture(false);
  assert.equal(metrics.choice,null);metrics.visit('dashboard');
  assert.equal(metrics.choose(true),true);assert.equal(storage.getItem(CONSENT_KEY),'pending-yes');
  assert.equal(fixture(false,{[CONSENT_KEY]:storage.getItem(CONSENT_KEY)}).metrics.choice,'yes');
  const approved=fixture(true,{[CONSENT_KEY]:storage.getItem(CONSENT_KEY)});
  approved.metrics.visit('dashboard');assert.equal(approved.metrics.choice,null);assert.deepEqual(approved.counts(),[0,0]);
  assert.equal(metrics.choose(false),true);assert.equal(metrics.choice,'no');
  for(const enabled of [false,true]){const reload=fixture(enabled,{[CONSENT_KEY]:storage.getItem(CONSENT_KEY)});reload.metrics.visit('finance');assert.equal(reload.metrics.choice,'no');assert.deepEqual(reload.counts(),[0,0]);}
  assert.deepEqual(counts(),[0,0]);
 });
 test('First visit banner, equal action markup, cross-tab dismissal and revocation without reappearing',()=>{
  const {metrics,storage,counts}=fixture(false);let focus=0;const clicks={};const status={textContent:''};
  const buttons=['yes','no'].map(choice=>({dataset:{consentChoice:choice},addEventListener:(_,fn)=>clicks[choice]=fn}));
  const banner={hidden:true,contains:()=>true,querySelector:()=>status,querySelectorAll:()=>buttons};
  const doc={getElementById:id=>id==='g-consent-banner'?banner:{focus:()=>focus++}};
  mountConsentBanner(doc,metrics);assert.equal(banner.hidden,false);assert.equal(focus,0);
  clicks.yes();assert.equal(banner.hidden,true);assert.equal(focus,1);assert.deepEqual(counts(),[0,0]);
  metrics.choose(false);assert.equal(banner.hidden,true);
  storage.removeItem(CONSENT_KEY);metrics.storageChanged();assert.equal(banner.hidden,false);
  clicks.no();assert.equal(banner.hidden,true);assert.equal(metrics.choice,'no');
  const html=read('index.html'),css=read('graphite.css');
  assert.match(html,/<section id="g-consent-banner"[^>]+hidden>/);
  assert.match(html,/<button type="button" data-consent-choice="yes">Принять<\/button><button type="button" data-consent-choice="no">Отклонить<\/button>/);
  assert.match(css,/\.g-consent-actions \{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css,/\.g-consent \{[^}]*position:fixed/);
  assert.match(css,/\.g-consent \{bottom:calc\(var\(--g-bottom-reserve\) \+ 6px\)/);
  assert.match(html,/<\/div><\/div>\s*<section id="g-consent-banner"/);
  assert.match(html,/<button class="g-consent-privacy" type="button" data-g-action="privacy">Конфиденциальность<\/button>/);
 });
 test('Storage write failure stays visible and fails closed',()=>{
  const {metrics,storage,counts}=fixture(false);storage.setItem=()=>{throw Error('blocked')};
  assert.equal(metrics.choose(true),false);assert.equal(metrics.choice,null);assert.equal(metrics.failed,true);metrics.visit('dashboard');assert.deepEqual(counts(),[0,0]);
 });

test('Legacy yes and pending-yes do not activate the new policy; existing no persists',()=>{
 for(const old of ['yes','pending-yes']){const f=fixture(true,{[CONSENT_KEY]:old});f.metrics.visit('dashboard');assert.equal(f.metrics.choice,null);assert.deepEqual(f.counts(),[0,0]);f.metrics.choose(true);assert.equal(f.storage.getItem(CONSENT_KEY),ACTIVE_CONSENT);assert.deepEqual(f.sends,['dashboard']);}
 const denied=fixture(true,{[CONSENT_KEY]:'no'});denied.metrics.visit('dashboard');assert.equal(denied.metrics.choice,'no');assert.deepEqual(denied.counts(),[0,0]);
});
test('Only canonical origin can activate analytics; no frame before consent',()=>{
 for(const origin of ['http://rentledger.ru','https://www.rentledger.ru','http://localhost:8784','https://elsewhere.test','https://rentledger.ru']){
  let frames=0; const f=fixture(false);const frame={setAttribute(){},addEventListener(){},remove(){}};
  const m=createMetrica(f.storage,{location:{origin},addEventListener(){}},{createElement(){frames++;return frame},body:{append(){}}});
  m.visit('dashboard');assert.equal(frames,0);m.choose(true);assert.equal(frames,origin==='https://rentledger.ru'?1:0);
 }
});
