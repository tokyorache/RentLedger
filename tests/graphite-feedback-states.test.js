import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {feedbackIcon,confirmAction,showToast} from '../ui.js';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('Four distinct feedback icons are decorative, markup is fixed and unknown kind is safe',()=>{
 const icons=['info','success','warning','error'].map(feedbackIcon);
 assert.equal(new Set(icons).size,4);
 for(const icon of icons)assert.match(icon,/aria-hidden="true"/);
 assert.equal(feedbackIcon('<script>'),icons[0]);
});

test('Shared confirmation resolves only explicit confirmation and restores focus',async()=>{
 const original=globalThis.document;
 let focused=0,active,closed,removed=0;
 const opener={isConnected:true,focus(){focused++;}};
 const node=()=>({classList:{toggle(){}},textContent:''});
 const elements=new Map();
 globalThis.document={activeElement:opener,body:{append(){}},createElement(){active={
  setAttribute(){},querySelector(q){if(!elements.has(q))elements.set(q,node());return elements.get(q);},
  addEventListener(type,fn){assert.equal(type,'close');closed=fn;},
  showModal(){},remove(){removed++;}
 };return active;}};
 try{
  for(const [result,expected] of [['',false],['cancel',false],['confirm',true]]){
   const promise=confirmAction({title:'Удалить?',description:'<safe>',confirmLabel:'Удалить',destructive:true});
   assert.equal(elements.get('p').textContent,'<safe>');
   active.returnValue=result;closed();
   assert.equal(await promise,expected);
  }
  assert.equal(focused,3);assert.equal(removed,3);
 }finally{globalThis.document=original;}
});

test('All delete confirmations share the Graphite dialog, and import cancellation precedes draft mutation',()=>{
 const html=read('index.html'),sessions=read('views/graphite-sessions.js'),finance=read('views/finance.js'),imp=read('views/graphite-import.js');
 assert.match(html,/<dialog class="g-dialog g-confirm" id="clearFinanceConfirm"/);
 assert.match(html,/<dialog class="g-dialog g-confirm" id="clearSessionsConfirm"/);
 assert.match(sessions,/await confirmAction\([^\n]+destructive:true/);
 assert.match(finance,/await confirmAction\([^\n]+destructive:true/);
 assert.match(imp,/!await confirmAction\([^\n]+\)\)return;\s*hint=/);
 assert.doesNotMatch(imp,/window\.confirm/);
 assert.doesNotMatch(sessions+read('graphite.css'),/ss-eye/);
});

test('Feedback surfaces use neutral tokens, reduced motion and destructive-only backup action',()=>{
 const css=read('graphite.css'),bk=read('views/graphite-backups.js');
 assert.doesNotMatch(read('styles.css'),/\.toast[^{}]*\{[^}]*border-left/);
 assert.match(css,/\.pref-backups \.bk-primary\{background:var\(--text\)/);
 assert.match(css,/\.pref-backups \.bk-danger\{background:var\(--red\)/);
 assert.match(css,/prefers-reduced-motion:reduce\)\{\.g-loading::before\{animation:none/);
 assert.match(bk,/!canApply\|\|\(replace&&!agreed\)/);
 assert.match(bk,/agreed\?'checked '/);
});
